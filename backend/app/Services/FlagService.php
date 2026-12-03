<?php

namespace App\Services;

use App\Models\DayPattern;
use App\Models\ScheduleEntry;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Support\Curriculum;
use App\Support\ScheduleFormat;
use Illuminate\Support\Facades\DB;

/**
 * Soft rules: the entry is saved but flagged. Flags are worked out on every read,
 * so they can never go out of date. Submitting needs each flag fixed or acknowledged.
 *
 * Each flag has a key that changes when the problem changes, so a new problem
 * always needs a new acknowledgement.
 */
class FlagService
{
    /**
     * @return array<int, array{key: string, type: string, severity: string, message: string, blocking: bool, acknowledged: bool, section_subject_id?: int}>
     */
    public function forSection(Section $section, int $termId): array
    {
        $flags = [
            ...$this->adviser($section),
            ...$this->minutes($section, $termId),
            ...$this->homeroomRequired($section, $termId),
            ...$this->noTeacher($section, $termId),
            ...$this->openSlots($section, $termId),
            ...$this->noRoom($section, $termId),
            ...$this->breaksAndShifts($section, $termId),
            ...$this->overloadedTeachers($section, $termId),
            ...$this->longTeachingDays($section, $termId),
            ...$this->subjectTwiceADay($section, $termId),
            ...$this->priorityMissing($section, $termId),
        ];

        $acknowledged = DB::table('schedule_flag_acknowledgements')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->pluck('flag_key')
            ->all();

        return array_map(fn (array $flag) => [
            ...$flag,
            'blocking' => $flag['blocking'] ?? false,
            'acknowledged' => in_array($flag['key'], $acknowledged),
        ], $flags);
    }

    private function adviser(Section $section): array
    {
        return $section->adviser_id ? [] : [[
            'key' => 'no_adviser',
            'type' => 'no_adviser',
            'severity' => 'amber',
            'message' => 'This section has no adviser.',
        ]];
    }

    /**
     * Every Senior High section, of any track, must have Homeroom Guidance on its schedule (team
     * decision, Nov 26, 2026). Red, so it is fixed before submitting. Shown once the schedule is
     * started, like the minutes flags.
     */
    private function homeroomRequired(Section $section, int $termId): array
    {
        $section->loadMissing('gradeLevel');
        if ($section->gradeLevel->level !== 'SHS') {
            return [];
        }
        $entries = ScheduleEntry::where('term_id', $termId)->where('section_id', $section->id)->where('status', '<>', 'rejected');
        if (! (clone $entries)->exists()) {
            return [];
        }

        $loading = SectionSubject::with('subject')->where('term_id', $termId)->where('section_id', $section->id)->get()
            ->first(fn (SectionSubject $item) => $item->subject->isHomeroom());
        $when = '';

        if (! $loading) {
            return [[
                'key' => 'homeroom_missing:loading',
                'type' => 'homeroom_missing',
                'severity' => 'red',
                'message' => "Senior High sections need Homeroom Guidance (HGP). Add it in step 2 of the Schedule Plotter: Add Schedule, then choose Homeroom Guidance.{$when}",
            ]];
        }
        if ((clone $entries)->where('section_subject_id', $loading->id)->exists()) {
            return [];
        }

        return [[
            'key' => "homeroom_missing:{$loading->id}",
            'type' => 'homeroom_missing',
            'severity' => 'red',
            'message' => "{$loading->subject->name} is not on the schedule yet; every Senior High section needs it.{$when}",
            'section_subject_id' => $loading->id,
        ]];
    }

