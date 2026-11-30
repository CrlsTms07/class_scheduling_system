<?php

use App\Models\User;
use Database\Seeders\ReferenceDataSeeder;
use Illuminate\Support\Facades\DB;

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(ReferenceDataSeeder::class);

    $this->admin = User::factory()->create()->assignRole('super_admin');
    $this->actingAs($this->admin);

    // The current year: three terms, the first is active.
    $this->yearId = DB::table('school_years')->insertGetId([
        'name' => '2026-2027', 'term_count' => 3, 'term_label' => 'Term',
        'start_date' => '2026-06-01', 'end_date' => '2027-04-09',
    ]);
    $this->termIds = [];
    // 70 school days each (Monday to Friday), the rule since Nov 25, 2026.
    foreach ([['First Term', '2026-06-01', '2026-09-04'], ['Second Term', '2026-09-07', '2026-12-11'], ['Third Term', '2027-01-04', '2027-04-09']] as $index => [$name, $start, $end]) {
        $this->termIds[$index + 1] = DB::table('school_terms')->insertGetId([
            'school_year_id' => $this->yearId, 'term_no' => $index + 1, 'name' => $name,
            'start_date' => $start, 'end_date' => $end, 'is_active' => $index === 0,
        ]);
    }
});

function gradeLevelId(int $grade): int
{
    return DB::table('grade_levels')->where('grade', $grade)->value('id');
}

function newYear(array $overrides = []): array
{
    return [
        'name' => '2027-2028',
        'start_date' => '2027-06-01',
        'end_date' => '2028-03-31',
        'term_label' => 'Semester',
        'terms' => [
            ['name' => 'First Semester', 'start_date' => '2027-06-01', 'end_date' => '2027-10-15'],
            ['name' => 'Second Semester', 'start_date' => '2027-10-18', 'end_date' => '2028-03-03'],
        ],
        ...$overrides,
    ];
}

function currentYearAsInput(object $test, array $terms): array
{
    return [
        'name' => '2026-2027',
        'start_date' => '2026-06-01',
        'end_date' => '2027-04-09',
        'term_label' => 'Term',
        'terms' => $terms,
    ];
}

function addSubject(int $yearId, string $name, ?int $termNo = null): int
{
    return DB::table('subjects')->insertGetId([
        'school_year_id' => $yearId, 'grade_level_id' => gradeLevelId(7), 'term_no' => $termNo,
        'name' => $name, 'minutes_per_week' => 225,
    ]);
}

const TWO_TERMS = [
    ['name' => 'First Term', 'start_date' => '2026-06-01', 'end_date' => '2026-10-16'],
    ['name' => 'Second Term', 'start_date' => '2026-10-19', 'end_date' => '2027-03-05'],
];

it('keeps school years to the Admin', function () {
    $glc = User::factory()->create()->assignRole('glc');
    $this->actingAs($glc);

    $this->getJson('/api/school-years')->assertForbidden();
    $this->postJson('/api/school-years', newYear())->assertForbidden();
    $this->putJson("/api/school-years/{$this->yearId}", newYear())->assertForbidden();
    $this->putJson("/api/terms/{$this->termIds[2]}/activate")->assertForbidden();
});

it('lists school years with their terms, newest first', function () {
    DB::table('school_years')->insert([
        'name' => '2025-2026', 'start_date' => '2025-06-01', 'end_date' => '2026-03-31',
    ]);

    $this->getJson('/api/school-years')
        ->assertOk()
        ->assertJsonPath('data.0.name', '2026-2027')
        ->assertJsonPath('data.1.name', '2025-2026')
        ->assertJsonCount(3, 'data.0.terms')
        ->assertJsonPath('data.0.terms.0.is_active', true);
});

it('starts a new year with its own term structure and label', function () {
    $this->postJson('/api/school-years', newYear())
        ->assertCreated()
        ->assertJsonPath('data.name', '2027-2028')
        ->assertJsonPath('data.term_count', 2)
        ->assertJsonPath('data.term_label', 'Semester')
        ->assertJsonPath('data.terms.1.term_no', 2)
        ->assertJsonPath('data.terms.1.name', 'Second Semester');
});

it('does not change the active term when a new year starts', function () {
    $this->postJson('/api/school-years', newYear())->assertCreated();

    expect(DB::table('school_terms')->where('is_active', true)->value('id'))->toBe($this->termIds[1]);
});

it('writes an audit log when a year starts', function () {
    $this->postJson('/api/school-years', newYear())->assertCreated();

    $log = DB::table('audit_logs')->where('table_name', 'school_years')->first();

    expect($log->action)->toBe('create')
        ->and($log->user_id)->toBe($this->admin->id)
        ->and(json_decode($log->new_data)->name)->toBe('2027-2028');
});

