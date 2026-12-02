<?php

namespace App\Http\Requests;

use App\Models\DayPattern;
use Illuminate\Foundation\Http\FormRequest;

/**
 * A typed time for a section: the period it matches, or a new period or break of the bell
 * schedule. Who plots the section and may change its department's bell schedules can do this.
 */
class ResolvePeriodRequest extends FormRequest
{
    public function authorize(): bool
    {
        $section = $this->route('section');

        return $this->user()->can('plot', $section)
            && $this->user()->can('manage', [DayPattern::class, $section->gradeLevel->level]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'days' => ['required', 'array', 'min:1', 'max:5'],
            'days.*' => ['integer', 'distinct', 'between:1,5'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'is_break' => ['sometimes', 'boolean'],
            // The asynchronous session (Senior High): a class time that needs no room (Dec 2, 2026).
            'is_async' => ['sometimes', 'boolean', 'declined_if:is_break,true'],
            'label' => ['nullable', 'string', 'max:40'],
        ];
    }

    public function messages(): array
    {
        $time = fn ($value) => is_string($value) && preg_match('/^\d{2}:\d{2}$/', $value) ? \App\Support\ScheduleFormat::time($value) : $value;

        return ['end_time.after' => 'The end time ('.$time($this->input('end_time')).') must be after the start time ('.$time($this->input('start_time')).').'];
    }
}