    /**
     * A subject on the schedule without its teacher yet (Schedule Plotter step 2, Nov 29, 2026): red,
     * so its teacher is chosen in step 3 before the schedule is submitted.
     */
    private function noTeacher(Section $section, int $termId): array
    {
        return SectionSubject::with('subject')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->whereNull('teacher_id')
            ->whereExists(fn ($query) => $query->select(DB::raw(1))->from('schedule_entries')->whereColumn('schedule_entries.section_subject_id', 'section_subjects.id')->where('status', '<>', 'rejected'))
            ->get()
            ->sortBy(fn (SectionSubject $loading) => $loading->subject->name)
            ->map(fn (SectionSubject $loading) => [
                'key' => "no_teacher:{$loading->id}",
                'type' => 'no_teacher',
                'severity' => 'red',
                'message' => "{$loading->subject->name} has no teacher yet. Choose its teacher in step 3 (Assign Teacher).",
                'section_subject_id' => $loading->id,
            ])
            ->values()
            ->all();
    }

    private function minutes(Section $section, int $termId): array
    {
        // Before anything is placed, every subject is short. That is a to-do list, not a problem.
        $isStarted = ScheduleEntry::where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->exists();

        if (! $isStarted) {
            return [];
        }

        // Homeroom Guidance: at most 40 minutes a week in Junior High, 60 in Senior High (Nov 22, 2026).
        $level = $section->gradeLevel->level;
        $limit = Curriculum::homeroomMinutes($level);
        $rows = DB::table('subject_minutes_check')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->whereRaw("subject ~* 'home\s*room|\mhgp\M'")
            ->where('scheduled_minutes', '>', $limit)
            ->orderBy('subject')
            ->get();

        $flags = $rows->map(fn ($row) => [
            'key' => "minutes:{$row->section_subject_id}:{$row->scheduled_minutes}",
            'type' => 'minutes_over',
            'severity' => 'red',
            // Said as what to do: how many minutes to take away.
            'message' => "{$row->subject} has ".($row->scheduled_minutes - $limit)." minutes too many a week ({$row->scheduled_minutes} scheduled, at most {$limit}).",
            'section_subject_id' => $row->section_subject_id,
        ])->all();

        return $flags;
    }

    /**
     * A subject is face to face once a day (team decisions, Dec 4, 2026): two face-to-face classes of the same
     * subject on one day of a section are a conflict to fix before the timetable, saying the day and both times.
     * One face-to-face and one asynchronous class of it on the same day are fine.
     */
    private function subjectTwiceADay(Section $section, int $termId): array
    {
        return ScheduleEntry::with('sectionSubject.subject')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->whereNotNull('section_subject_id')
            ->where('is_async', false)
            ->orderBy('start_time')
            ->get()
            ->groupBy(fn (ScheduleEntry $entry) => "{$entry->section_subject_id}:{$entry->day_of_week}")
            ->filter(fn ($entries) => $entries->count() > 1)
            ->map(function ($entries) {
                $first = $entries->first();
                $times = $entries->map(fn (ScheduleEntry $entry) => ScheduleFormat::time($entry->start_time).' – '.ScheduleFormat::time($entry->end_time))->implode(' and ');

                return [
                    'key' => "subject_twice:{$first->section_subject_id}:{$first->day_of_week}",
                    'type' => 'subject_twice_a_day',
                    'severity' => 'red',
                    'message' => "{$first->subjectName()} is face to face on ".ScheduleFormat::dayName($first->day_of_week)." {$entries->count()} times ({$times}).",
                    'section_subject_id' => $first->section_subject_id,
                    'blocking' => true,
                ];
            })
            ->values()
            ->all();
    }

