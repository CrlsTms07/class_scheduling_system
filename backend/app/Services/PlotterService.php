<?php

namespace App\Services;

use App\Models\Activity;
use App\Models\DayPattern;
use App\Models\Room;
use App\Models\ScheduleEntry;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\User;
use App\Support\Curriculum;
use App\Support\ScheduleFormat;
use Illuminate\Support\Facades\DB;

/**
 * Gathers everything the plotter screen needs for one section in one term.
 */
class PlotterService
{
    public function __construct(private FlagService $flags) {}

    /**
     * @return array<string, mixed>
     */
    public function forSection(Section $section, int $termId, User $user): array
    {
        $section->loadMissing(['gradeLevel', 'adviser', 'homeRoom.building']);

        $status = DB::table('section_term_status')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->value('status');

        $canPlot = $user->can('plot', $section);

        return [
            'section' => [
                'id' => $section->id,
                'name' => $section->name,
                'label' => $section->label(),
                'level' => $section->gradeLevel->level,
                'grade' => $section->gradeLevel->grade,
                'shift' => $section->shift,
                // The hours its shift may use, for the check of a typed time (null: no limit).
                'shift_window' => \App\Support\ShiftHours::window($section->gradeLevel->level, (string) $section->shift),
                'adviser' => $section->adviser?->printedName(),
                // "Add HGP" starts with the adviser as its teacher (Nov 26, 2026).
                'adviser_id' => $section->adviser_id,
                'home_room_id' => $section->home_room_id,
            ],
            'status' => $status,
            'can_plot' => $canPlot,
            'can_edit' => $canPlot && in_array($status, ['not_started', 'draft']),
            'last_review' => $this->lastReview($section, $termId),
            'patterns' => $this->patterns($section),
            'loading' => $this->loading($section, $termId),
            'entries' => $this->entries($section, $termId, $status),
            'rooms' => Room::with('building')
                ->where('is_active', true)
                ->forLevel($section->gradeLevel->level)
                ->orderBy('room_number')
                ->get()
                ->map(fn (Room $room) => ['id' => $room->id, 'label' => $room->label(), 'room_name' => $room->room_name, 'is_lab' => (bool) $room->is_lab])
                ->values(),
            'flags' => $this->flags->forSection($section, $termId),
            // The hours of each session at this level, so the form checks a teacher's session as it is filled in.
            'shift_windows' => collect(['AM', 'PM', 'PART_TIME', 'WHOLE_DAY'])->mapWithKeys(fn ($shift) => [$shift => \App\Support\ShiftHours::window($section->gradeLevel->level, $shift)])->filter()->all(),
            'activities' => Activity::where('school_year_id', $section->school_year_id)
                ->forLevel($section->gradeLevel->level)
                ->orderBy('name')
                ->get(['id', 'name'])
                ->toArray(),
            // How many sections "Apply to" reaches, for its labels.
            'apply_counts' => [
                'grade' => Section::visibleTo($user)->where('school_year_id', $section->school_year_id)
                    ->where('grade_level_id', $section->grade_level_id)->count(),
                'all' => Section::visibleTo($user)->where('school_year_id', $section->school_year_id)->count(),
            ],
        ];
    }

    /**
     * The Admin's latest decision on this section's entries, with its remarks.
     *
     * @return array<string, mixed>|null
     */
    private function lastReview(Section $section, int $termId): ?array
    {
        $review = DB::table('schedule_reviews')
            ->join('users', 'users.id', '=', 'schedule_reviews.reviewed_by')
            ->whereIn('schedule_reviews.id', ScheduleEntry::where('term_id', $termId)
                ->where('section_id', $section->id)
                ->whereNotNull('review_id')
                ->select('review_id'))
            ->orderByDesc('schedule_reviews.id')
            ->first(['schedule_reviews.action', 'schedule_reviews.remarks', 'schedule_reviews.created_at', 'users.first_name', 'users.last_name']);

        return $review ? [
            'action' => $review->action,
            'remarks' => $review->remarks,
            'reviewed_by' => "{$review->first_name} {$review->last_name}",
            'created_at' => $review->created_at,
        ] : null;
    }

