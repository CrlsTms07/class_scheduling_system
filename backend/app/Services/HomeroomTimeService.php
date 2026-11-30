<?php

namespace App\Services;

use App\Models\DayPattern;
use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\Subject;
use App\Models\TimeSlot;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * The fixed HGP day and time of each grade, per school year (team decision, Nov 30, 2026). The
 * plotter shows Homeroom Guidance at this time; the defaults come from config('school.homeroom_times').
 */
class HomeroomTimeService
{
    public function __construct(private AuditLogger $audit) {}

    /**
     * The HGP times of a school year the user may see, by grade.
     *
     * @return array<int, array{id: int, grade_level_id: int, grade: int, level: string, day: int, start_time: string, end_time: string}>
     */
    public function forYear(int $schoolYearId, User $user): array
    {
        return DB::table('homeroom_times')
            ->join('grade_levels', 'grade_levels.id', '=', 'homeroom_times.grade_level_id')
            ->where('homeroom_times.school_year_id', $schoolYearId)
            ->whereIn('homeroom_times.grade_level_id', $user->gradeLevelIdsInScope())
            ->orderBy('grade_levels.grade')
            ->get(['homeroom_times.*', 'grade_levels.grade', 'grade_levels.level'])
            ->map(fn ($row) => $this->row($row))
            ->all();
    }

    /** @return array{day: int, start_time: string, end_time: string}|null */
    public function forGrade(int $schoolYearId, int $gradeLevelId): ?array
    {
        $row = DB::table('homeroom_times')->where('school_year_id', $schoolYearId)->where('grade_level_id', $gradeLevelId)->first();

        return $row ? ['day' => (int) $row->day_of_week, 'start_time' => substr($row->start_time, 0, 5), 'end_time' => substr($row->end_time, 0, 5)] : null;
    }

    /** @param array{grade_level_id: int, day: int, start_time: string, end_time: string} $data */
    public function save(int $schoolYearId, array $data, User $user, ?int $id = null): void
    {
        $values = ['grade_level_id' => $data['grade_level_id'], 'day_of_week' => $data['day'], 'start_time' => $data['start_time'], 'end_time' => $data['end_time']];
        if ($id) {
            DB::table('homeroom_times')->where('id', $id)->update($values);
        } else {
            $id = DB::table('homeroom_times')->insertGetId(['school_year_id' => $schoolYearId, ...$values]);
        }
        $this->audit->log($user, 'update', 'homeroom_times', $id, null, $values);
    }

    public function delete(int $id, User $user): void
    {
        DB::table('homeroom_times')->where('id', $id)->delete();
        $this->audit->log($user, 'delete', 'homeroom_times', $id);
    }

    /**
     * Puts the section's Homeroom Guidance at its grade's fixed HGP time (team decision, Dec 1, 2026:
     * HGP is set in the Schedule Plotter, not added on the Subjects page). The subject and the
     * section's loading are made when missing (no teacher yet: step 3). Nothing changes when HGP is
     * already on the schedule. Returns what was placed, or null when it already was.
     *
     * @return array{day: int, start_time: string, end_time: string}|null
     */
    public function place(SchoolTerm $term, Section $section, User $user): ?array
    {
        $time = $this->forGrade($section->school_year_id, $section->grade_level_id);
        if (! $time) {
            throw ValidationException::withMessages(['homeroom' => 'This grade has no HGP time yet. Set it with "Set HGP time" in the class hours.']);
        }

        $level = $section->loadMissing('gradeLevel')->gradeLevel->level;
        $subject = Subject::where('school_year_id', $section->school_year_id)->whereRaw("name ~* 'home\s*room'")
            ->where(fn ($query) => $query->whereNull('level')->orWhere('level', $level))
            ->where(fn ($query) => $query->whereNull('grade_level_id')->orWhere('grade_level_id', $section->grade_level_id))
            ->first()
            ?? Subject::create(['school_year_id' => $section->school_year_id, 'level' => $level, 'code' => 'HGP', 'name' => 'Homeroom Guidance', 'subject_type' => 'other', 'is_priority' => true, 'is_active' => true]);
        app(TeacherLoadingService::class)->assign($term, $section, $subject, null, $user);
        $loading = SectionSubject::where('term_id', $term->id)->where('section_id', $section->id)->where('subject_id', $subject->id)->firstOrFail();
        if (DB::table('schedule_entries')->where('section_subject_id', $loading->id)->where('status', '<>', 'rejected')->exists()) {
            return null;
        }

        // The period holding the HGP time, or a new period at exactly that time.
        $patternIds = DayPattern::forSection($section->loadMissing('gradeLevel'))->get()
            ->filter(fn (DayPattern $pattern) => in_array($time['day'], $pattern->day_numbers, true))
            ->pluck('id');
        $slot = TimeSlot::whereIn('day_pattern_id', $patternIds)
            ->where('is_break', false)
            ->where('start_time', '<=', $time['start_time'])
            ->where('end_time', '>=', $time['end_time'])
            ->first();
        if (! $slot) {
            $slotId = app(PeriodService::class)->resolve($section, [$time['day']], $time['start_time'], $time['end_time'], false, null, $user)[$time['day']];
            $slot = TimeSlot::findOrFail($slotId);
        }
        // shortcut: HGP takes the first or the last minutes of a longer period, not its middle; a time in
        // the middle of a period needs class hours with a period that starts or ends with it.
        $hour = substr($slot->start_time, 0, 5) < $time['start_time'] ? 'last' : 'first';
        app(ScheduleService::class)->assign($term->id, $section, $slot, $loading, $slot->is_async ? null : $section->home_room_id, [$time['day']], $user, $hour);

        return $time;
    }

    /** The default HGP times for a new school year (grades with one already keep theirs). */
    public function addDefaults(int $schoolYearId): void
    {
        foreach (config('school.homeroom_times') as $grade => [$day, $start, $end]) {
            $gradeId = DB::table('grade_levels')->where('grade', $grade)->value('id');
            if ($gradeId) {
                DB::table('homeroom_times')->insertOrIgnore(['school_year_id' => $schoolYearId, 'grade_level_id' => $gradeId, 'day_of_week' => $day, 'start_time' => $start, 'end_time' => $end]);
            }
        }
    }

    /** @return array{id: int, grade_level_id: int, grade: int, level: string, day: int, start_time: string, end_time: string} */
    private function row(object $row): array
    {
        return [
            'id' => (int) $row->id,
            'grade_level_id' => (int) $row->grade_level_id,
            'grade' => (int) $row->grade,
            'level' => $row->level,
            'day' => (int) $row->day_of_week,
            'start_time' => substr($row->start_time, 0, 5),
            'end_time' => substr($row->end_time, 0, 5),
        ];
    }
}