    /**
     * Priority subjects must be on the schedule (team decision, Dec 4, 2026): each priority subject offered to the
     * section this term (its grade's, or one added to it) that has no class yet is a conflict. Senior High HGP has
     * its own flag (homeroom_missing), so it is not said twice.
     */
    private function priorityMissing(Section $section, int $termId): array
    {
        $term = \App\Models\SchoolTerm::find($termId);
        $section->loadMissing('gradeLevel');
        $loaded = SectionSubject::where('term_id', $termId)->where('section_id', $section->id)->pluck('subject_id');
        $placed = DB::table('schedule_entries')
            ->join('section_subjects', 'section_subjects.id', '=', 'schedule_entries.section_subject_id')
            ->where('schedule_entries.term_id', $termId)
            ->where('schedule_entries.section_id', $section->id)
            ->where('schedule_entries.status', '<>', 'rejected')
            ->pluck('section_subjects.subject_id')
            ->unique();

        return \App\Models\Subject::where('school_year_id', $section->school_year_id)
            ->where('is_priority', true)
            ->where('is_active', true)
            ->where(fn ($query) => $query->whereNull('term_no')->orWhere('term_no', $term?->term_no))
            ->where(fn ($query) => $query->where('grade_level_id', $section->grade_level_id)->orWhereIn('id', $loaded))
            ->orderBy('name')
            ->get()
            ->reject(fn (\App\Models\Subject $subject) => $placed->contains($subject->id) || ($section->gradeLevel->level === 'SHS' && $subject->isHomeroom()))
            ->map(fn (\App\Models\Subject $subject) => [
                'key' => "priority_missing:{$subject->id}",
                'type' => 'priority_missing',
                'severity' => 'red',
                'message' => "{$subject->name} is a priority subject and is not on the schedule yet.",
                'blocking' => true,
            ])
            ->values()
            ->all();
    }

    /**
     * Open slots cannot be acknowledged: they must be filled before submitting.
     */
    private function openSlots(Section $section, int $termId): array
    {
        $count = ScheduleEntry::where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->whereNull('section_subject_id')
            ->whereNull('activity_id')
            ->count();

        return $count === 0 ? [] : [[
            'key' => 'open_slots',
            'type' => 'open_slots',
            'severity' => 'red',
            'message' => "{$count} open ".($count === 1 ? 'slot is' : 'slots are').' still unfilled.',
            'blocking' => true,
        ]];
    }

    /**
     * Classes imported before the section had a home room. Setting the home room fills them.
     */
    private function noRoom(Section $section, int $termId): array
    {
        $count = ScheduleEntry::where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->whereNotNull('section_subject_id')
            ->whereNull('room_id')
            // An asynchronous class needs no room.
            ->where('is_async', false)
            ->count();

        return $count === 0 ? [] : [[
            'key' => 'no_room',
            'type' => 'no_room',
            'severity' => 'red',
            'message' => "{$count} ".($count === 1 ? 'class has' : 'classes have').' no room yet. Set the home room of this section, or choose a room for each class.',
            'blocking' => true,
        ]];
    }

    /**
     * Normally impossible from the plotter. These catch entries left behind when a bell schedule changes.
     */
    private function breaksAndShifts(Section $section, int $termId): array
    {
        $patterns = DayPattern::forSection($section)->with('timeSlots')->get();
        $flags = [];

        $entries = ScheduleEntry::with('teacher')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->get();

        foreach ($entries as $entry) {
            $when = ScheduleFormat::dayName($entry->day_of_week).' at '.ScheduleFormat::time($entry->start_time);
            $pattern = $patterns->first(fn (DayPattern $item) => in_array($entry->day_of_week, $item->day_numbers));

            $overlapsBreak = $pattern?->timeSlots->contains(fn ($slot) => $slot->is_break
                && $slot->start_time < $entry->end_time
                && $slot->end_time > $entry->start_time);

            if ($overlapsBreak) {
                $flags[] = [
                    'key' => "overlaps_break:{$entry->id}",
                    'type' => 'overlaps_break',
                    'severity' => 'red',
                    'message' => "The entry on {$when} overlaps a break.",
                ];
            }

            if ($pattern && ! $pattern->timeSlots->contains(fn ($slot) => $slot->start_time <= $entry->start_time && $slot->end_time >= $entry->end_time)) {
                $flags[] = [
                    'key' => "outside_shift:{$entry->id}",
                    'type' => 'outside_shift',
                    'severity' => 'red',
                    'message' => "The entry on {$when} is outside the section's bell schedule.",
                ];
            }

            if ($entry->teacher && $this->isOutsideTeacherShift($entry, $section)) {
                $flags[] = [
                    'key' => "teacher_shift:{$entry->id}",
                    'type' => 'teacher_shift',
                    'severity' => 'amber',
                    'message' => "{$entry->teacher->printedName()} has the ".(['AM' => 'AM Session', 'PM' => 'PM Session', 'PART_TIME' => 'Mid-Day Session'][$entry->teacher->shift] ?? $entry->teacher->shift).", but teaches on {$when}.",
                ];
            }
        }

        return $flags;
    }

