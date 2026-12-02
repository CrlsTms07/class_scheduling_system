<?php

namespace App\Services;

use App\Exports\ReportSheet;
use App\Models\DayPattern;
use App\Models\ScheduleEntry;
use App\Models\SchoolTerm;
use App\Models\Section;
use App\Support\ScheduleFormat;
use Barryvdh\DomPDF\Facade\Pdf;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use PhpOffice\PhpSpreadsheet\Cell\Coordinate;

class ReportService
{
    public function __construct(private ReportSettingsService $settings) {}

    /**
     * @param  bool  $isPublic  the guest copy: teachers and rooms, no signatures (Dec 2, 2026)
     */
    public function classProgramPdf(SchoolTerm $term, Section $section, bool $isPublic = false): string
    {
        $section->loadMissing('gradeLevel');

        // JHS has one block per bell schedule. SHS has one column per day, like its official form.
        $view = $section->gradeLevel->level === 'SHS' ? 'reports.class-program-shs' : 'reports.class-program-jhs';

        return $this->renderPdf($view, [...$this->classProgramData($term, $section), 'isPublic' => $isPublic]);
    }

    /**
     * Forms are A4, with their page numbers in the document control block.
     *
     * @param  array<string, mixed>  $data
     */
    public function renderPdf(string $view, array $data, string $orientation = 'portrait'): string
    {
        $pdf = Pdf::loadView($view, $data)->setPaper('a4', $orientation);

        $pdf->render();

        // Inside the Page box of the footer's document control block (measured on the A4 form, Dec 2, 2026).
        [$x, $y] = $orientation === 'landscape' ? [787, 566] : [541.6, 800];
        $pdf->getCanvas()->page_text($x, $y, '{PAGE_NUM} of {PAGE_COUNT}', null, 6.5, [0, 0, 0]);

        return $pdf->output();
    }

    /**
     * The settings of one form. A setting for the department wins over one for all departments.
     */
    public function documentSettings(string $reportType, ?string $level): ?object
    {
        return DB::table('report_settings')
            ->where('report_type', $reportType)
            ->where(fn ($query) => $query->whereNull('level')->when($level, fn ($inner) => $inner->orWhere('level', $level)))
            ->orderByRaw('level IS NULL')
            ->first();
    }

    /**
     * @return array<string, mixed>
     */
    public function classProgramData(SchoolTerm $term, Section $section): array
    {
        $section->loadMissing(['gradeLevel', 'adviser', 'coAdviser']);
        $term->loadMissing('schoolYear');

        $entries = ScheduleEntry::with(['sectionSubject.subject', 'activity', 'teacher', 'room.building'])
            ->where('term_id', $term->id)
            ->where('section_id', $section->id)
            ->where('status', '<>', 'rejected')
            ->get();

        $settings = $this->documentSettings('class_program', $section->gradeLevel->level);

        return [
            'school' => \App\Support\SchoolProfile::current(),
            'logos' => $this->settings->logoDataUris(),
            'headerLogos' => $this->settings->logoDataUris('header'),
            'footerLogos' => $this->settings->logoDataUris('footer'),
            'title' => $this->title($settings?->title_format, $section),
            'term' => $term,
            'section' => $section,
            'adviser' => $section->adviser?->printedName(),
            'coAdviser' => $section->coAdviser?->printedName(),
            'settings' => $settings,
            'blocks' => $this->blocks($section, $entries),
            'weekly' => $section->gradeLevel->level === 'SHS' ? $this->weeklyTable($section, $entries) : null,
            'signatories' => $this->signatories($term, 'class_program', $section->gradeLevel->level, [
                'section_adviser' => $section->adviser?->printedName(),
            ]),
            'isDraft' => $entries->isEmpty() || $entries->contains(fn (ScheduleEntry $entry) => $entry->status !== 'approved'),
        ];
    }

    private function title(?string $format, Section $section): string
    {
        return strtr($format ?? '{level} GRADE {grade} – CLASS PROGRAM', [
            '{level}' => $section->gradeLevel->level,
            '{grade}' => $section->gradeLevel->grade,
        ]);
    }

