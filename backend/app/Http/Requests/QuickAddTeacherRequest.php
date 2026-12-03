<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Validator;

/**
 * "+ Add new teacher" while loading: a name only, to be completed later on the Teachers page.
 */
class QuickAddTeacherRequest extends FormRequest
{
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
            'first_name' => ['required', 'string', 'max:60'],
            'last_name' => ['required', 'string', 'max:60'],
        ];
    }

    public function after(): array
    {
        return [function (Validator $validator) {
            if ($validator->errors()->isNotEmpty()) {
                return;
            }

            // The same check as the Teachers page (Dec 3, 2026): "J. Baculod" is Jeiel Baculod already listed.
            $repeat = \App\Models\Teacher::likelySame($this->input('first_name'), null, $this->input('last_name'));
            if ($repeat) {
                $validator->errors()->add('first_name', "{$repeat->printedName()} is already on the Teachers list. Choose that name in the list instead.");
            }
        }];
    }
}
