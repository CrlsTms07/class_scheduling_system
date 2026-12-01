<?php

use App\Models\DayPattern;
use App\Models\ScheduleEntry;
use App\Models\Section;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Junior High Fridays have their own class hours (team decision, Dec 2, 2026). An older Junior High
 * bell schedule with Friday and other days gives Friday up: Friday gets its BREAKs and the class hours
 * its classes already use, so nothing placed changes; the other days keep the rest. Classes are matched
 * to class hours by time, so no class moves.
 */
return new class extends Migration
{
    private const NAMES = [1 => 'Monday', 2 => 'Tuesday', 3 => 'Wednesday', 4 => 'Thursday', 5 => 'Friday'];

    public function up(): void
    {
        DB::transaction(function () {
            $shared = DayPattern::where('level', 'JHS')->with('timeSlots')->get()
                ->filter(fn (DayPattern $pattern) => in_array(5, $pattern->day_numbers, true) && count($pattern->day_numbers) > 1);

            foreach ($shared as $pattern) {
                $rest = array_values(array_diff($pattern->day_numbers, [5]));
                $pattern->update(['name' => $this->nameOf($rest), 'days' => '{'.implode(',', $rest).'}']);
                $friday = DayPattern::create([
                    'school_year_id' => $pattern->school_year_id, 'level' => 'JHS', 'shift' => $pattern->shift, 'name' => 'Friday', 'days' => '{5}',
                ]);

                $sections = Section::where('school_year_id', $pattern->school_year_id)->where('shift', $pattern->shift)
                    ->whereHas('gradeLevel', fn ($query) => $query->where('level', 'JHS'))->select('id');
                $starts = ScheduleEntry::where('day_of_week', 5)->whereIn('section_id', $sections)->pluck('start_time')->map(fn ($time) => substr($time, 0, 5));

                foreach ($pattern->timeSlots as $slot) {
                    $from = substr($slot->start_time, 0, 5);
                    $to = substr($slot->end_time, 0, 5);
                    if ($slot->is_break || $starts->contains(fn ($start) => $start >= $from && $start < $to)) {
                        $copy = $slot->replicate();
                        $copy->day_pattern_id = $friday->id;
                        $copy->save();
                    }
                }
            }
        });
    }

    /** The split cannot be undone safely once Friday has its own times. */
    public function down(): void {}

    /** @param array<int, int> $days */
    private function nameOf(array $days): string
    {
        $isRun = $days === range($days[0], end($days));

        return count($days) === 1 ? self::NAMES[$days[0]]
            : ($isRun ? self::NAMES[$days[0]].' – '.self::NAMES[end($days)] : implode(', ', array_map(fn ($day) => self::NAMES[$day], $days)));
    }
};
