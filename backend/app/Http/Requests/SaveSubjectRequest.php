<?php

namespace App\Http\Requests;

use App\Models\GradeLevel;
use App\Models\SchoolYear;
use App\Models\Subject;
use App\Models\User;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class SaveSubjectRequest extends FormRequest
{
    public function authorize(): bool
    {
        // Both the subject as it is and the grade it moves to must be in the user's scope.
        $subject = $this->route('subject');
        $user = $this->user();

        if ($subject && ! $user->can('manageGrade', $subject)) {
            return false;
        }

        return $user->hasAnyRole([User::ROLE_ADMIN, 'glc', 'master_teacher']);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // Every subject is for one grade level again (Dec 3, 2026): Grade 11 or 12, 7 to 10.
            'grade_level_id' => ['required', 'integer', 'exists:grade_levels,id'],
            // Junior High or Senior High (Nov 21, 2026): a Chairperson or Master Teacher's own, the Admin's choice.
            'level' => ['required', Rule::in(['JHS', 'SHS'])],
            'track_id' => ['nullable', 'integer', 'exists:tracks,id'],
            'term_no' => ['nullable', 'integer', 'min:1'],
            // A description, not a code (Dec 3, 2026): like "Core 11" or "Effective Communication 11".
            'code' => ['nullable', 'string', 'max:100'],
            'name' => ['required', 'string', 'max:100'],
            'subject_type' => ['required', Rule::in(['core', 'elective', 'other'])],
            // Face to face, asynchronous or both (Nov 30, 2026).
            'learning_mode' => ['sometimes', Rule::in(['F2F', 'ASYNC', 'BOTH'])],
            // Not typed any more: minutes are counted from the schedule (Nov 21, 2026).
            'minutes_per_week' => ['nullable', 'integer', 'between:1,3000'],
            'is_priority' => ['required', 'boolean'],
            'is_active' => ['required', 'boolean'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return ['grade_level_id.required' => 'Choose the grade level of this subject, like Grade 11.'];
    }

    public function after(): array
    {
        return [
            fn (Validator $validator) => $this->validateScope($validator),
            fn (Validator $validator) => $this->validateTrack($validator),
            fn (Validator $validator) => $this->validateTerm($validator),
            fn (Validator $validator) => $this->validateUniqueName($validator),
        ];
    }

    private function year(): SchoolYear
    {
        return $this->route('schoolYear') ?? SchoolYear::find($this->route('subject')->school_year_id);
    }

    private function validateScope(Validator $validator): void
    {
        if ($validator->errors()->has('grade_level_id') || ! $this->filled('grade_level_id')) {
            return;
        }

        if (! in_array((int) $this->input('grade_level_id'), $this->user()->gradeLevelIdsInScope())) {
            $validator->errors()->add('grade_level_id', 'This grade level is not assigned to you.');
        }
    }

    private function validateTrack(Validator $validator): void
    {
        if ($this->filled('track_id') && $this->input('level') === 'JHS') {
            $validator->errors()->add('track_id', 'Only Senior High subjects have a track.');

            return;
        }

        if ($validator->errors()->has('grade_level_id') || ! $this->filled('track_id') || ! $this->filled('grade_level_id')) {
            return;
        }

        if (GradeLevel::find($this->input('grade_level_id'))->level === 'JHS') {
            $validator->errors()->add('track_id', 'Only Senior High subjects have a track.');
        }
    }

    /**
     * The number of terms changes per school year, so it is read from the year.
     */
    private function validateTerm(Validator $validator): void
    {
        if ($validator->errors()->has('term_no') || ! $this->filled('term_no')) {
            return;
        }

        $exists = DB::table('school_terms')
            ->where('school_year_id', $this->year()->id)
            ->where('term_no', $this->input('term_no'))
            ->exists();

        if (! $exists) {
            $validator->errors()->add('term_no', 'This school year has no such term.');
        }
    }

    /**
     * The same name is fine in another grade, track or term.
     */
    /**
     * A Chairperson or Master Teacher adds and keeps subjects of their own level only.
     */
    protected function prepareForValidation(): void
    {
        // The department follows the grade level.
        $grade = $this->filled('grade_level_id') ? GradeLevel::find($this->input('grade_level_id')) : null;
        if ($grade) {
            $this->merge(['level' => $grade->level]);

            return;
        }
        $own = $this->user()->departmentsInScope();
        if ($own !== null && count($own) === 1) {
            $this->merge(['level' => $own[0]]);
        } elseif (! $this->filled('level') && $this->route('subject')) {
            $this->merge(['level' => $this->route('subject')->level]);
        }
    }

    private function validateUniqueName(Validator $validator): void
    {
        if ($validator->errors()->hasAny(['grade_level_id', 'name', 'track_id', 'term_no'])) {
            return;
        }

        // Entered once per grade level of the school year, whatever its track or term (Dec 3, 2026); an
        // older subject with no grade yet counts for every grade of its department.
        $taken = Subject::where('school_year_id', $this->year()->id)
            ->where(fn ($query) => $query->where('grade_level_id', $this->input('grade_level_id'))->orWhereNull('grade_level_id'))
            ->where(fn ($query) => $query->where('level', $this->input('level'))->orWhereNull('level'))
            ->whereRaw('LOWER(TRIM(name)) = LOWER(?)', [trim($this->input('name'))])
            ->when($this->route('subject'), fn ($query, $subject) => $query->whereKeyNot($subject->id))
            ->exists();

        if ($taken) {
            $grade = GradeLevel::find($this->input('grade_level_id'))?->grade;
            $validator->errors()->add('name', trim($this->input('name'))." is already a Grade {$grade} subject this school year.");
        }
    }
}