    /**
     * One block per day pattern, such as Monday – Thursday and Friday.
     *
     * @return array<int, array<string, mixed>>
     */
    private function blocks(Section $section, Collection $entries): array
    {
        return DayPattern::forSection($section)
            ->with('timeSlots')
            ->orderBy('id')
            ->get()
            ->map(function (DayPattern $pattern) use ($entries) {
                $rows = $pattern->timeSlots->map(function ($slot) use ($pattern, $entries) {
                    $slotEntries = $entries->filter(fn (ScheduleEntry $entry) => in_array($entry->day_of_week, $pattern->day_numbers)
                        && $this->ownerOf($pattern->timeSlots, $entry)?->id === $slot->id);
                    if ($slotEntries->isEmpty() && $this->isShadowed($pattern->timeSlots, $slot)) {
                        return null;
                    }

                    return [
                        'time' => $this->printedTime($slot->start_time).' – '.$this->printedTime($slot->end_time),
                        'minutes' => ScheduleFormat::minutesBetween($slot->start_time, $slot->end_time),
                        'is_break' => $slot->is_break,
                        'subject' => $slot->is_break
                            ? strtoupper((string) $slot->label)
                            : $slotEntries->map(fn ($entry) => $entry->subjectName())->filter()->unique()->implode(' / '),
                        'teacher' => $slotEntries->map(fn ($entry) => $entry->teacher?->printedName())->filter()->unique()->implode(' / '),
                        'room' => $slotEntries->map(fn ($entry) => $entry->room?->label())->filter()->unique()->implode(' / '),
                    ];
                })->filter()->values();

                $totalMinutes = $rows->sum('minutes');

                return [
                    'name' => $pattern->name,
                    // "Friday – Inclusive of HGP" on the form.
                    'has_homeroom' => $rows->contains(fn ($row) => ! $row['is_break'] && preg_match('/\bHGP\b|homeroom/i', (string) $row['subject'])),
                    'rows' => $rows,
                    'total_minutes' => $totalMinutes,
                    'class_minutes' => $rows->where('is_break', false)->sum('minutes'),
                    'duration' => ScheduleFormat::duration($totalMinutes),
                ];
            })
            ->all();
    }

    /**
     * A section's approved week, for the public Guest view. Teachers stay private there.
     *
     * @return array<string, mixed>
     */
    public function approvedWeek(SchoolTerm $term, Section $section): array
    {
        $entries = ScheduleEntry::with(['sectionSubject.subject', 'activity', 'teacher', 'room.building'])
            ->where('term_id', $term->id)
            ->where('section_id', $section->id)
            ->where('status', 'approved')
            ->get();

        $week = $this->weeklyTable($section, $entries);

        // The screen has no merged cells: a class (or break) shows in each row it covers.
        $last = [];
        foreach ($week['rows'] as &$row) {
            foreach ([1, 2, 3, 4, 5] as $day) {
                if (in_array($day, $row['covered'], true)) {
                    [$cell, $break] = $last[$day] ?? [null, null];
                    $row['cells'][$day] = $cell;
                    if ($break !== null) {
                        $row['breaks'][$day] = $break;
                    }
                } elseif (in_array($day, $row['days'], true)) {
                    $last[$day] = [$row['cells'][$day], $row['breaks'][$day] ?? null];
                }
            }
        }
        unset($row);

        foreach ($week['rows'] as &$row) {
            foreach ($row['cells'] as $day => $cell) {
                if ($cell !== null) {
                    unset($row['cells'][$day]['teacher']);
                }
            }
        }

        return $week;
    }

