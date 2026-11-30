<?php

namespace App\Services;

use App\Exports\ReportSheet;
use App\Models\DayPattern;
use App\Models\ScheduleEntry;
use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\Teacher;
use App\Models\User;
use App\Support\ScheduleFormat;
use App\Support\SchoolProfile;
use Illuminate\Support\Facades\DB;

/**
 * Teacher Load Report, Grade Level Timetable and Adviser Summary: the whole picture at one glance.
 */
class SummaryReportService
{
    /** More sections than this on one row would not fit on the page. */
    private const SECTIONS_PER_TABLE = 6;

    public function __construct(
        private ReportService $reports,
        private ReportSettingsService $settings,
    ) {}

    /**
     * Everyone teaching in the user's grade levels, with their whole load in the term.
     *
     * @return array<string, mixed>
     */
    public function teacherLoad(SchoolTerm $term, User $user): array
    {
        $term->loadMissing('schoolYear');

        $inScope = DB::table('section_subjects')
            ->join('sections', 'sections.id', '=', 'section_subjects.section_id')
            ->where('section_subjects.term_id', $term->id)
            ->whereIn('sections.grade_level_id', $user->gradeLevelIdsInScope())
            ->whereNotNull('section_subjects.teacher_id')
            ->pluck('section_subjects.teacher_id')
            ->unique();

        // Load Distribution: each teacher's subjects, and the hours they have on the schedule.
        $loadings = SectionSubject::with(['subject', 'section.gradeLevel'])
            ->where('term_id', $term->id)
            ->whereIn('teacher_id', $inScope)
            ->get()
            ->groupBy('teacher_id');

        $entriesByTeacher = ScheduleEntry::where('term_id', $term->id)
            ->whereIn('teacher_id', $inScope)
            ->where('status', '<>', 'rejected')
            ->get()
            ->groupBy('teacher_id');
        $minutes = $entriesByTeacher->map(fn ($entries) => $entries->sum(fn (ScheduleEntry $entry) => ScheduleFormat::minutesBetween($entry->start_time, $entry->end_time)));
        // Face-to-face minutes: a Senior High asynchronous session is not taught in a room (Nov 22, 2026).
        $f2fMinutes = $entriesByTeacher->map(fn ($entries) => $entries->reject(fn (ScheduleEntry $entry) => $entry->is_async)->sum(fn (ScheduleEntry $entry) => ScheduleFormat::minutesBetween($entry->start_time, $entry->end_time)));

        // An advisory counts as 1 load (team decision, Nov 22, 2026).
        $advisories = app(TeacherLoadingService::class)->advisoriesIn($term);

        // Each loading's minutes on the schedule, for the hours a week shown beside it.
        $sectionMinutes = DB::table('subject_minutes_check')->where('term_id', $term->id)->pluck('scheduled_minutes', 'section_subject_id');

        $departments = DB::table('departments')->pluck('name', 'id');

        $teachers = Teacher::whereIn('id', $inScope)
            ->orderBy('last_name')
            ->orderBy('first_name')
            ->get()
            ->map(function (Teacher $teacher) use ($loadings, $minutes, $f2fMinutes, $advisories, $departments, $user, $sectionMinutes) {
                $load = $loadings->get($teacher->id, collect());
                $scheduled = (int) $minutes->get($teacher->id, 0);
                // Hours come from the schedule (subjects have no typed minutes since Nov 21, 2026).
                $loadedMinutes = $scheduled;

                return [
                    'id' => $teacher->id,
                    'name' => $teacher->printedName(),
                    'department' => $departments[$teacher->department_id] ?? null,
                    // Loads = subjects + 1 for an advisory; past the limit (5) is an Overload.
                    'assigned' => $load->count() + (isset($advisories[$teacher->id]) ? 1 : 0),
                    'subjects' => $load->count(),
                    'advises' => $advisories[$teacher->id] ?? null,
                    'limit' => $teacher->max_subjects,
                    'is_overloaded' => $load->count() + (isset($advisories[$teacher->id]) ? 1 : 0) > $teacher->max_subjects,
                    'f2f_hours_per_week' => round(((int) $f2fMinutes->get($teacher->id, 0)) / 60, 1),
                    'minutes' => $scheduled,
                    'duration' => $scheduled > 0 ? ScheduleFormat::duration($scheduled) : '–',
                    'classes' => $load
                        ->map(fn (SectionSubject $row) => $row->section->isVisibleTo($user)
                            ? "{$row->section->label()}: {$row->subject->name}"
                            : $row->section->labelFor($user))
                        ->unique()
                        ->sort()
                        ->values()
                        ->all(),
                    'hours_per_week' => round($loadedMinutes / 60, 1),
                    // Hours in another department still count, but show only its name.
                    'loads' => $load
                        ->sortBy(fn (SectionSubject $row) => [$row->section->gradeLevel->grade, $row->section->name, $row->subject->name])
                        ->groupBy(fn (SectionSubject $row) => $row->section->isVisibleTo($user) ? "own:{$row->id}" : 'other:'.$row->section->labelFor($user))
                        ->map(fn ($rows) => [
                            'section_id' => $rows->first()->section->isVisibleTo($user) ? $rows->first()->section_id : null,
                            'section' => $rows->first()->section->labelFor($user),
                            'subject' => $rows->first()->section->isVisibleTo($user) ? $rows->first()->subject->name : 'Other department',
                            'hours_per_week' => round($rows->sum(fn (SectionSubject $row) => (int) ($sectionMinutes[$row->id] ?? 0)) / 60, 1),
                        ])
                        ->values()
                        ->all(),
                ];
            })
            ->values();

        return [
            'term_label' => "{$term->name}, School Year {$term->schoolYear->name}",
            'summary' => [
                'teachers' => $teachers->count(),
                'overloaded' => $teachers->where('is_overloaded', true)->count(),
            ],
            'teachers' => $teachers->all(),
        ];
    }

