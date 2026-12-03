<?php

namespace App\Http\Controllers;

use App\Models\Room;
use App\Models\Section;
use App\Services\ScheduleService;
use App\Services\AuditLogger;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

/**
 * "+ Add Section" on a room card: the room becomes the section's home room (JHS) or usual room
 * (SHS), the room its classes use by default. Leaving it empty takes the section out of the room.
 */
class SectionRoomController extends Controller
{
    public function update(Request $request, Section $section, AuditLogger $audit, ScheduleService $schedule): JsonResponse
    {
        Gate::authorize('manage', [Section::class, $section->grade_level_id]);

        $data = $request->validate([
            'room_id' => ['nullable', 'integer', Rule::exists('rooms', 'id')->where('is_active', true)],
        ], ['room_id.exists' => 'Choose a room that is in use.']);

        if (! empty($data['room_id']) && ! Room::whereKey($data['room_id'])->forLevel($section->gradeLevel->level)->exists()) {
            throw \Illuminate\Validation\ValidationException::withMessages(['room_id' => 'Choose a room of this department or a shared one.']);
        }

        if (! empty($data['room_id'])) {
            $this->stopUnlessItFits($section, Room::with('building')->find($data['room_id']));
        }

        $before = $section->home_room_id;
        $section->update(['home_room_id' => $data['room_id'] ?? null]);
        $audit->log($request->user(), 'update', 'sections', $section->id, ['home_room_id' => $before], ['home_room_id' => $section->home_room_id]);

        $room = $section->home_room_id ? Room::with('building')->find($section->home_room_id) : null;
        $filled = $room ? $schedule->fillMissingRooms($section, $room->id) : ['filled' => 0, 'busy' => 0];

        return response()->json([
            'message' => $room
                ? "{$section->label()} now uses {$room->label()}."
                    .($filled['filled'] > 0 ? " {$filled['filled']} ".($filled['filled'] === 1 ? 'class' : 'classes').' without a room now use it.' : '')
                    .($filled['busy'] > 0 ? " {$filled['busy']} could not, since the room is used by another section then." : '')
                : "{$section->label()} has no room now.",
            'filled' => $filled,
        ]);
    }

    /**
     * One room per section, and at most 2 sections a room (Dec 3, 2026): one AM and one PM section in
     * Junior High, one Grade 11 and one Grade 12 section in Senior High. Each refusal says what to do.
     */
    private function stopUnlessItFits(Section $section, Room $room): void
    {
        $section->loadMissing('homeRoom.building', 'gradeLevel');
        if ($room->is_lab) {
            throw \Illuminate\Validation\ValidationException::withMessages(['room_id' => "{$room->label()} is a laboratory: sections go there for some classes only. Choose it for those classes in step 2 (Add Schedule, Room)."]);
        }
        if ($section->home_room_id && $section->home_room_id !== $room->id) {
            throw \Illuminate\Validation\ValidationException::withMessages(['room_id' => "{$section->label()} is already in {$section->homeRoom?->label()}. Take it out of that room first."]);
        }

        $others = Section::with('gradeLevel')
            ->where('school_year_id', $section->school_year_id)
            ->where('home_room_id', $room->id)
            ->whereKeyNot($section->id)
            ->get();
        $limit = (int) config('school.room_sections', 2);
        if ($others->count() >= $limit) {
            throw \Illuminate\Validation\ValidationException::withMessages(['room_id' => "{$room->label()} already has {$others->count()} sections ({$others->map->label()->implode(' and ')}), the most a room holds."]);
        }

        $isShs = $section->gradeLevel->level === 'SHS';
        $same = $others->first(fn (Section $other) => $isShs ? $other->grade_level_id === $section->grade_level_id : $other->shift === $section->shift);
        if ($same) {
            $what = $isShs ? "a Grade {$section->gradeLevel->grade} section" : (in_array($section->shift, ['AM', 'WHOLE_DAY'], true) ? 'an ' : 'a ').(['AM' => 'AM Session', 'PM' => 'PM Session', 'PART_TIME' => 'Mid-Day Session', 'WHOLE_DAY' => 'AM & PM Sessions'][$section->shift] ?? $section->shift).' section';
            $rule = $isShs ? 'A room holds one Grade 11 and one Grade 12 section.' : 'A room holds one AM Session and one PM Session section.';
            throw \Illuminate\Validation\ValidationException::withMessages(['room_id' => "{$room->label()} already has {$what} ({$same->label()}). {$rule}"]);
        }
    }
}
