<?php

namespace App\Http\Controllers;

use App\Http\Requests\SaveHomeroomTimeRequest;
use App\Models\DayPattern;
use App\Models\SchoolTerm;
use App\Models\SchoolYear;
use App\Models\Section;
use App\Services\HomeroomTimeService;
use App\Services\PlotterService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;

/**
 * The fixed HGP day and time of each grade (team decision, Nov 30, 2026), set in step 2 of the
 * Schedule Plotter: listed, added, changed and removed.
 */
class HomeroomTimeController extends Controller
{
    public function index(Request $request, SchoolYear $schoolYear, HomeroomTimeService $service): JsonResponse
    {
        Gate::authorize('view-school-records');

        return response()->json(['data' => $service->forYear($schoolYear->id, $request->user())]);
    }

    public function store(SaveHomeroomTimeRequest $request, SchoolYear $schoolYear, HomeroomTimeService $service): JsonResponse
    {
        $service->save($schoolYear->id, $request->validated(), $request->user());

        return response()->json(['data' => $service->forYear($schoolYear->id, $request->user())], 201);
    }

    public function update(SaveHomeroomTimeRequest $request, int $homeroomTime, HomeroomTimeService $service): JsonResponse
    {
        $row = DB::table('homeroom_times')->where('id', $homeroomTime)->first();
        abort_unless($row, 404);
        $service->save((int) $row->school_year_id, $request->validated(), $request->user(), $homeroomTime);

        return response()->json(['data' => $service->forYear((int) $row->school_year_id, $request->user())]);
    }

    /** Puts the section's HGP at its grade's fixed time (Schedule Plotter, step 2; Dec 1, 2026). */
    public function place(Request $request, SchoolTerm $term, Section $section, HomeroomTimeService $service, PlotterService $plotter): JsonResponse
    {
        abort_unless($term->school_year_id === $section->school_year_id, 404);
        Gate::authorize('plot', $section);
        $placed = $service->place($term, $section, $request->user());

        return response()->json(['placed' => $placed, 'data' => $plotter->forSection($section, $term->id, $request->user())]);
    }

    public function destroy(Request $request, int $homeroomTime, HomeroomTimeService $service): JsonResponse
    {
        $row = DB::table('homeroom_times')->join('grade_levels', 'grade_levels.id', '=', 'homeroom_times.grade_level_id')->where('homeroom_times.id', $homeroomTime)->first(['homeroom_times.*', 'grade_levels.level']);
        abort_unless($row, 404);
        Gate::authorize('manage', [DayPattern::class, $row->level]);
        abort_unless(in_array((int) $row->grade_level_id, $request->user()->gradeLevelIdsInScope()), 403);
        $service->delete($homeroomTime, $request->user());

        return response()->json(['message' => 'The HGP time was removed.']);
    }
}