    /**
     * Adviser Summary: every section of each grade in the user's scope, its room, adviser and co-adviser.
     *
     * @return array<string, mixed>
     */
    public function adviserSummary(SchoolTerm $term, User $user): array
    {
        $term->loadMissing('schoolYear');

        $grades = Section::with(['gradeLevel', 'homeRoom', 'adviser', 'coAdviser'])
            ->where('school_year_id', $term->school_year_id)
            ->whereIn('grade_level_id', $user->gradeLevelIdsInScope())
            ->get()
            ->sortBy(fn (Section $section) => [$section->gradeLevel->grade, mb_strtolower($section->name)])
            ->groupBy(fn (Section $section) => $section->gradeLevel->grade)
            ->map(fn ($sections, $grade) => [
                'grade' => (int) $grade,
                'title' => "GRADE {$grade}",
                'sections' => $sections->values()->map(fn (Section $section, int $index) => [
                    'number' => $index + 1,
                    'id' => $section->id,
                    'name' => $section->name,
                    'room' => $section->homeRoom?->room_number,
                    'adviser' => $section->adviser?->printedName(),
                    'co_adviser' => $section->coAdviser?->printedName(),
                ])->all(),
            ])
            ->values();

        return [
            'term_label' => "School Year {$term->schoolYear->name}",
            'summary' => [
                'sections' => $grades->sum(fn ($grade) => count($grade['sections'])),
                'without_adviser' => $grades->sum(fn ($grade) => collect($grade['sections'])->whereNull('adviser')->count()),
            ],
            'grades' => $grades->all(),
        ];
    }

    /**
     * What every section of a grade has, period by period, with one table per bell schedule.
     *
     * @return array<string, mixed>
     */
    public function gradeTimetable(SchoolTerm $term, int $grade): array
    {
        $term->loadMissing('schoolYear');

        $sections = Section::with('gradeLevel')
            ->where('school_year_id', $term->school_year_id)
            ->whereHas('gradeLevel', fn ($level) => $level->where('grade', $grade))
            ->orderBy('name')
            ->get();

        $entries = ScheduleEntry::with(['sectionSubject.subject', 'activity', 'teacher', 'room.building'])
            ->where('term_id', $term->id)
            ->whereIn('section_id', $sections->pluck('id'))
            ->where('status', '<>', 'rejected')
            ->get();

        return [
            'grade' => $grade,
            'title' => "GRADE {$grade} – TIMETABLE",
            'term_label' => "{$term->name}, School Year {$term->schoolYear->name}",
            'isDraft' => $entries->isEmpty() || $entries->contains(fn (ScheduleEntry $entry) => $entry->status !== 'approved'),
            'tables' => $this->tables($sections, $entries),
        ];
    }

