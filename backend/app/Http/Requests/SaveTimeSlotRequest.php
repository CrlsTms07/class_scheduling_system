<?php

namespace App\Http\Requests;

use App\Models\DayPattern;
use App\Models\TimeSlot;
use App\Support\ScheduleFormat;
use App\Support\ShiftHours;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Validator;

class SaveTimeSlotRequest extends FormRequest
{
    public function authorize(): bool
    {
        $pattern = $this->route('dayPattern') ?? $this->route('timeSlot')?->dayPattern;

        return $this->user()->can('manage', [DayPattern::class, $pattern?->level]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'is_break' => ['required', 'boolean'],
            'is_async' => ['sometimes', 'boolean'],
            'label' => ['nullable', 'string', 'max:40', 'required_if_accepted:is_break'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'label.required_if_accepted' => 'Name this break, like BREAK or Lunch.',
            'end_time.after' => 'The end time must be after the start time.',
        ];
    }

    public function after(): array
    {
        return [
            fn (Validator $validator) => $this->validateNoOverlap($validator),
            // Inside the hours of the shift (Junior High, Nov 22, 2026).
            function (Validator $validator) {
                $pattern = $this->route('dayPattern') ?? $this->route('timeSlot')?->dayPattern;
                if ($validator->errors()->has('start_time') || $validator->errors()->has('end_time') || ! $pattern) {
                    return;
                }
                $problem = ShiftHours::problem($pattern->level, $pattern->shift, (string) $this->input('start_time'), (string) $this->input('end_time'));
                if ($problem !== null) {
                    $validator->errors()->add(str_contains($problem, 'start at') ? 'start_time' : 'end_time', $problem);

                    return;
                }
                // Senior High AM: a face-to-face period ends by 12:20 PM (Nov 25, 2026).
                if (! $this->boolean('is_break') && ! $this->boolean('is_async')) {
                    $faceToFace = ShiftHours::faceToFaceProblem($pattern->level, $pattern->shift, (string) $this->input('end_time'));
                    if ($faceToFace !== null) {
                        $validator->errors()->add('end_time', $faceToFace);
                    }
                }
            },
            function (Validator $validator) {
                if (! $this->boolean('is_async')) {
                    return;
                }
                $pattern = $this->route('dayPattern') ?? $this->route('timeSlot')?->dayPattern;
                if ($this->boolean('is_break')) {
                    $validator->errors()->add('is_async', 'A break cannot be asynchronous; only a period can.');
                } elseif ($pattern && $pattern->level !== 'SHS') {
                    $validator->errors()->add('is_async', 'Asynchronous sessions are for Senior High only.');
                }
            },
        ];
    }

    /**
     * Back-to-back is fine: a period may start the minute the previous one ends.
     */
    private function validateNoOverlap(Validator $validator): void
    {
        if ($validator->errors()->isNotEmpty()) {
            return;
        }

        $editing = $this->route('timeSlot');
        $patternId = $editing?->day_pattern_id ?? $this->route('dayPattern')->id;

        $overlapping = TimeSlot::where('day_pattern_id', $patternId)
            ->where('start_time', '<', $this->input('end_time'))
            ->where('end_time', '>', $this->input('start_time'))
            ->when($editing, fn ($query) => $query->whereKeyNot($editing->id))
            ->first();

        if ($overlapping) {
            $name = $overlapping->is_break ? $overlapping->label : "Period {$overlapping->period_no}";
            $from = ScheduleFormat::time($overlapping->start_time);
            $to = ScheduleFormat::time($overlapping->end_time);

            $validator->errors()->add('start_time', "This overlaps {$name} ({$from} – {$to}).");
        }
    }
}
