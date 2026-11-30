<?php

use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Sessions instead of a whole day (team decision, Nov 25, 2026): Junior High has an AM and a PM
 * session, Senior High an AM, a PM and a Mid-Day Session. Teachers may still teach in both (AM & PM Sessions, day.
 */

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->actingAs(User::where('email', 'admin@deped.gov.ph')->first());
    $this->yearId = DB::table('school_terms')->where('is_active', true)->value('school_year_id');
});

it('refuses AM & PM for a section and a schedule, but keeps it for a teacher', function () {
    $this->postJson("/api/school-years/{$this->yearId}/day-patterns", ['level' => 'JHS', 'shift' => 'WHOLE_DAY', 'name' => 'Monday', 'days' => [1]])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['shift' => 'Choose the AM Session or PM Session']);

    $section = DB::table('sections')->first();
    $this->putJson("/api/sections/{$section->id}", [
        'grade_level_id' => $section->grade_level_id, 'name' => $section->name, 'shift' => 'WHOLE_DAY',
        'adviser_id' => $section->adviser_id, 'home_room_id' => $section->home_room_id,
    ])->assertUnprocessable()->assertJsonValidationErrors(['shift' => 'Choose the AM Session or PM Session']);

    expect(DB::table('teachers')->where('shift', 'WHOLE_DAY')->exists())->toBeTrue();
});

it('turns Whole-day sections and schedules into AM sessions, or PM when the AM one has the days', function () {
    $migration = require database_path('migrations/2026_11_25_100000_sessions_instead_of_whole_day.php');
    $grade7 = DB::table('grade_levels')->where('grade', 7)->value('id');
    $section = DB::table('sections')->insertGetId(['school_year_id' => $this->yearId, 'grade_level_id' => $grade7, 'name' => 'Old Whole Day', 'shift' => 'WHOLE_DAY']);
    // The demo already has an AM Monday – Thursday, so a Whole-day one with those days goes to PM.
    $taken = DB::table('day_patterns')->insertGetId(['school_year_id' => $this->yearId, 'level' => 'JHS', 'shift' => 'WHOLE_DAY', 'name' => 'Old Mon–Thu', 'days' => '{1,2}']);
    // Another school year has nothing yet, so its Whole-day schedule becomes an AM one.
    $otherYear = DB::table('school_years')->insertGetId(['name' => '2030-2031', 'start_date' => '2030-06-03', 'end_date' => '2031-04-11']);
    $free = DB::table('day_patterns')->insertGetId(['school_year_id' => $otherYear, 'level' => 'SHS', 'shift' => 'WHOLE_DAY', 'name' => 'Old SHS', 'days' => '{3}']);

    $migration->up();

    expect(DB::table('sections')->where('id', $section)->value('shift'))->toBe('AM')
        ->and(DB::table('day_patterns')->where('id', $taken)->value('shift'))->toBe('PM')
        ->and(DB::table('day_patterns')->where('id', $free)->value('shift'))->toBe('AM')
        ->and(DB::table('teachers')->where('shift', 'WHOLE_DAY')->exists())->toBeTrue();
});

it('keeps the rows of a schedule that has classes on them when a preset is used again', function () {
    $pattern = DB::table('day_patterns')->where('school_year_id', $this->yearId)->where('level', 'JHS')->where('name', 'Monday – Thursday')->first();
    $section = DB::table('sections')->where('name', 'Sample A')->first();
    $loading = DB::table('section_subjects')->where('section_id', $section->id)->first();
    DB::table('schedule_entries')->insert([
        'term_id' => DB::table('school_terms')->where('is_active', true)->value('id'), 'section_id' => $section->id,
        'section_subject_id' => $loading->id, 'teacher_id' => $loading->teacher_id, 'room_id' => $section->home_room_id,
        'day_of_week' => 1, 'start_time' => '06:30', 'end_time' => '07:15', 'created_by' => User::first()->id,
    ]);
    $rows = DB::table('time_slots')->where('day_pattern_id', $pattern->id)->count();

    $this->postJson("/api/day-patterns/{$pattern->id}/slots/preset", ['slots' => [
        ['is_break' => false, 'label' => null, 'start_time' => '07:00', 'end_time' => '08:00'],
    ]])->assertUnprocessable()->assertJsonValidationErrors(['slots' => 'already has 1 class placed on its periods']);

    expect(DB::table('time_slots')->where('day_pattern_id', $pattern->id)->count())->toBe($rows);
});