it('rejects bad years and term dates', function (array $overrides, string $field) {
    $this->postJson('/api/school-years', newYear($overrides))
        ->assertUnprocessable()
        ->assertJsonValidationErrors($field);
})->with([
    'wrong name format' => [['name' => '2027'], 'name'],
    'name not one year apart' => [['name' => '2027-2029'], 'name'],
    'name already used' => [['name' => '2026-2027'], 'name'],
    'ends before it starts' => [['end_date' => '2027-01-01'], 'end_date'],
    'overlaps another year' => [['start_date' => '2027-03-01', 'end_date' => '2028-02-28'], 'start_date'],
    'longer than a year' => [['end_date' => '2028-07-01'], 'end_date'],
    'name not from the first day' => [['name' => '2028-2029'], 'name'],
    'a term of one day' => [['terms' => [['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2027-06-01']]], 'terms.0.start_date'],
    'no terms' => [['terms' => []], 'terms'],
    'five terms' => [['terms' => array_fill(0, 5, ['name' => 'X', 'start_date' => '2027-06-01', 'end_date' => '2027-06-02'])], 'terms'],
    'same term names' => [['terms' => [
        ['name' => 'Term', 'start_date' => '2027-06-01', 'end_date' => '2027-10-31'],
        ['name' => 'term', 'start_date' => '2027-11-01', 'end_date' => '2028-03-31'],
    ]], 'terms.1.name'],
    'term outside the year' => [['terms' => [
        ['name' => 'First', 'start_date' => '2027-05-01', 'end_date' => '2027-10-31'],
    ]], 'terms.0.start_date'],
    'term ends after the year' => [['terms' => [
        ['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2028-04-30'],
    ]], 'terms.0.start_date'],
    'terms overlap' => [['terms' => [
        ['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2027-09-06'],
        ['name' => 'Second', 'start_date' => '2027-09-06', 'end_date' => '2027-12-10'],
    ]], 'terms.1.start_date'],
    'terms under 180 class days in all' => [['terms' => [
        ['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2027-09-01'],
    ]], 'terms'],
    'terms over 220 class days in all' => [['end_date' => '2028-05-12', 'terms' => [
        ['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2027-12-24'],
        ['name' => 'Second', 'start_date' => '2027-12-27', 'end_date' => '2028-05-12'],
    ]], 'terms'],
    'school year too short for its terms' => [['end_date' => '2027-08-31', 'terms' => [
        ['name' => 'First', 'start_date' => '2027-06-01', 'end_date' => '2027-08-31'],
    ]], 'end_date'],
    'term ends before it starts' => [['terms' => [
        ['name' => 'First', 'start_date' => '2027-08-01', 'end_date' => '2027-07-01'],
    ]], 'terms.0.start_date'],
]);

it('leaves nothing behind when validation fails', function () {
    $this->postJson('/api/school-years', newYear(['name' => '2027-2029']))->assertUnprocessable();

    expect(DB::table('school_years')->count())->toBe(1);
});

it('copies only what the Admin ticked', function () {
    addSubject($this->yearId, 'Math 7');
    DB::table('sections')->insert([
        'school_year_id' => $this->yearId, 'grade_level_id' => gradeLevelId(7), 'name' => 'Honesty',
    ]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['subjects' => true],
    ]))->assertCreated()->assertJsonPath('copied.subjects', 1);

    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');

    expect(DB::table('subjects')->where('school_year_id', $newYearId)->count())->toBe(1)
        ->and(DB::table('sections')->where('school_year_id', $newYearId)->count())->toBe(0);
});

it('copies subjects and counts those of a term the new year does not have', function () {
    addSubject($this->yearId, 'Whole year');
    addSubject($this->yearId, 'In second term', 2);
    addSubject($this->yearId, 'In third term', 3);
    DB::table('subjects')->where('name', 'Whole year')->update(['is_priority' => true]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['subjects' => true],
    ]))
        ->assertCreated()
        ->assertJsonPath('copied.subjects', 2)
        ->assertJsonPath('copied.subjects_skipped', 1);

    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');
    $copy = DB::table('subjects')->where('school_year_id', $newYearId)->where('name', 'Whole year')->first();

    // The old year keeps its own subjects: curriculum changes never alter past records.
    expect((bool) $copy->is_priority)->toBeTrue()
        ->and(DB::table('subjects')->where('school_year_id', $this->yearId)->count())->toBe(3);
});