    private function tables($sections, $entries): array
    {
        $patterns = [];

        foreach ($sections as $section) {
            foreach (DayPattern::forSection($section)->with('timeSlots')->orderBy('id')->get() as $pattern) {
                $patterns[$pattern->id] ??= ['pattern' => $pattern, 'sections' => []];
                $patterns[$pattern->id]['sections'][] = $section;
            }
        }

        $tables = [];

        foreach ($patterns as ['pattern' => $pattern, 'sections' => $withPattern]) {
            foreach (array_chunk($withPattern, self::SECTIONS_PER_TABLE) as $part) {
                $tables[] = [
                    'name' => $pattern->name,
                    'sections' => array_map(fn (Section $section) => ['id' => $section->id, 'label' => $section->name], $part),
                    'rows' => $pattern->timeSlots
                        ->map(fn ($slot) => $this->row($slot, $pattern, $part, $entries))
                        ->values()
                        ->all(),
                ];
            }
        }

        return $tables;
    }

    private function row($slot, DayPattern $pattern, array $sections, $entries): array
    {
        $cells = [];

        foreach ($sections as $section) {
            $cells[$section->id] = $slot->is_break ? [] : $this->cell($section, $slot, $pattern, $entries);
        }

        return [
            'key' => $slot->id,
            'time' => ScheduleFormat::time($slot->start_time).' – '.ScheduleFormat::time($slot->end_time),
            'minutes' => ScheduleFormat::minutesBetween($slot->start_time, $slot->end_time),
            'break' => $slot->is_break ? mb_strtoupper((string) $slot->label) : null,
            'cells' => $cells,
        ];
    }

