<?php

namespace App\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class SubmitScheduleRequest extends FormRequest
{
    public function authorize(): bool
    {
        return $this->user()->can('plot', $this->route('section'));
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            // No acknowledging any more (Nov 25, 2026): every flag is fixed before submitting.
            'note' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