it('copies day patterns with their time slots and breaks', function () {
    $patternId = DB::table('day_patterns')->insertGetId([
        'school_year_id' => $this->yearId, 'level' => 'JHS', 'shift' => 'AM',
        'name' => 'Friday', 'days' => '{5}',
    ]);
    DB::table('time_slots')->insert([
        ['day_pattern_id' => $patternId, 'period_no' => 1, 'label' => null, 'start_time' => '07:00', 'end_time' => '07:40', 'is_break' => false],
        ['day_pattern_id' => $patternId, 'period_no' => null, 'label' => 'Break', 'start_time' => '07:40', 'end_time' => '08:00', 'is_break' => true],
    ]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['time_slots' => true],
    ]))
        ->assertCreated()
        ->assertJsonPath('copied.day_patterns', 1)
        ->assertJsonPath('copied.time_slots', 2);

    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');
    $pattern = DB::table('day_patterns')->where('school_year_id', $newYearId)->first();

    expect($pattern->days)->toBe('{5}')
        ->and(DB::table('time_slots')->where('day_pattern_id', $pattern->id)->where('is_break', true)->value('label'))->toBe('Break');
});

it('copies signatories to each new term', function () {
    DB::table('report_signatories')->insert([
        'term_id' => $this->termIds[1], 'label' => 'Prepared by', 'name' => 'Name One', 'position' => 'Head Teacher III',
    ]);
    DB::table('report_signatories')->insert([
        'term_id' => $this->termIds[2], 'label' => 'Prepared by', 'name' => 'Name Two', 'position' => 'Head Teacher III',
    ]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['signatories' => true],
    ]))->assertCreated()->assertJsonPath('copied.signatories', 2);

    $newTerms = DB::table('school_terms')
        ->join('school_years', 'school_years.id', '=', 'school_terms.school_year_id')
        ->where('school_years.name', '2027-2028')
        ->orderBy('term_no')
        ->pluck('school_terms.id');

    expect(DB::table('report_signatories')->where('term_id', $newTerms[0])->value('name'))->toBe('Name One')
        ->and(DB::table('report_signatories')->where('term_id', $newTerms[1])->value('name'))->toBe('Name Two');
});

it('uses the last term signatories when the new year has more terms', function () {
    // The current year with 2 terms, the new one with 3 (4 quarters of 68 to 70 school days no
    // longer fit in one year, Nov 25, 2026).
    DB::table('school_terms')->where('id', $this->termIds[3])->delete();
    $lastTerm = $this->termIds[2];
    DB::table('report_signatories')->insert([
        'term_id' => $lastTerm, 'label' => 'Prepared by', 'name' => 'Latest', 'position' => 'Head Teacher III',
    ]);

    $this->postJson('/api/school-years', newYear([
        'term_label' => 'Term',
        'terms' => [
            ['name' => 'First Term', 'start_date' => '2027-06-01', 'end_date' => '2027-09-06'],
            ['name' => 'Second Term', 'start_date' => '2027-09-07', 'end_date' => '2027-12-13'],
            ['name' => 'Third Term', 'start_date' => '2027-12-14', 'end_date' => '2028-03-20'],
        ],
        'copy_from_id' => $this->yearId,
        'copy' => ['signatories' => true],
    ]))->assertCreated();

    $third = DB::table('school_terms')->join('school_years', 'school_years.id', '=', 'school_terms.school_year_id')->where('school_years.name', '2027-2028')->where('school_terms.term_no', 3)->value('school_terms.id');

    expect(DB::table('report_signatories')->where('term_id', $third)->value('name'))->toBe('Latest');
});

it('copies section names one grade up, without adviser or room, and drops Grade 12', function () {
    $buildingId = DB::table('buildings')->insertGetId(['name' => 'Main']);
    $roomId = DB::table('rooms')->insertGetId(['building_id' => $buildingId, 'room_number' => '101']);
    $trackId = DB::table('tracks')->insertGetId(['name' => 'Academic']);
    $adviserId = DB::table('teachers')->insertGetId(['first_name' => 'A', 'last_name' => 'B']);

    DB::table('sections')->insert([
        ['school_year_id' => $this->yearId, 'grade_level_id' => gradeLevelId(7), 'track_id' => null, 'name' => 'Honesty', 'adviser_id' => $adviserId, 'home_room_id' => $roomId],
        ['school_year_id' => $this->yearId, 'grade_level_id' => gradeLevelId(11), 'track_id' => $trackId, 'name' => 'Rizal', 'adviser_id' => null, 'home_room_id' => null],
        ['school_year_id' => $this->yearId, 'grade_level_id' => gradeLevelId(12), 'track_id' => $trackId, 'name' => 'Bonifacio', 'adviser_id' => null, 'home_room_id' => null],
    ]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['section_names' => true],
    ]))->assertCreated()->assertJsonPath('copied.sections', 2);

    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');
    $copied = DB::table('sections')->where('school_year_id', $newYearId)->get()->keyBy('name');

    expect($copied)->toHaveCount(2)
        ->and($copied['Honesty']->grade_level_id)->toBe(gradeLevelId(8))
        ->and($copied['Honesty']->adviser_id)->toBeNull()
        ->and($copied['Honesty']->home_room_id)->toBeNull()
        ->and($copied['Rizal']->grade_level_id)->toBe(gradeLevelId(12))
        ->and($copied['Rizal']->track_id)->toBe($trackId);
});

