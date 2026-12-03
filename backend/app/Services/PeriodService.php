<?php

namespace App\Services;

use App\Models\DayPattern;
use App\Models\SchoolYear;
use App\Models\Section;
use App\Models\TimeSlot;
use App\Models\User;
use App\Support\ScheduleFormat;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Typed times, for building a schedule by hand from the start. A time that matches a period of
 * the section's bell schedule uses that period. A new time becomes a new period (or break) of the
 * bell schedule, so the conflict rules and the Class Program keep working the same way.
 * A day with no bell schedule yet gets one. A time that overlaps a break is refused; class hours of the
 * session may overlap, since each section keeps its own times (Dec 2, 2026).
 */
class PeriodService
{
    private const DAY_NAMES = [1 => 'Monday', 2 => 'Tuesday', 3 => 'Wednesday', 4 => 'Thursday', 5 => 'Friday'];

    public function __construct(private TimeSlotService $slots) {}

    /**
     * @param  array<int, int>  $days
     * @return array<int, int> the time slot used on each day
     */
    public function resolve(Section $section, array $days, string $start, string $end, bool $isBreak, ?string $label, User $user, bool $isAsync = false): array
    {
        $start = substr($start, 0, 5);
        $end = substr($end, 0, 5);

        if ($end <= $start) {
            throw ValidationException::withMessages(['end_time' => 'The end time ('.ScheduleFormat::time($end).') must be after the start time ('.ScheduleFormat::time($start).').']);
        }

        // Inside the hours of the section's shift (Junior High, Nov 22, 2026), or, for an asynchronous class of a
        // grade with its own asynchronous hours, inside those (Grade 12: 6:00 AM to 12:00 noon, Dec 3, 2026).
        $section->loadMissing('gradeLevel');
        $asyncHours = $isAsync ? config('school.async_hours.'.$section->gradeLevel->grade) : null;
        if ($asyncHours) {
            if ($start < $asyncHours['from'] || $end > $asyncHours['to']) {
                throw ValidationException::withMessages([$end > $asyncHours['to'] ? 'end_time' : 'start_time' => "Grade {$section->gradeLevel->grade}'s asynchronous session is in the morning, from ".ScheduleFormat::time($asyncHours['from']).' up to '.ScheduleFormat::time($asyncHours['to']).' noon. '.ScheduleFormat::time($start).' – '.ScheduleFormat::time($end).' is outside it.']);
            }
        }
        $problem = $asyncHours ? null : \App\Support\ShiftHours::problem($section->gradeLevel->level, (string) $section->shift, $start, $end);
        if ($problem !== null) {
            throw ValidationException::withMessages([str_contains($problem, 'start at') ? 'start_time' : 'end_time' => $problem]);
        }
        // Senior High AM: a typed class time ends by 12:20 PM, before the BREAK (Nov 25, 2026).
        $faceToFace = $isBreak || $isAsync ? null : \App\Support\ShiftHours::faceToFaceProblem($section->gradeLevel->level, (string) $section->shift, $end);
        if ($faceToFace !== null) {
            throw ValidationException::withMessages(['end_time' => $faceToFace]);
        }

        return DB::transaction(function () use ($section, $days, $start, $end, $isBreak, $label, $user, $isAsync) {
            $section->loadMissing('gradeLevel');
            $this->coverDays($section, $days, $user);

            $used = [];
            foreach ($days as $day) {
                $pattern = $this->patternsOf($section)->first(fn (DayPattern $item) => in_array((int) $day, $item->day_numbers, true));
                $used[(int) $day] = $this->slotIn($pattern, $start, $end, $isBreak, $label, $user, $isAsync)->id;
            }

            return $used;
        });
    }

    /** Days with no bell schedule for the section's department and shift get one, together. */
    private function coverDays(Section $section, array $days, User $user): void
    {
        $patterns = $this->patternsOf($section);
        $covered = $patterns->flatMap(fn (DayPattern $pattern) => $pattern->day_numbers)->all();
        // With no bell schedule at all, cover the whole week.
        $missing = $patterns->isEmpty() ? [1, 2, 3, 4, 5] : array_values(array_diff(array_map('intval', $days), $covered));

        if ($missing === []) {
            return;
        }

        sort($missing);
        // Junior High Fridays have their own class hours; Monday to Thursday share one (Dec 2, 2026).
        $groups = $section->gradeLevel->level === 'JHS'
            ? [array_values(array_filter($missing, fn ($day) => $day <= 4)), array_values(array_filter($missing, fn ($day) => $day === 5))]
            : [$missing];
        foreach (array_filter($groups) as $group) {
            $this->slots->createPattern(SchoolYear::findOrFail($section->school_year_id), [
                'level' => $section->gradeLevel->level,
                'shift' => $section->shift,
                'name' => $this->nameOf($group),
                'days' => $group,
            ], $user);
        }
    }

    private function slotIn(DayPattern $pattern, string $start, string $end, bool $isBreak, ?string $label, User $user, bool $isAsync = false): TimeSlot
    {
        $same = $pattern->timeSlots->first(fn (TimeSlot $slot) => substr($slot->start_time, 0, 5) === $start && substr($slot->end_time, 0, 5) === $end);

        if ($same) {
            if ($same->is_break !== $isBreak || (bool) $same->is_async !== $isAsync) {
                $this->refuse($same, $pattern);
            }

            return $same;
        }

        // Times are free (Dec 2, 2026): other sections may use overlapping class hours. Only a BREAK of the day
        // is in the way; a time the section itself already uses is refused when the class is placed.
        $overlapping = $pattern->timeSlots->first(fn (TimeSlot $slot) => $slot->is_break && substr($slot->start_time, 0, 5) < $end && substr($slot->end_time, 0, 5) > $start);
        if ($overlapping) {
            $this->refuse($overlapping, $pattern);
        }

        $slot = $this->slots->addSlot($pattern, [
            'is_break' => $isBreak,
            'is_async' => $isAsync,
            'label' => $isBreak ? ($label ?: 'Break') : ($isAsync ? 'Asynchronous session' : null),
            'start_time' => $start,
            'end_time' => $end,
        ], $user);
        $pattern->load('timeSlots');

        return $slot->fresh();
    }

    private function refuse(TimeSlot $slot, DayPattern $pattern): never
    {
        $name = $slot->is_break ? ($slot->label ?: 'a break') : "Period {$slot->period_no}";
        $from = ScheduleFormat::time($slot->start_time);
        $to = ScheduleFormat::time($slot->end_time);

        throw ValidationException::withMessages([
            'start_time' => "This overlaps {$name} ({$from} – {$to}) of the {$pattern->name} bell schedule. Choose a time that fits around it, or pick that period.",
        ]);
    }

    private function patternsOf(Section $section)
    {
        return DayPattern::where('school_year_id', $section->school_year_id)
            ->where('level', $section->gradeLevel->level)
            ->where('shift', $section->shift)
            ->with('timeSlots')
            ->orderBy('id')
            ->get();
    }

    /** "Monday – Friday", "Monday – Thursday" or "Tuesday, Friday". */
    private function nameOf(array $days): string
    {
        $isRun = $days === range($days[0], end($days));

        return count($days) === 1
            ? self::DAY_NAMES[$days[0]]
            : ($isRun ? self::DAY_NAMES[$days[0]].' – '.self::DAY_NAMES[end($days)] : implode(', ', array_map(fn ($day) => self::DAY_NAMES[$day], $days)));
    }
}