    /**
     * One group per subject. A subject that is not on every day of the table says which days.
     *
     * @return array<int, array{subject: string, teacher: string|null, room: string|null, days: string|null}>
     */
    private function cell(Section $section, $slot, DayPattern $pattern, $entries): array
    {
        return $entries
            ->filter(fn (ScheduleEntry $entry) => $entry->section_id === $section->id
                && in_array($entry->day_of_week, $pattern->day_numbers)
                // Inside the period (Homeroom may take only its first or last minutes).
                && $entry->start_time >= $slot->start_time
                && $entry->start_time < $slot->end_time
                && $entry->end_time <= $slot->end_time)
            ->groupBy(fn (ScheduleEntry $entry) => $entry->section_subject_id ?? 'open')
            ->map(function ($group) use ($pattern) {
                $first = $group->first();
                $isEveryDay = $group->count() === count($pattern->day_numbers);

                return [
                    'subject' => $first->subjectName() ?? 'Open slot',
                    'teacher' => $first->teacher?->printedName(),
                    'room' => $first->room?->label(),
                    'days' => $isEveryDay ? null : $group
                        ->sortBy('day_of_week')
                        ->map(fn (ScheduleEntry $entry) => substr(ScheduleFormat::dayName($entry->day_of_week), 0, 3))
                        ->implode(', '),
                ];
            })
            ->values()
            ->all();
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function teacherLoadPdf(array $data): string
    {
        return $this->reports->renderPdf('reports.teacher-load', [...$data, ...$this->letterhead('TEACHER LOAD REPORT')]);
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function adviserSummaryPdf(array $data): string
    {
        return $this->reports->renderPdf('reports.adviser-summary', [...$data, ...$this->letterhead('ADVISER SUMMARY')], 'landscape');
    }

    /**
     * Two grades side by side, as on the school's list: Grade 7 beside Grade 8, and so on.
     *
     * @param  array<string, mixed>  $data
     */
    public function adviserSummarySheet(array $data): ReportSheet
    {
        $rows = [
            [\App\Support\SchoolProfile::current()->school_name],
            ['ADVISER SUMMARY'],
            [$data['term_label']],
        ];
        $merged = ['A1:K1', 'A2:K2', 'A3:K3'];
        $centered = ['A1:K3'];
        $bordered = [];
        $headers = [];

        foreach (array_chunk($data['grades'], 2) as $pair) {
            $rows[] = [];
            $top = count($rows) + 1;
            $titleRow = [];
            $headerRow = [];
            foreach ($pair as $side => $grade) {
                [$start, $end] = $side === 0 ? ['A', 'E'] : ['G', 'K'];
                $merged[] = "{$start}{$top}:{$end}{$top}";
                $centered[] = "{$start}{$top}:{$end}{$top}";
                $headers[] = "{$start}{$top}:{$end}".($top + 1);
                $titleRow = [...$titleRow, $grade['title'], '', '', '', '', ''];
                $headerRow = [...$headerRow, '#', 'Section', 'Room Assignment', 'Adviser', 'Co-Adviser', ''];
            }
            $rows[] = $titleRow;
            $rows[] = $headerRow;

            $height = max(array_map(fn ($grade) => count($grade['sections']), $pair));
            for ($i = 0; $i < $height; $i++) {
                $line = [];
                foreach ($pair as $grade) {
                    $section = $grade['sections'][$i] ?? null;
                    $cells = $section
                        ? [$section['number'], $section['name'], $section['room'] ?? '', $section['adviser'] ?? '', $section['co_adviser'] ?? '']
                        : ['', '', '', '', ''];
                    $line = [...$line, ...$cells, ''];
                }
                $rows[] = $line;
            }

            foreach ($pair as $side => $grade) {
                [$start, $end] = $side === 0 ? ['A', 'E'] : ['G', 'K'];
                $bordered[] = "{$start}{$top}:{$end}".($top + 1 + count($grade['sections']));
            }
        }

        return new ReportSheet(
            title: 'Adviser Summary',
            rows: $rows,
            merged: $merged,
            centered: $centered,
            bordered: $bordered,
            headers: $headers,
            columnWidths: [5, 18, 14, 26, 26, 3, 5, 18, 14, 26, 26],
        );
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function gradeTimetablePdf(array $data): string
    {
        return $this->reports->renderPdf('reports.grade-timetable', [...$data, ...$this->letterhead($data['title'])], 'landscape');
    }

    /**
     * @return array<string, mixed>
     */
    private function letterhead(string $title): array
    {
        return [
            'school' => SchoolProfile::current(),
            'logos' => $this->settings->logoDataUris(),
            'title' => $title,
        ];
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function teacherLoadSheet(array $data): ReportSheet
    {
        $rows = [
            [SchoolProfile::current()->school_name],
            ['TEACHER LOAD REPORT'],
            [$data['term_label']],
            [],
            ['Teacher', 'Department', 'Loads (subjects + 1 for an advisory)', 'Limit', 'Minutes per week', 'Classes', 'Overload'],
        ];

        foreach ($data['teachers'] as $teacher) {
            $rows[] = [
                $teacher['name'], $teacher['department'], $teacher['assigned'], $teacher['limit'],
                $teacher['minutes'], implode("\n", $teacher['classes']), $teacher['is_overloaded'] ? 'Yes' : 'No',
            ];
        }

        $last = count($rows);

        return new ReportSheet(
            title: 'Teacher Load',
            rows: $rows,
            merged: ['A1:G1', 'A2:G2', 'A3:G3'],
            centered: ['A1:G3'],
            bordered: ["A5:G{$last}"],
            headers: ['A5:G5'],
            columnWidths: [28, 20, 10, 8, 12, 50, 12],
        );
    }

    /**
     * @param  array<string, mixed>  $data
     */
    public function gradeTimetableSheet(array $data): ReportSheet
    {
        $rows = [
            [SchoolProfile::current()->school_name],
            [$data['title']],
            [$data['term_label']],
        ];

        $headers = [];
        $bordered = [];
        $width = 2 + self::SECTIONS_PER_TABLE;
        $lastColumn = chr(ord('A') + $width - 1);

        foreach ($data['tables'] as $table) {
            $rows[] = [];
            $rows[] = [$table['name']];

            $start = count($rows) + 1;
            $rows[] = ['Time', 'Mins', ...array_column($table['sections'], 'label')];
            $headers[] = "A{$start}:{$lastColumn}{$start}";

            foreach ($table['rows'] as $row) {
                $rows[] = [
                    $row['time'],
                    $row['minutes'],
                    ...array_map(fn (array $section) => $row['break'] ?? $this->cellText($row['cells'][$section['id']]), $table['sections']),
                ];
            }

            $bordered[] = "A{$start}:{$lastColumn}".count($rows);
        }

        return new ReportSheet(
            title: "Grade {$data['grade']}",
            rows: $rows,
            merged: ["A1:{$lastColumn}1", "A2:{$lastColumn}2", "A3:{$lastColumn}3"],
            centered: ["A1:{$lastColumn}3"],
            bordered: $bordered,
            headers: $headers,
            columnWidths: [20, 7, ...array_fill(0, self::SECTIONS_PER_TABLE, 24)],
        );
    }

    /**
     * @param  array<int, array<string, mixed>>  $cell
     */
    private function cellText(array $cell): string
    {
        return collect($cell)
            ->map(fn (array $group) => implode("\n", array_filter([
                $group['subject'].($group['days'] ? " ({$group['days']})" : ''),
                $group['teacher'],
                $group['room'],
            ])))
            ->implode("\n");
    }
}
