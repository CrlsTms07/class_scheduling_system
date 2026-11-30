<?php

namespace App\Http\Requests;

use App\Models\DayPattern;
use App\Models\GradeLevel;
use App\Support\Curriculum;
use App\Support\ScheduleFormat;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * The fixed HGP day and time of a grade (team decision, Nov 30, 2026): a day (Monday to Friday) and a
 * start and end time, at most the department's HGP limit (40 minutes Junior High, 60 Senior High).
 * Only for the grades the user schedules; one per grade a school year.
 */
class SaveHomeroomTimeRequest extends FormRequest
{
    public function authorize(): bool
    {
        $level = GradeLevel::whereKey($this->integer('grade_level_id'))->value('level');

        return $this->user()->can('manage', [DayPattern::class, $level])
            && in_array($this->integer('grade_level_id'), $this->user()->gradeLevelIdsInScope());
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $editing = $this->route('homeroomTime');
        $yearId = $this->route('schoolYear')?->id ?? \Illuminate\Support\Facades\DB::table('homeroom_times')->where('id', $editing)->value('school_year_id');

        return [
            'grade_level_id' => ['required', 'integer', 'exists:grade_levels,id', Rule::unique('homeroom_times', 'grade_level_id')->where('school_year_id', $yearId)->ignore($editing)],
            'day' => ['required', 'integer', 'between:1,5'],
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
            'grade_level_id.unique' => 'This grade already has its HGP time. Edit that one instead.',
            'end_time.after' => 'The end time must be after the start time.',
        ];
    }

    public function after(): array
    {
        return [function (Validator $validator) {
            if ($validator->errors()->isNotEmpty()) {
                return;
            }
            $level = GradeLevel::whereKey($this->integer('grade_level_id'))->value('level');
            $limit = Curriculum::homeroomMinutes($level);
            if (ScheduleFormat::minutesBetween($this->input('start_time'), $this->input('end_time')) > $limit) {
                $validator->errors()->add('end_time', "HGP takes at most {$limit} minutes.");
            }
        }];
    }
}
