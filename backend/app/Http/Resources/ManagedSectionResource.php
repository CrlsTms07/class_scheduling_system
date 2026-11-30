<?php

namespace App\Http\Resources;

use App\Services\SectionService;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\DB;

/**
 * A section on the Admin's Sections page.
 */
class ManagedSectionResource extends JsonResource
{
    /**
     * @return array<string, mixed>
     */
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'label' => $this->label(),
            'grade_level_id' => $this->grade_level_id,
            'grade' => $this->gradeLevel->grade,
            'level' => $this->gradeLevel->level,
            'shift' => $this->shift,
            'track_id' => $this->track_id,
            'track' => $this->track?->name,
            'strand' => $this->strand,
            'adviser_id' => $this->adviser_id,
            'adviser' => $this->adviser?->printedName(),
            'co_adviser_id' => $this->co_adviser_id,
            'co_adviser' => $this->coAdviser?->printedName(),
            'home_room_id' => $this->home_room_id,
            'home_room' => $this->homeRoom?->label(),
            'created_at' => $this->created_at ? substr((string) $this->created_at, 0, 10) : null,
            'locked_reason' => app(SectionService::class)->whyLocked($this->resource),
            'delete_blocked_reason' => app(SectionService::class)->whyCannotDelete($this->resource),
            'loading_count' => DB::table('section_subjects')->where('section_id', $this->id)->count(),
        ];
    }
}