it('renames and re-dates terms in calendar settings', function () {
    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, [
        ['name' => 'Term One', 'start_date' => '2026-06-01', 'end_date' => '2026-09-02'],
        ['name' => 'Second Term', 'start_date' => '2026-09-07', 'end_date' => '2026-12-11'],
        ['name' => 'Third Term', 'start_date' => '2027-01-04', 'end_date' => '2027-04-09'],
    ]))
        ->assertOk()
        ->assertJsonPath('data.terms.0.name', 'Term One')
        ->assertJsonPath('data.terms.0.id', $this->termIds[1])
        ->assertJsonPath('data.terms.0.is_active', true);
});

it('can save the same year without tripping over its own name and dates', function () {
    $this->putJson("/api/school-years/{$this->yearId}", [
        ...currentYearAsInput($this, TWO_TERMS),
        'term_label' => 'Semester',
    ])
        ->assertOk()
        ->assertJsonPath('data.term_count', 2)
        ->assertJsonPath('data.term_label', 'Semester');

    expect(DB::table('school_terms')->where('school_year_id', $this->yearId)->count())->toBe(2);
});

it('adds a term at the end', function () {
    // 90 + 90 class days, then a third of 25: still 180 to 220 in all.
    $two = [
        ['name' => 'First Term', 'start_date' => '2026-06-01', 'end_date' => '2026-10-02'],
        ['name' => 'Second Term', 'start_date' => '2026-10-05', 'end_date' => '2027-02-05'],
    ];
    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, $two))->assertOk()->assertJsonPath('data.term_count', 2);

    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, [
        ...$two,
        ['name' => 'Third', 'start_date' => '2027-02-08', 'end_date' => '2027-03-12'],
    ]))->assertOk()->assertJsonPath('data.term_count', 3)->assertJsonPath('data.terms.2.term_no', 3);
});

it('counts 180 to 220 class days inside the terms, so a Christmas break is not counted (RA 7797, Dec 1, 2026)', function () {
    // 225 weekdays from first to last day, but 210 inside the three terms: allowed.
    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, [
        ['name' => 'First', 'start_date' => '2026-06-01', 'end_date' => '2026-09-04'],
        ['name' => 'Second', 'start_date' => '2026-09-07', 'end_date' => '2026-12-11'],
        ['name' => 'Third', 'start_date' => '2027-01-04', 'end_date' => '2027-04-09'],
    ]))->assertOk();

    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, [
        ['name' => 'First', 'start_date' => '2026-06-01', 'end_date' => '2026-12-18'],
        ['name' => 'Second', 'start_date' => '2026-12-21', 'end_date' => '2027-04-09'],
    ]))->assertUnprocessable()->assertJsonValidationErrors(['terms' => 'a school year has 180 to 220 (RA 7797)']);
});

it('blocks removing the active term', function () {
    DB::table('school_terms')->update(['is_active' => false]);
    DB::table('school_terms')->where('id', $this->termIds[3])->update(['is_active' => true]);

    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, TWO_TERMS))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['terms' => 'is active']);
});

