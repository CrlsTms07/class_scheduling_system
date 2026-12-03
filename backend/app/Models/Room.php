<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Room extends Model
{
    public $timestamps = false;

    protected $guarded = [];

    public function building(): BelongsTo
    {
        return $this->belongsTo(Building::class);
    }

    /** Rooms in the user's department's buildings and in shared ones: the rooms they may use. */
    public function scopeVisibleTo(Builder $query, User $user): void
    {
        $query->whereHas('building', fn (Builder $building) => $building->visibleTo($user));
    }

    /** Rooms a section of this level (JHS or SHS) may use: its department's and the shared ones. */
    public function scopeForLevel(Builder $query, string $level): void
    {
        $query->whereHas('building', fn (Builder $building) => \App\Support\DepartmentScope::applyLevel($building, $level));
    }

    /**
     * Who is in charge of the room (Dec 3, 2026): the teachers chosen for it, or else the advisers of the
     * sections in it this school year (Grade 11 first), or else the name typed before.
     */
    public function inChargeNames(?int $schoolYearId = null): ?string
    {
        $chosen = Teacher::whereIn('id', array_filter([$this->in_charge_id, $this->in_charge_2_id]))->get()->map->printedName();
        if ($chosen->isNotEmpty()) {
            return $chosen->implode(' and ');
        }
        $schoolYearId ??= SchoolTerm::where('is_active', true)->value('school_year_id');
        $advisers = Section::with(['adviser', 'gradeLevel'])
            ->where('home_room_id', $this->id)
            ->when($schoolYearId, fn (Builder $query) => $query->where('school_year_id', $schoolYearId))
            ->get()
            ->sortBy(fn (Section $section) => $section->gradeLevel->grade)
            ->map(fn (Section $section) => $section->adviser?->printedName())
            ->filter()
            ->unique();

        return $advisers->isNotEmpty() ? $advisers->implode(' and ') : $this->in_charge;
    }

    public function label(): string
    {
        return "{$this->building->name} – {$this->room_number}";
    }
}