    /**
     * The SHS form: one row per period or break, one column per day.
     *
     * A day's total counts its breaks, as the official form does, but a day with
     * no classes yet stays at zero.
     *
     * @return array<string, mixed>
     */
    private function weeklyTable(Section $section, Collection $entries): array
    {
        $patterns = DayPattern::forSection($section)->with('timeSlots')->orderBy('id')->get();

        $patternOf = [];
        foreach ($patterns as $pattern) {
            foreach ($pattern->day_numbers as $day) {
                $patternOf[$day] = $pattern;
            }
        }

        // What each day holds: its classes (at their own times), its BREAKs, and its free class hours
        // (a free one overlapping another class hour is another section's time, so it is left out).
        $items = [];
        foreach ([1, 2, 3, 4, 5] as $day) {
            $items[$day] = [];
            $pattern = $patternOf[$day] ?? null;
            if (! $pattern) {
                continue;
            }
            $dayEntries = $entries->where('day_of_week', $day);
            foreach ($pattern->timeSlots as $slot) {
                $owned = $dayEntries->contains(fn (ScheduleEntry $entry) => $this->ownerOf($pattern->timeSlots, $entry)?->id === $slot->id);
                if ($slot->is_break) {
                    $items[$day][] = ['start' => $slot->start_time, 'end' => $slot->end_time, 'break' => mb_strtoupper((string) $slot->label), 'async' => false];
                } elseif (! $owned && ! $this->isShadowed($pattern->timeSlots, $slot)) {
                    $items[$day][] = ['start' => $slot->start_time, 'end' => $slot->end_time, 'async' => (bool) $slot->is_async];
                }
            }
            foreach ($dayEntries as $entry) {
                $items[$day][] = [
                    'start' => $entry->start_time,
                    'end' => $entry->end_time,
                    'async' => (bool) ($entry->is_async ?? $this->ownerOf($pattern->timeSlots, $entry)?->is_async),
                    'cell' => [
                        'subject' => $entry->subjectName(),
                        'teacher' => $entry->teacher?->printedName(),
                        'room' => $entry->is_async ? null : $entry->room?->label(),
                    ],
                ];
            }
        }

        // One row between each two times where something starts or ends (Dec 2, 2026): 6:00 – 8:00 and a
        // 7:00 – 8:00 class make the rows 6:00 – 7:00 and 7:00 – 8:00, and the 6:00 – 8:00 class spans both.
        // Each bell schedule is cut by its own days' times only, so a different Friday keeps its own rows.
        $covering = fn (int $day, string $from, string $to) => collect($items[$day] ?? [])->first(fn ($item) => $item['start'] <= $from && $item['end'] >= $to);
        $intervals = [];
        foreach ($patterns as $pattern) {
            $times = collect($pattern->day_numbers)->flatMap(fn ($day) => $items[$day] ?? [])
                ->flatMap(fn ($item) => [$item['start'], $item['end']])->unique()->sort()->values();
            for ($index = 0; $index < $times->count() - 1; $index++) {
                [$from, $to] = [$times[$index], $times[$index + 1]];
                $days = array_values(array_filter($pattern->day_numbers, fn ($day) => $covering($day, $from, $to) !== null));
                if ($days !== []) {
                    $key = "{$from}|{$to}";
                    $intervals[$key] = [$from, $to, array_values(array_unique([...($intervals[$key][2] ?? []), ...$days]))];
                }
            }
        }
        $intervals = collect($intervals)->sortBy(fn ($interval) => $interval[0].'|'.$interval[1])->values()->all();

        $rows = [];
        $open = [];
        $wasAsync = false;
        foreach ($intervals as $index => [$from, $to, $days]) {
            sort($days);
            $cells = [];
            $breaks = [];
            $covered = [];
            $started = [];
            $isAsync = false;
            foreach ([1, 2, 3, 4, 5] as $day) {
                $cells[$day] = null;
                // A class or break started above still runs here: its cell spans down.
                if (isset($open[$day]) && $from < $open[$day]['end']) {
                    $covered[] = $day;
                    $rows[$open[$day]['row']]['spans'][$day]++;
                    $isAsync = $isAsync || $open[$day]['async'];

                    continue;
                }
                unset($open[$day]);
                $item = in_array($day, $days, true) ? $covering($day, $from, $to) : null;
                if ($item === null) {
                    continue;
                }
                $isAsync = $isAsync || $item['async'];
                $open[$day] = ['end' => $item['end'], 'row' => $index, 'async' => $item['async']];
                $started[] = $day;
                if (isset($item['break'])) {
                    $breaks[$day] = $item['break'];
                } else {
                    $cells[$day] = $item['cell'] ?? null;
                }
            }

            // The asynchronous session starts here: a banner row above it, as on the school's form.
            $startsAsync = $isAsync && ! $wasAsync;
            $wasAsync = $isAsync;

            $rows[] = [
                'is_async' => $isAsync,
                'async_banner' => $startsAsync,
                'start_time' => $from,
                'end_time' => $to,
                'time' => $this->printedTime($from).' - '.$this->printedTime($to),
                'minutes' => ScheduleFormat::minutesBetween($from, $to),
                'days' => $days,
                'cells' => $cells,
                'breaks' => $breaks,
                // How many rows each day's class or break takes, and the days a class above still covers.
                'spans' => array_fill_keys($started, 1),
                'covered' => $covered,
                'wide_break' => null,
            ];
        }

        // The same break on all five days, one row tall, prints as one wide row.
        foreach ($rows as &$row) {
            if (count($row['breaks']) === 5 && count(array_unique($row['breaks'])) === 1 && array_sum(array_intersect_key($row['spans'], $row['breaks'])) === 5) {
                $row['wide_break'] = reset($row['breaks']);
            }
        }
        unset($row);

        // Each day's minutes of classes (breaks not counted), as "450 minutes / 7.5 hours" on the form.
        $totals = [];
        foreach ([1, 2, 3, 4, 5] as $day) {
            $totals[$day] = $entries
                ->where('day_of_week', $day)
                ->sum(fn (ScheduleEntry $entry) => ScheduleFormat::minutesBetween($entry->start_time, $entry->end_time));
        }
        $minutesText = fn (int $minutes) => $minutes > 0 ? "{$minutes} minutes / ".ScheduleFormat::hoursText($minutes) : '–';
        $blockMinutes = collect($rows)->filter(fn ($row) => $row['breaks'] === [])->sum('minutes');
        $faceToFace = $entries->where('is_async', false);
        $async = $entries->where('is_async', true);

        return [
            'days' => array_map(fn (int $day) => ['day' => $day, 'name' => ScheduleFormat::dayName($day)], [1, 2, 3, 4, 5]),
            'patterns' => $patterns
                ->map(fn (DayPattern $pattern) => ['name' => $pattern->name, 'days' => $pattern->day_numbers])
                ->values()
                ->all(),
            'rows' => $rows,
            'totals' => array_map($minutesText, $totals),
            // The NO. OF MINUTES column added up (classes only), and the face-to-face and asynchronous hours.
            'block_total' => $minutesText((int) $blockMinutes),
            'sessions' => [
                'face_to_face' => $faceToFace->isEmpty() ? null : ScheduleFormat::time($faceToFace->min('start_time')).' - '.ScheduleFormat::time($faceToFace->max('end_time')),
                'async' => $async->isEmpty() ? null : $this->printedTime($async->min('start_time')).' - '.$this->printedTime($async->max('end_time')),
            ],
        ];
    }