it('blocks removing a term that has schedules and names the sections', function () {
    $buildingId = DB::table('buildings')->insertGetId(['name' => 'Main']);
    $roomId = DB::table('rooms')->insertGetId(['building_id' => $buildingId, 'room_number' => '101']);
    $teacherId = DB::table('teachers')->insertGetId(['first_name' => 'A', 'last_name' => 'B']);
    $sectionId = DB::table('sections')->insertGetId([
        'school_year_id' => $this->yearId, 'grade_level_id' => gradeLevelId(7), 'name' => 'Honesty',
    ]);
    $loadingId = DB::table('section_subjects')->insertGetId([
        'term_id' => $this->termIds[3], 'section_id' => $sectionId,
        'subject_id' => addSubject($this->yearId, 'Math 7'), 'teacher_id' => $teacherId,
    ]);
    DB::table('schedule_entries')->insert([
        'term_id' => $this->termIds[3], 'section_id' => $sectionId, 'section_subject_id' => $loadingId,
        'teacher_id' => $teacherId, 'room_id' => $roomId, 'created_by' => $this->admin->id,
        'day_of_week' => 5, 'start_time' => '07:00', 'end_time' => '07:40',
    ]);

    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, TWO_TERMS))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['terms' => 'Grade 7 Honesty']);

    expect(DB::table('school_terms')->where('school_year_id', $this->yearId)->count())->toBe(3);
});

it('blocks removing a term that still has subjects', function () {
    addSubject($this->yearId, 'In third term', 3);

    $this->putJson("/api/school-years/{$this->yearId}", currentYearAsInput($this, TWO_TERMS))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['terms' => '1 subject']);
});

it('tells the screen ahead of time which terms cannot be removed', function () {
    $this->getJson('/api/school-years')
        ->assertJsonPath('data.0.terms.0.cannot_remove_reason', 'First Term is active. Activate another one first.')
        ->assertJsonPath('data.0.terms.2.cannot_remove_reason', null);
});

it('switches the active term and writes an audit log', function () {
    $this->putJson("/api/terms/{$this->termIds[2]}/activate")->assertOk();

    expect(DB::table('school_terms')->where('is_active', true)->pluck('id')->all())->toBe([$this->termIds[2]]);

    $log = DB::table('audit_logs')->where('table_name', 'school_terms')->first();
    expect(json_decode($log->old_data)->active_term_id)->toBe($this->termIds[1])
        ->and(json_decode($log->new_data)->active_term_id)->toBe($this->termIds[2]);
});

it('can activate the term that is already active', function () {
    $this->putJson("/api/terms/{$this->termIds[1]}/activate")->assertOk();

    expect(DB::table('school_terms')->where('is_active', true)->value('id'))->toBe($this->termIds[1]);
});

it('deletes a mistaken year together with its copied setup', function () {
    addSubject($this->yearId, 'Math 7');
    $patternId = DB::table('day_patterns')->insertGetId([
        'school_year_id' => $this->yearId, 'level' => 'JHS', 'shift' => 'AM', 'name' => 'Friday', 'days' => '{5}',
    ]);
    DB::table('time_slots')->insert([
        'day_pattern_id' => $patternId, 'period_no' => 1, 'start_time' => '07:00', 'end_time' => '07:40',
    ]);
    DB::table('report_signatories')->insert([
        'term_id' => $this->termIds[1], 'label' => 'Prepared by', 'name' => 'Name',
    ]);

    $this->postJson('/api/school-years', newYear([
        'copy_from_id' => $this->yearId,
        'copy' => ['subjects' => true, 'time_slots' => true, 'signatories' => true],
    ]))->assertCreated();
    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');

    $this->deleteJson("/api/school-years/{$newYearId}")->assertOk();

    expect(DB::table('school_years')->where('id', $newYearId)->exists())->toBeFalse()
        ->and(DB::table('subjects')->count())->toBe(1)
        ->and(DB::table('day_patterns')->count())->toBe(1)
        ->and(DB::table('time_slots')->count())->toBe(1)
        ->and(DB::table('report_signatories')->count())->toBe(1)
        ->and(DB::table('audit_logs')->where('action', 'delete')->where('record_id', $newYearId)->exists())->toBeTrue();
});

it('refuses to delete the year of the active term', function () {
    $this->deleteJson("/api/school-years/{$this->yearId}")
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['school_year' => 'active school year']);

    expect(DB::table('school_years')->count())->toBe(1);
});

it('refuses to delete a year that has sections', function () {
    $this->postJson('/api/school-years', newYear())->assertCreated();
    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');
    DB::table('sections')->insert([
        'school_year_id' => $newYearId, 'grade_level_id' => gradeLevelId(7), 'name' => 'Honesty',
    ]);

    $this->deleteJson("/api/school-years/{$newYearId}")
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['school_year' => '1 section']);
});

it('keeps deleting a year to the Admin', function () {
    $this->postJson('/api/school-years', newYear())->assertCreated();
    $newYearId = DB::table('school_years')->where('name', '2027-2028')->value('id');

    $this->actingAs(User::factory()->create()->assignRole('glc'));

    $this->deleteJson("/api/school-years/{$newYearId}")->assertForbidden();
});
