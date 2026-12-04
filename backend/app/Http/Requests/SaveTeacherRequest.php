<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class SaveTeacherRequest extends FormRequest
{
    public const SUFFIXES = ['Jr.', 'Sr.', 'II', 'III', 'IV', 'V'];

    public function authorize(): bool
    {
        return $this->user()->can('manage-school-records');
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'personnel_type' => ['required', Rule::in(['teaching'])],
            'first_name' => ['required', 'string', 'max:60'],
            // A middle initial and a suffix from a short list (Dec 4, 2026).
            'middle_name' => ['nullable', 'string', 'regex:/^\p{L}$/u'],
            'last_name' => ['required', 'string', 'max:60'],
            'suffix' => ['nullable', Rule::in(self::SUFFIXES)],
            // Every teacher belongs to one department (beneficiary review, Nov 21, 2026).
            'department_id' => ['required', 'integer', 'exists:departments,id'],
            // The Admin's "Department of": gives a department with no level yet its level.
            'department_level' => ['nullable', Rule::in(['JHS', 'SHS'])],
            'designation_id' => ['required', 'integer', 'exists:designations,id'],
            'shift' => ['required', Rule::in(['AM', 'PM', 'WHOLE_DAY', 'PART_TIME'])],
            'is_active' => ['required', 'boolean'],
            'task_ids' => ['present', 'array'],
            'task_ids.*' => ['integer', 'distinct', 'exists:teaching_tasks,id'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'department_id.required' => 'Choose the department. Every teacher belongs to one.',
            'designation_id.required' => 'Choose the designation, like Teacher I or Master Teacher I.',
            'middle_name.regex' => 'Type the middle initial only, one letter like D.',
            'suffix.in' => 'Choose a suffix from the list: Jr., Sr., II, III, IV or V.',
        ];
    }

    /**
     * Only teaching personnel are in the system (team decision, Nov 21, 2026: class scheduling is
     * its only focus; non-teaching personnel are out of scope).
     */
    protected function prepareForValidation(): void
    {
        // "D." is kept as "D", and "jr" as "Jr.".
        $middle = trim((string) $this->input('middle_name'));
        $suffix = trim((string) $this->input('suffix'));
        $known = collect(self::SUFFIXES)->first(fn ($item) => strcasecmp(rtrim($item, '.'), rtrim($suffix, '.')) === 0);
        $this->merge([
            'personnel_type' => 'teaching',
            'middle_name' => $middle === '' ? null : mb_strtoupper(rtrim($middle, '.')),
            'suffix' => $suffix === '' ? null : ($known ?? $suffix),
        ]);
    }

    public function after(): array
    {
        return [function (\Illuminate\Validation\Validator $validator) {
            // One record per teacher (Dec 2-3, 2026): the same name, or one written with an initial ("J. Baculod").
            if (! $validator->errors()->hasAny(['first_name', 'last_name'])) {
                $teacher = $this->route('teacher');
                $repeat = \App\Models\Teacher::likelySame($this->input('first_name'), $this->input('middle_name'), $this->input('last_name'), $this->input('suffix'), is_object($teacher) ? $teacher->id : $teacher);
                if ($repeat) {
                    $validator->errors()->add('last_name', "This teacher is already on the Teachers list as {$repeat->printedName()}. Edit that record instead, or type the full first name if this is another person.");
                }
            }
            $own = $this->user()->departmentsInScope();
            if ($own === null || $validator->errors()->has('department_id')) {
                return;
            }
            $level = \Illuminate\Support\Facades\DB::table('departments')->where('id', $this->integer('department_id'))->value('level');
            if ($level !== null && ! in_array($level, $own, true)) {
                $validator->errors()->add('department_id', 'Choose a department of your own level.');
            }
        }];
    }
}