    /**
     * The official form prints times without AM or PM, such as "12:50 – 2:10".
     */
    /**
     * The class hour a class belongs to: the one starting when it starts, or else the one it starts in
     * (Homeroom may take only the first minutes of a longer period).
     */
    private function ownerOf(Collection $slots, ScheduleEntry $entry): ?object
    {
        $classHours = $slots->where('is_break', false);

        return $classHours->first(fn ($slot) => $slot->start_time === $entry->start_time)
            ?? $classHours->first(fn ($slot) => $entry->start_time >= $slot->start_time && $entry->start_time < $slot->end_time);
    }

    /** A class hour that overlaps another class hour of its bell schedule (another section's own time). */
    private function isShadowed(Collection $slots, object $slot): bool
    {
        return ! $slot->is_break && $slots->contains(fn ($other) => ! $other->is_break && $other->id !== $slot->id
            && $other->start_time < $slot->end_time && $other->end_time > $slot->start_time);
    }

    private function printedTime(string $time): string
    {
        return date('g:i', strtotime($time));
    }

    /**
     * Who signs a form, in order. A signatory without a typed name takes it from
     * what the form is about, such as the adviser of the section.
     *
     * @param  array<string, string|null>  $autoNames
     * @return array<int, array<string, string|null>>
     */
    public function signatories(SchoolTerm $term, string $reportType, ?string $level, array $autoNames = []): array
    {
        return DB::table('report_signatories')
            ->where('term_id', $term->id)
            ->where(fn ($query) => $query->where('report_type', $reportType)->orWhereNull('report_type'))
            ->where(fn ($query) => $query->whereNull('level')->when($level, fn ($inner) => $inner->orWhere('level', $level)))
            ->orderBy('sort_order')
            ->get()
            ->map(fn ($signatory) => [
                'label' => $signatory->label,
                'name' => $signatory->auto_source ? ($autoNames[$signatory->auto_source] ?? null) : $signatory->name,
                'position' => $signatory->position,
            ])
            ->all();
    }