    private function isOutsideTeacherShift(ScheduleEntry $entry, Section $section): bool
    {
        // The hours of the teacher's session at the section's level (Dec 4, 2026), as the form checks them.
        $window = \App\Support\ShiftHours::window($section->gradeLevel->level, (string) $entry->teacher->shift);
        if ($entry->teacher->shift === 'WHOLE_DAY' || ! $window) {
            return false;
        }

        return ($window['from'] && substr($entry->start_time, 0, 5) < $window['from']) || ($window['to'] && substr($entry->end_time, 0, 5) > $window['to']);
    }

    /**
     * A teacher of this section who teaches more than 6 hours on a day this section has them
     * (RA 4670; team decision, Nov 21, 2026). Every section of the term counts, both levels.
     */
    private function longTeachingDays(Section $section, int $termId): array
    {
        $limit = (int) config('school.teacher_day_minutes');

        $rows = DB::table('schedule_entries AS e')
            ->join('teachers', 'teachers.id', '=', 'e.teacher_id')
            ->where('e.term_id', $termId)
            ->where('e.status', '<>', 'rejected')
            ->whereExists(fn ($query) => $query->from('schedule_entries AS own')
                ->whereColumn('own.teacher_id', 'e.teacher_id')
                ->whereColumn('own.day_of_week', 'e.day_of_week')
                ->where('own.term_id', $termId)
                ->where('own.section_id', $section->id)
                ->where('own.status', '<>', 'rejected'))
            ->groupBy('e.teacher_id', 'e.day_of_week', 'teachers.first_name', 'teachers.last_name')
            ->havingRaw('SUM(EXTRACT(EPOCH FROM (e.end_time - e.start_time)) / 60) > ?', [$limit])
            ->orderBy('teachers.last_name')
            ->orderBy('e.day_of_week')
            ->selectRaw('e.teacher_id, e.day_of_week, teachers.first_name, teachers.last_name, SUM(EXTRACT(EPOCH FROM (e.end_time - e.start_time)) / 60)::INT AS minutes')
            ->get();

        return $rows->map(fn ($row) => [
            'key' => "teacher_day_hours:{$row->teacher_id}:{$row->day_of_week}:{$row->minutes}",
            'type' => 'teacher_day_hours',
            'severity' => 'amber',
            'message' => "{$row->first_name} {$row->last_name} teaches ".ScheduleFormat::duration((int) $row->minutes).' on '.ScheduleFormat::dayName((int) $row->day_of_week).', more than '.ScheduleFormat::duration($limit).' a day.',
        ])->all();
    }

    private function overloadedTeachers(Section $section, int $termId): array
    {
        $rows = DB::table('teacher_load')
            ->join('section_subjects', function ($join) use ($termId, $section) {
                $join->on('section_subjects.teacher_id', '=', 'teacher_load.teacher_id')
                    ->where('section_subjects.term_id', $termId)
                    ->where('section_subjects.section_id', $section->id);
            })
            ->join('teachers', 'teachers.id', '=', 'teacher_load.teacher_id')
            ->where('teacher_load.term_id', $termId)
            ->where('teacher_load.is_overloaded', true)
            ->select('teachers.id', 'teachers.first_name', 'teachers.last_name', 'teacher_load.subject_count', 'teacher_load.adviser_credit', 'teacher_load.loads', 'teacher_load.max_subjects')
            ->distinct()
            ->get();

        return $rows->map(fn ($row) => [
            'key' => "teacher_overloaded:{$row->id}:{$row->loads}",
            'type' => 'teacher_overloaded',
            'severity' => 'amber',
            // Loads are classes (Dec 3, 2026).
            'message' => "Overload: {$row->first_name} {$row->last_name} has {$row->loads} classes this term, more than the limit of {$row->max_subjects}.",
        ])->all();
    }
}
