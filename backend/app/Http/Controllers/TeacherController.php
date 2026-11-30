<?php

namespace App\Http\Controllers;

use App\Http\Requests\SaveTeacherRequest;
use App\Http\Requests\StorePersonnelOptionRequest;
use App\Models\SchoolTerm;
use App\Models\Teacher;
use App\Services\TeacherService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;

class TeacherController extends Controller
{
    public function index(SchoolTerm $term, TeacherService $service): JsonResponse
    {
        Gate::authorize('view-school-records');

        return response()->json(['data' => $service->listFor($term)]);
    }

    public function options(TeacherService $service): JsonResponse
    {
        Gate::authorize('view-school-records');

        return response()->json(['data' => $service->options(request()->user())]);
    }

    public function storeOption(StorePersonnelOptionRequest $request, string $type, TeacherService $service): JsonResponse
    {
        $this->onlyAdminKeepsDepartments($request, $type);

        return response()->json(['data' => $service->addOption($type, $request->input('name'), $request->user(), $request->input('level'))], 201);
    }

    public function renameOption(StorePersonnelOptionRequest $request, string $type, int $id, TeacherService $service): JsonResponse
    {
        $this->onlyAdminKeepsDepartments($request, $type);
        $service->ensureOwnDepartment($type, $id, $request->user());

        return response()->json(['data' => $service->renameOption($type, $id, $request->input('name'), $request->user())]);
    }

    public function destroyOption(Request $request, string $type, int $id, TeacherService $service): JsonResponse
    {
        $this->onlyAdminKeepsDepartments($request, $type);
        $service->ensureOwnDepartment($type, $id, $request->user());
        Gate::authorize('manage-school-records');

        $service->deleteOption($type, $id, $request->user());

        return response()->json(['message' => 'It was deleted.']);
    }

    public function store(SaveTeacherRequest $request, SchoolTerm $term, TeacherService $service): JsonResponse
    {
        $teacher = $service->create($term, $request->validated(), $request->user());

        return response()->json(['data' => ['id' => $teacher->id]], 201);
    }

    public function update(SaveTeacherRequest $request, SchoolTerm $term, Teacher $teacher, TeacherService $service): JsonResponse
    {
        $this->ensureOwnDepartment($request, $term, $teacher, $service);

        $service->update($teacher, $term, $request->validated(), $request->user());

        return response()->json(['data' => ['id' => $teacher->id]]);
    }

    public function destroy(Request $request, Teacher $teacher, TeacherService $service): JsonResponse
    {
        Gate::authorize('manage-school-records');

        $term = SchoolTerm::where('is_active', true)->first();
        if ($term) {
            $this->ensureOwnDepartment($request, $term, $teacher, $service);
        }

        $service->delete($teacher, $request->user());

        return response()->json(['message' => 'The record was deleted.']);
    }

    /**
     * A Chairperson changes Junior High teachers, the Master Teacher Senior High ones, the Admin all
     * (team decision, Nov 22, 2026).
     */
    private function ensureOwnDepartment(Request $request, SchoolTerm $term, Teacher $teacher, TeacherService $service): void
    {
        abort_if(
            $service->viewOnlyFor($term, $request->user())->contains($teacher->id),
            403,
            'This teacher belongs to the other level (Junior High or Senior High). Only their own Chairperson or Master Teacher, or the Admin, can change this record.',
        );
    }

    /**
     * The list of departments is fixed for everyone else: only the Admin adds, renames or deletes one,
     * in Users & Roles (Nov 25, 2026). Designations and tasks stay as they were.
     */
    private function onlyAdminKeepsDepartments(Request $request, string $type): void
    {
        if ($type === 'departments' && ! $request->user()->hasRole('super_admin')) {
            abort(403, 'Only the Admin changes the list of departments, in Users & Roles.');
        }
    }
}