    /**
     * The Class Program as a worksheet: one block per bell schedule, side by side.
     *
     * @param  array<string, mixed>  $data
     */
    public function classProgramSheet(array $data): ReportSheet
    {
        if ($data['weekly'] !== null) {
            return $this->weeklySheet($data);
        }

        $blocks = $data['blocks'];
        $lastColumn = max(1, count($blocks) * 5 - 1);
        $lastLetter = Coordinate::stringFromColumnIndex($lastColumn);

        $rows = [
            [$data['school']?->school_name],
            [$data['title']],
            ["{$data['term']->name}, School Year {$data['term']->schoolYear->name}"],
            ["GRADE {$data['section']->gradeLevel->grade} – ".mb_strtoupper($data['section']->name)],
            ['Class Adviser: '.($data['adviser'] ?? '')],
            ...($data['coAdviser'] ? [['Co-Adviser: '.$data['coAdviser']]] : []),
            [],
        ];

        $headerRow = count($rows) + 1;
        $header = [];
        foreach ($blocks as $index => $block) {
            if ($index > 0) {
                $header[] = '';
            }
            array_push($header, 'TIME', 'No. of Mins.', mb_strtoupper($block['name']), 'TEACHER');
        }
        $rows[] = $header;

        $shaded = [];
        $rowCount = collect($blocks)->max(fn (array $block) => count($block['rows'])) ?? 0;

        for ($index = 0; $index < $rowCount; $index++) {
            $cells = [];
            foreach ($blocks as $blockIndex => $block) {
                if ($blockIndex > 0) {
                    $cells[] = '';
                }

                $row = $block['rows'][$index] ?? null;
                array_push($cells, $row['time'] ?? '', $row['minutes'] ?? '', $row['subject'] ?? '', $row['teacher'] ?? '');

                if ($row['is_break'] ?? false) {
                    $first = $blockIndex * 5 + 1;
                    $number = count($rows) + 1;
                    $shaded[] = Coordinate::stringFromColumnIndex($first).$number.':'.Coordinate::stringFromColumnIndex($first + 3).$number;
                }
            }
            $rows[] = $cells;
        }

        $lastTableRow = count($rows);
        $bordered = [];
        $headers = [];
        foreach (array_keys($blocks) as $blockIndex) {
            $from = Coordinate::stringFromColumnIndex($blockIndex * 5 + 1);
            $to = Coordinate::stringFromColumnIndex($blockIndex * 5 + 4);
            $bordered[] = "{$from}{$headerRow}:{$to}{$lastTableRow}";
            $headers[] = "{$from}{$headerRow}:{$to}{$headerRow}";
        }

        $rows[] = [];
        foreach ($blocks as $block) {
            $rows[] = ["{$block['name']}: {$block['total_minutes']} minutes ({$block['duration']}), of which {$block['class_minutes']} minutes are class time"];
        }

        if ($data['settings']?->reference_note) {
            $rows[] = [$data['settings']->reference_note];
        }

        $rows[] = [];
        foreach ($data['signatories'] as $signatory) {
            $rows[] = ["{$signatory['label']}: {$signatory['name']}".($signatory['position'] ? ", {$signatory['position']}" : '')];
        }

        $merged = array_map(fn (int $row) => "A{$row}:{$lastLetter}{$row}", range(1, 5));
        foreach (range($lastTableRow + 1, count($rows)) as $row) {
            if (($rows[$row - 1][0] ?? null) !== null) {
                $merged[] = "A{$row}:{$lastLetter}{$row}";
            }
        }

        return new ReportSheet(
            title: $data['section']->name,
            rows: $rows,
            merged: $merged,
            centered: ["A1:{$lastLetter}5"],
            bordered: $bordered,
            headers: $headers,
            shaded: $shaded,
            columnWidths: array_merge(...array_map(
                fn (int $index) => $index > 0 ? [3, 14, 7, 24, 24] : [14, 7, 24, 24],
                array_keys($blocks ?: [0]),
            )),
        );
    }

