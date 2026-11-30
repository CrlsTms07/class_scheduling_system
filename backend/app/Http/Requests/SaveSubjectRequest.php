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
            // Not typed any more: the grade comes from the section in Teacher Loading (Nov 21, 2026).
            'grade_level_id' => ['nullable', 'integer', 'exists:grade_levels,id'],
            // Junior High or Senior High (Nov 21, 2026): a Chairperson or Master Teacher's own, the Admin's choice.
            'level' => ['required', Rule::in(['JHS', 'SHS'])],
            'track_id' => ['nullable', 'integer', 'exists:tracks,id'],
            'term_no' => ['nullable', 'integer', 'min:1'],
            'code' => ['required', 'string', 'max:20'],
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
        // Every subject has a code (Nov 25, 2026), like MATH7 or GEN-MATH.
        return ['code.required' => 'Type the code of this subject, like MATH7 or GEN-MATH.'];
    }

    public function after(): array
    {
        return [
            fn (Validator $validator) => $this->validateScope($validator),
            fn (Validator $validator) => $this->validateTrack($validator),
            fn (Validator $validator) => $this->validateTerm($validator),
            fn (Validator $validator) => $this->validateUniqueName($validator),
            fn (Validator $validator) => $this->validateNotHomeroom($validator),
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
        $own = $this->user()->departmentsInScope();
        if ($own !== null && count($own) === 1) {
            $this->merge(['level' => $own[0]]);
        } elseif (! $this->filled('level') && $this->route('subject')) {
            $this->merge(['level' => $this->route('subject')->level]);
        }
    }

    /** HGP is set in the Schedule Plotter (Dec 1, 2026): it cannot be added or named here. */
    private function validateNotHomeroom(Validator $validator): void
    {
        $name = trim((string) $this->input('name'));
        $isHomeroom = preg_match('/home\s*room|^hgp$/i', $name) === 1;
        $isSameName = strcasecmp($this->route('subject')?->name ?? '', $name) === 0;
        if ($isHomeroom && ! $isSameName) {
            $validator->errors()->add('name', 'This subject is made in the Schedule Plotter.');
        }
    }

    private function validateUniqueName(Validator $validator): void
    {
        if ($validator->errors()->hasAny(['grade_level_id', 'name', 'track_id', 'term_no'])) {
            return;
        }

        $taken = Subject::where('school_year_id', $this->year()->id)
            ->whereRaw('COALESCE(grade_level_id, 0) = ?', [(int) $this->input('grade_level_id')])
            ->where(fn ($query) => $query->where('level', $this->input('level'))->orWhereNull('level'))
            ->whereRaw('COALESCE(track_id, 0) = ?', [(int) $this->input('track_id')])
            ->whereRaw('COALESCE(term_no, 0) = ?', [(int) $this->input('term_no')])
            ->whereRaw('LOWER(name) = LOWER(?)', [trim($this->input('name'))])
            ->when($this->route('subject'), fn ($query, $subject) => $query->whereKeyNot($subject->id))
            ->exists();

        if ($taken) {
            $validator->errors()->add('name', 'This subject is already in the list for the same track and time of the year.');
        }
    }
}
