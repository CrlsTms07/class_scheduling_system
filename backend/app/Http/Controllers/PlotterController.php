<?php

namespace App\Http\Controllers;

use App\Http\Requests\AssignSlotRequest;
use App\Http\Requests\ClearSlotRequest;
use App\Http\Requests\FreePeriodsRequest;
use App\Http\Requests\MoveEntryRequest;
use App\Http\Requests\SubmitScheduleRequest;
use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\TimeSlot;
use App\Services\ConflictService;
use App\Services\PlotterService;
use App\Services\ScheduleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class PlotterController extends Controller
{
    public function show(Request $request, SchoolTerm $term, Section $section, PlotterService $plotter): JsonResponse
    {
        Gate::authorize('view', $section);
        $this->ensureSameSchoolYear($term, $section);

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    /**
     * The free days of each period for a teacher and room, so only places that fit are offered.
     */
    public function freePeriods(FreePeriodsRequest $request, SchoolTerm $term, Section $section, ConflictService $conflicts): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);

        return response()->json(['data' => $conflicts->freePeriods(
            $term->id,
            $section,
            $request->filled('teacher_id') ? $request->integer('teacher_id') : null,
            $request->filled('room_id') ? $request->integer('room_id') : null,
        )]);
    }

    /**
     * The clashes of a time with other sections, said while Add Schedule is filled in (Dec 4, 2026): the
     * same teacher or the same room at an overlapping time on a chosen day. Nothing is saved.
     */
    public function checkTime(FreePeriodsRequest $request, SchoolTerm $term, Section $section, ConflictService $conflicts): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);
        $data = $request->validate([
            'days' => ['required', 'array', 'min:1'],
            'days.*' => ['integer', 'between:1,5'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
        ]);

        return response()->json(['data' => $conflicts->findConflicts(
            $term->id,
            $section,
            $request->filled('teacher_id') ? $request->integer('teacher_id') : null,
            $request->filled('room_id') ? $request->integer('room_id') : null,
            array_map('intval', $data['days']),
            $data['start_time'],
            $data['end_time'],
        )]);
    }

    public function assign(AssignSlotRequest $request, SchoolTerm $term, Section $section, TimeSlot $timeSlot, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);

        $schedule->assign($term->id, $section, $timeSlot, $request->loading(), $timeSlot->is_async ? null : $request->integer('room_id'), $request->input('days'), $request->user(), $request->input('homeroom_hour'));

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function move(MoveEntryRequest $request, SchoolTerm $term, Section $section, TimeSlot $timeSlot, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);

        $schedule->move($term->id, $section, $request->fromSlot(), $timeSlot, $request->input('from_days'), $request->input('days'), $request->user());

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function clear(ClearSlotRequest $request, SchoolTerm $term, Section $section, TimeSlot $timeSlot, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);

        $schedule->clear($term->id, $section, $timeSlot, $request->input('days'));

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function clearAll(Request $request, SchoolTerm $term, Section $section, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);
        abort_unless($request->user()->can('plot', $section), 403);

        $schedule->clearAll($term->id, $section, $request->user());

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function submit(SubmitScheduleRequest $request, SchoolTerm $term, Section $section, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        $this->ensureSameSchoolYear($term, $section);

        $schedule->submit($term->id, $section, $request->input('note'), $request->user());

        return response()->json(['data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function revise(Request $request, SchoolTerm $term, Section $section, ScheduleService $schedule, PlotterService $plotter): JsonResponse
    {
        Gate::authorize('plot', $section);
        $this->ensureSameSchoolYear($term, $section);

        $removed = $schedule->revise($term->id, $section, $request->user());

        return response()->json([
            'data' => $plotter->forSection($section, $term->id, $request->user()),
            'removed' => $removed,
        ]);
    }

    private function ensureSameSchoolYear(SchoolTerm $term, Section $section): void
    {
        abort_unless($term->school_year_id === $section->school_year_id, 404);
    }
}