    /**
     * The SHS form as a worksheet: one row per period or break, one column per day.
     *
     * @param  array<string, mixed>  $data
     */
    private function weeklySheet(array $data): ReportSheet
    {
        $weekly = $data['weekly'];

        $rows = [
            [$data['school']?->school_name],
            [$data['title']],
            ["{$data['term']->name}, School Year {$data['term']->schoolYear->name}"],
            [mb_strtoupper($data['section']->name)],
            ['Class Adviser: '.($data['adviser'] ?? '')],
            ...($data['coAdviser'] ? [['Co-Adviser: '.$data['coAdviser']]] : []),
            [],
            ['TIME', 'NO. OF MINUTES', ...array_map(fn (array $day) => mb_strtoupper($day['name']), $weekly['days'])],
        ];
        $headerRow = count($rows);

        $merged = array_map(fn (int $row) => "A{$row}:G{$row}", range(1, 5));
        $shaded = [];

        foreach ($weekly['rows'] as $row) {
            $number = count($rows) + 1;

            $cells = array_map(function (int $day) use ($row) {
                if (isset($row['breaks'][$day])) {
                    return $row['breaks'][$day];
                }

                return implode("\n", array_filter($row['cells'][$day] ?? []));
            }, [1, 2, 3, 4, 5]);

            if ($row['wide_break'] !== null) {
                $cells = [$row['wide_break'], '', '', '', ''];
                $merged[] = "C{$number}:G{$number}";
                $shaded[] = "A{$number}:G{$number}";
            } else {
                foreach (array_keys($row['breaks']) as $day) {
                    $column = Coordinate::stringFromColumnIndex($day + 2);
                    $shaded[] = "{$column}{$number}";
                }
            }

            $rows[] = [$row['time'], $row['minutes'], ...$cells];
        }

        $rows[] = ['Total Time Duration', '', ...array_values($weekly['totals'])];
        $lastTableRow = count($rows);
        $merged[] = "A{$lastTableRow}:B{$lastTableRow}";
        $firstBelow = $lastTableRow + 1;

        if ($data['settings']?->reference_note) {
            $rows[] = [$data['settings']->reference_note];
        }

        $rows[] = [];

        foreach ($data['signatories'] as $signatory) {
            $rows[] = ["{$signatory['label']}: {$signatory['name']}".($signatory['position'] ? ", {$signatory['position']}" : '')];
        }

        foreach (range($firstBelow, max($firstBelow, count($rows))) as $row) {
            if (($rows[$row - 1][0] ?? null) !== null) {
                $merged[] = "A{$row}:G{$row}";
            }
        }

        return new ReportSheet(
            title: $data['section']->name,
            rows: $rows,
            merged: $merged,
            centered: ['A1:G5'],
            bordered: ["A{$headerRow}:G{$lastTableRow}"],
            headers: ["A{$headerRow}:G{$headerRow}"],
            shaded: $shaded,
            columnWidths: [14, 9, 24, 24, 24, 24, 24],
        );
    }
}
