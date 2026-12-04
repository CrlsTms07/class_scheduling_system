<?php

namespace App\Http\Requests;

use App\Models\GradeLevel;
use App\Models\Section;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class SaveSectionRequest extends FormRequest
{
    /**
     * Both the section as it is and the grade it is saved under must be in the user's scope.
     */
    public function authorize(): bool
    {
        $user = $this->user();
        $section = $this->route('section');

        if ($section && ! $user->can('manage', [Section::class, $section->grade_level_id])) {
            return false;
        }

        return $user->can('manage', [Section::class, $this->filled('grade_level_id') ? $this->integer('grade_level_id') : null]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'grade_level_id' => ['required', 'integer', 'exists:grade_levels,id'],
            'name' => ['required', 'string', 'max:60'],
            // Sessions only (Nov 25, 2026): Junior High AM or PM, Senior High AM, PM or Mid-Day.
            'shift' => ['required', Rule::in(['AM', 'PM', 'PART_TIME'])],
            'track_id' => ['nullable', 'integer', 'exists:tracks,id'],
            'strand' => ['nullable', 'string', 'max:120'],
            // Required (team decision, Nov 21, 2026): only the co-adviser and the class size are optional.
            'adviser_id' => ['required', 'integer', 'exists:teachers,id'],
            'co_adviser_id' => ['nullable', 'integer', 'exists:teachers,id'],
            // No home room on the section form (Nov 30, 2026): each class takes its room in the plotter.
            'home_room_id' => ['nullable', 'integer', 'exists:rooms,id'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'adviser_id.required' => 'Choose the adviser of this section.',
            'home_room_id.required' => 'Choose the room of this section.',
            'shift.in' => 'Choose the AM Session or PM Session (Senior High may also use the Mid-Day Session).',
        ];
    }

    public function after(): array
    {
        return [
            fn (Validator $validator) => $this->validateUniqueName($validator),
            fn (Validator $validator) => $this->validateGradeSession($validator),
            fn (Validator $validator) => $this->validateHomeRoom($validator),
            fn (Validator $validator) => $this->validateDepartmentFields($validator),
            fn (Validator $validator) => $this->validateAdviser($validator),
            fn (Validator $validator) => $this->validateCoAdviser($validator),
        ];
    }

    private function validateHomeRoom(Validator $validator): void
    {
        if (! $this->filled('home_room_id') || $validator->errors()->hasAny(['home_room_id', 'grade_level_id'])) {
            return;
        }

        $level = \App\Models\GradeLevel::whereKey($this->integer('grade_level_id'))->value('level');
        if ($level && ! \App\Models\Room::whereKey($this->integer('home_room_id'))->forLevel($level)->exists()) {
            $validator->errors()->add('home_room_id', 'Choose a room of this department or a shared one.');
        }
    }

    /** Grades 7 and 9 take the AM Session, Grades 8 and 10 the PM Session (Nov 30, 2026). */
    private function validateGradeSession(Validator $validator): void
    {
        if ($validator->errors()->hasAny(['grade_level_id', 'shift'])) {
            return;
        }
        $grade = \App\Models\GradeLevel::whereKey($this->integer('grade_level_id'))->value('grade');
        $session = config('school.grade_sessions')[$grade] ?? null;
        if ($session && $this->input('shift') !== $session) {
            $validator->errors()->add('shift', "Grade {$grade} sections are in the ".($session === 'AM' ? 'AM' : 'PM').' Session.');
        }
    }

    private function yearId(): int
    {
        return $this->route('schoolYear')?->id ?? $this->route('section')->school_year_id;
    }

    /**
     * The other sections of this school year.
     */
    private function otherSections()
    {
        return Section::where('school_year_id', $this->yearId())
            ->when($this->route('section'), fn ($query, $section) => $query->whereKeyNot($section->id));
    }

    private function validateUniqueName(Validator $validator): void
    {
        if ($validator->errors()->hasAny(['grade_level_id', 'name'])) {
            return;
        }

        $taken = $this->otherSections()
            ->where('grade_level_id', $this->input('grade_level_id'))
            ->whereRaw('LOWER(name) = LOWER(?)', [trim($this->input('name'))])
            ->exists();

        if ($taken) {
            $validator->errors()->add('name', 'This grade level already has a section with this name.');
        }
    }

    /**
     * Tracks are for Senior High. Fixed home rooms are for Junior High.
     */
    private function validateDepartmentFields(Validator $validator): void
    {
        if ($validator->errors()->has('grade_level_id')) {
            return;
        }

        $level = GradeLevel::find($this->input('grade_level_id'))->level;

        if ($level === 'JHS' && $this->filled('track_id')) {
            $validator->errors()->add('track_id', 'Only Senior High sections have a track.');
        }

        if ($level === 'JHS' && $this->input('shift') === 'PART_TIME') {
            $validator->errors()->add('shift', 'The Mid-Day Session is for Senior High only.');
        }

        if ($level === 'JHS' && $this->filled('strand')) {
            $validator->errors()->add('strand', 'Only Senior High sections have a strand.');
        }

        // A Senior High section needs its track and strand (team decision, Nov 21, 2026).
        if ($level === 'SHS' && ! $this->filled('track_id') && ! $validator->errors()->has('track_id')) {
            $validator->errors()->add('track_id', 'Choose the track of this Senior High section.');
        }

        $hasStrands = (int) substr((string) \App\Models\SchoolYear::find($this->yearId())?->name, 0, 4) <= (int) config('school.strands_until');
        if ($level === 'SHS' && $hasStrands && blank(trim((string) $this->input('strand')))) {
            $validator->errors()->add('strand', 'Type the strand of this Senior High section.');
        }
    }

    private function validateCoAdviser(Validator $validator): void
    {
        if (! $this->filled('co_adviser_id') || $validator->errors()->has('co_adviser_id')) {
            return;
        }

        if ((int) $this->input('co_adviser_id') === (int) $this->input('adviser_id')) {
            $validator->errors()->add('co_adviser_id', 'The co-adviser must be someone other than the adviser.');

            return;
        }

        $this->validateAdvisoryTeacher($validator, 'co_adviser_id', 'A co-adviser');
    }

    private function validateAdviser(Validator $validator): void
    {
        if (! $this->filled('adviser_id') || $validator->errors()->has('adviser_id')) {
            return;
        }

        $this->validateAdvisoryTeacher($validator, 'adviser_id', 'An adviser');
    }

    /**
     * An adviser or co-adviser (Dec 4, 2026): active teaching personnel of the section's own level
     * (Junior High or Senior High), with no other advisory or co-advisory this school year.
     */
    private function validateAdvisoryTeacher(Validator $validator, string $field, string $role): void
    {
        $teacher = DB::table('teachers')
            ->leftJoin('departments', 'departments.id', '=', 'teachers.department_id')
            ->where('teachers.id', $this->input($field))
            ->first(['teachers.id', 'teachers.personnel_type', 'teachers.is_active', 'departments.level']);

        if ($teacher->personnel_type !== 'teaching' || ! $teacher->is_active) {
            $validator->errors()->add($field, "{$role} must be active teaching personnel.");

            return;
        }

        $sectionLevel = $validator->errors()->has('grade_level_id') ? null : GradeLevel::whereKey($this->integer('grade_level_id'))->value('level');
        if ($teacher->level !== null && $sectionLevel !== null && $teacher->level !== $sectionLevel) {
            $validator->errors()->add($field, 'Choose a '.($sectionLevel === 'JHS' ? 'Junior High' : 'Senior High').' teacher for this section.');

            return;
        }

        $other = $this->otherSections()->with('gradeLevel')
            ->where(fn ($query) => $query->where('adviser_id', $teacher->id)->orWhere('co_adviser_id', $teacher->id))
            ->first();

        if ($other) {
            $as = (int) $other->adviser_id === (int) $teacher->id ? 'advises' : 'co-advises';
            $validator->errors()->add($field, "This teacher already {$as} {$other->label()}. A teacher has one advisory a year.");
        }
    }
}
