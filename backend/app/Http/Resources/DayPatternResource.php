<?php

namespace App\Http\Resources;

use App\Services\TimeSlotService;
use App\Support\Curriculum;
use App\Support\ScheduleFormat;
use App\Support\ShiftHours;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class DayPatternResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        $service = app(TimeSlotService::class);

        return [
            'id' => $this->id,
            'level' => $this->level,
            'shift' => $this->shift,
            'name' => $this->name,
            'days' => $this->day_numbers,
            'locked_reason' => $service->whyLocked($this->resource),
            // The hours this shift may use, for the checks while typing (null: no limit).
            'shift_window' => ShiftHours::window($this->level, $this->shift),
            // Senior High AM: face-to-face classes end by 12:20 PM (Nov 25, 2026); null otherwise.
            'face_to_face_until' => ShiftHours::faceToFaceUntil($this->level, $this->shift),
            'homeroom_minutes' => Curriculum::homeroomMinutes($this->level),
            'slots' => $this->timeSlots->map(fn ($slot) => [
                'id' => $slot->id,
                'period_no' => $slot->period_no,
                'label' => $slot->label,
                'start_time' => ScheduleFormat::shortTime($slot->start_time),
                'end_time' => ScheduleFormat::shortTime($slot->end_time),
                'minutes' => ScheduleFormat::minutesBetween($slot->start_time, $slot->end_time),
                'is_break' => $slot->is_break,
                'is_async' => (bool) $slot->is_async,
                'locked_reason' => $service->whySlotLocked($slot),
                // What deleting it would take with it, or why it cannot be deleted.
                'in_use' => $service->classesInSlot($slot),
                'delete_blocked_reason' => $service->whySlotCannotBeDeleted($slot),
            ])->values(),
        ];
    }
}