    private function patterns(Section $section)
    {
        return DayPattern::forSection($section)
            ->with('timeSlots')
            ->orderBy('id')
            ->get()
            ->map(fn (DayPattern $pattern) => [
                'id' => $pattern->id,
                'name' => $pattern->name,
                'days' => $pattern->day_numbers,
                'slots' => $pattern->timeSlots->map(fn ($slot) => [
                    'id' => $slot->id,
                    'period_no' => $slot->period_no,
                    'label' => $slot->label,
                    'start_time' => ScheduleFormat::shortTime($slot->start_time),
                    'end_time' => ScheduleFormat::shortTime($slot->end_time),
                    'minutes' => ScheduleFormat::minutesBetween($slot->start_time, $slot->end_time),
                    'is_break' => $slot->is_break,
                    'is_async' => (bool) $slot->is_async,
                ])->values(),
            ])
            ->values();
    }

    private function loading(Section $section, int $termId)
    {
        $scheduled = DB::table('subject_minutes_check')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->pluck('scheduled_minutes', 'section_subject_id');

        // On how many days each subject is on the schedule: a subject is complete when its days
        // reach the sessions of its target, so a shorter Friday period still counts.
        $days = DB::table('schedule_entries')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->whereNotNull('section_subject_id')
            ->groupBy('section_subject_id')
            // Face-to-face days only: a Senior High asynchronous session is not a block (Nov 22, 2026).
            ->selectRaw('section_subject_id, COUNT(DISTINCT day_of_week) FILTER (WHERE NOT is_async) AS days')
            ->pluck('days', 'section_subject_id');
        // Senior High asynchronous minutes, shown apart from the face-to-face ones.
        $async = DB::table('schedule_entries')
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->where('is_async', true)
            ->whereNotNull('section_subject_id')
            ->groupBy('section_subject_id')
            ->selectRaw('section_subject_id, SUM(EXTRACT(EPOCH FROM (end_time - start_time)) / 60)::INT AS minutes')
            ->pluck('minutes', 'section_subject_id');
        $level = $section->gradeLevel->level;

        return SectionSubject::with(['subject', 'teacher'])
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->get()
            ->sortBy(fn (SectionSubject $loading) => [! $loading->subject->is_priority, $loading->subject->name])
            ->map(fn (SectionSubject $loading) => [
                'id' => $loading->id,
                'subject_id' => $loading->subject_id,
                'teacher_id' => $loading->teacher_id,
                'subject' => $loading->subject->name,
                'is_priority' => $loading->subject->is_priority,
                // No typed minutes any more (Nov 21, 2026): only Homeroom has a limit (40 JHS, 60 SHS).
                'required_minutes' => $loading->subject->isHomeroom() ? Curriculum::homeroomMinutes($level) : null,
                'scheduled_minutes' => (int) ($scheduled[$loading->id] ?? 0),
                'scheduled_async_minutes' => (int) ($async[$loading->id] ?? 0),
                // The MATATAG weekly target, a guide only (config/curriculum.php, Nov 21, 2026).
                'target' => Curriculum::targetFor($loading->subject->name, $level),
                'days_placed' => (int) ($days[$loading->id] ?? 0),
                // No teacher yet in step 2 of the Schedule Plotter (Nov 29, 2026).
                'teacher' => $loading->teacher?->printedName(),
            ])
            ->values();
    }

    /**
     * Rejected entries are only shown while the section is rejected, so the
     * scheduler can see what the Admin was looking at.
     */
    private function entries(Section $section, int $termId, ?string $status)
    {
        return ScheduleEntry::with(['sectionSubject.subject', 'activity', 'teacher', 'room.building'])
            ->where('term_id', $termId)
            ->where('section_id', $section->id)
            ->when($status !== 'rejected', fn ($query) => $query->where('status', '<>', 'rejected'))
            ->get()
            ->map(fn (ScheduleEntry $entry) => [
                'id' => $entry->id,
                'day' => $entry->day_of_week,
                'start_time' => ScheduleFormat::shortTime($entry->start_time),
                'end_time' => ScheduleFormat::shortTime($entry->end_time),
                'status' => $entry->status,
                'section_subject_id' => $entry->section_subject_id,
                'activity_id' => $entry->activity_id,
                'subject' => $entry->subjectName(),
                'teacher' => $entry->teacher?->printedName(),
                'room_id' => $entry->room_id,
                'room' => $entry->is_async ? 'Asynchronous' : $entry->room?->label(),
                'is_async' => (bool) $entry->is_async,
            ])
            ->values();
    }
}
