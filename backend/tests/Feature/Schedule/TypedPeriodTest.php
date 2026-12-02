<?php

use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\TimeSlot;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Building a schedule by hand from the start: a typed time uses a period of the bell schedule,
 * or becomes one.
 */

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->term = SchoolTerm::where('is_active', true)->first();
    $grade11 = DB::table('grade_levels')->where('grade', 11)->value('id');
    DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'SHS')->delete();

    $this->stem = Section::create(['school_year_id' => $this->term->school_year_id, 'grade_level_id' => $grade11, 'name' => 'STEM 11-1']);
    $this->master = User::factory()->create()->assignRole('master_teacher');
    $this->master->gradeLevels()->sync([$grade11]);
    $this->url = "/api/terms/{$this->term->id}/sections/{$this->stem->id}/periods";
});

it('starts a bell schedule from the first typed time, and reuses a matching period', function () {
    $this->actingAs($this->master);

    $first = $this->postJson($this->url, ['days' => [1], 'start_time' => '06:00', 'end_time' => '08:00'])->assertOk();
    $slotId = $first->json('data.slots.1');

    $pattern = DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'SHS')->first();
    expect($pattern->name)->toBe('Monday – Friday')
        ->and(TimeSlot::find($slotId)->period_no)->toBe(1);

    $again = $this->postJson($this->url, ['days' => [1, 3], 'start_time' => '06:00', 'end_time' => '08:00'])->assertOk();
    expect($again->json('data.slots'))->toBe(['1' => $slotId, '3' => $slotId])
        ->and(TimeSlot::where('day_pattern_id', $pattern->id)->count())->toBe(1);
});

it('lets a time overlap another class hour of the session, but refuses a break (Dec 2, 2026)', function () {
    $this->actingAs($this->master);
    $this->postJson($this->url, ['days' => [1], 'start_time' => '06:00', 'end_time' => '08:00'])->assertOk();
    $this->postJson($this->url, ['days' => [1], 'start_time' => '10:00', 'end_time' => '10:30', 'is_break' => true, 'label' => 'Recess'])->assertOk();

    // Another section may keep its own times: 7:00 – 9:00 becomes a class hour of its own.
    $this->postJson($this->url, ['days' => [2], 'start_time' => '07:00', 'end_time' => '09:00'])->assertOk();
    $this->postJson($this->url, ['days' => [2], 'start_time' => '10:15', 'end_time' => '11:00'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['start_time' => 'Recess']);
});

it('places a class in a typed time with the usual place request', function () {
    $this->actingAs($this->master);
    $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Juan', 'last_name' => 'Reyes']);
    $subject = DB::table('subjects')->insertGetId(['school_year_id' => $this->term->school_year_id, 'grade_level_id' => $this->stem->grade_level_id, 'name' => 'Gen Bio', 'minutes_per_week' => 120]);
    $loading = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->stem->id, 'subject_id' => $subject, 'teacher_id' => $teacher]);
    $room = DB::table('rooms')->value('id');

    // Senior High AM: face-to-face classes end by 12:20 PM (Nov 25, 2026).
    $slotId = $this->postJson($this->url, ['days' => [2], 'start_time' => '10:20', 'end_time' => '12:20'])->json('data.slots.2');
    $this->putJson("/api/terms/{$this->term->id}/sections/{$this->stem->id}/slots/{$slotId}", ['section_subject_id' => $loading->id, 'room_id' => $room, 'days' => [2]])->assertOk();

    expect(DB::table('schedule_entries')->where('section_id', $this->stem->id)->where('day_of_week', 2)->value('start_time'))->toStartWith('10:20');
});

it('gives a day with no bell schedule its own, next to the others', function () {
    $this->actingAs($this->master);
    $pattern = DB::table('day_patterns')->insertGetId(['school_year_id' => $this->term->school_year_id, 'level' => 'SHS', 'shift' => 'AM', 'name' => 'Monday – Thursday', 'days' => '{1,2,3,4}']);

    $this->postJson($this->url, ['days' => [5], 'start_time' => '07:00', 'end_time' => '08:00'])->assertOk();

    expect(DB::table('day_patterns')->where('level', 'SHS')->where('school_year_id', $this->term->school_year_id)->orderBy('id')->pluck('name')->all())
        ->toBe(['Monday – Thursday', 'Friday'])
        ->and(TimeSlot::where('day_pattern_id', $pattern)->count())->toBe(0);
});

it('is not for a Chairperson of the other department', function () {
    $chair = User::where('email', 'glc@deped.gov.ph')->first();
    $this->actingAs($chair);

    $this->postJson($this->url, ['days' => [1], 'start_time' => '06:00', 'end_time' => '08:00'])->assertForbidden();
});

it('needs the end time after the start time', function () {
    $this->actingAs($this->master);

    $this->postJson($this->url, ['days' => [1], 'start_time' => '09:00', 'end_time' => '08:00'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['end_time' => 'The end time (8:00 AM) must be after the start time (9:00 AM).']);
    $this->postJson($this->url, ['days' => [1], 'start_time' => '09:00', 'end_time' => '09:00'])
        ->assertUnprocessable()
        ->assertJsonValidationErrors('end_time');

    expect(DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'SHS')->exists())->toBeFalse();
});

it('gives Junior High Monday to Thursday one set of class hours and Friday its own (Dec 2, 2026)', function () {
    $grade7 = DB::table('grade_levels')->where('grade', 7)->value('id');
    DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'JHS')->delete();
    $section = Section::create(['school_year_id' => $this->term->school_year_id, 'grade_level_id' => $grade7, 'name' => 'Split 7', 'shift' => 'AM']);
    $glc = User::factory()->create()->assignRole('glc');
    $glc->gradeLevels()->sync([$grade7]);
    $this->actingAs($glc);

    $week = $this->postJson("/api/terms/{$this->term->id}/sections/{$section->id}/periods", ['days' => [1, 2, 3, 4], 'start_time' => '06:00', 'end_time' => '06:45'])->assertOk();
    $friday = $this->postJson("/api/terms/{$this->term->id}/sections/{$section->id}/periods", ['days' => [5], 'start_time' => '06:00', 'end_time' => '06:40'])->assertOk();

    $names = DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'JHS')->where('shift', 'AM')->orderBy('id')->pluck('name')->all();
    expect($names)->toBe(['Monday – Thursday', 'Friday'])
        ->and(count(array_unique($week->json('data.slots'))))->toBe(1)
        ->and($friday->json('data.slots.5'))->not->toBe($week->json('data.slots.1'));
});

it('gives Friday of an older Junior High "Monday – Friday" bell schedule its own class hours (Dec 2, 2026)', function () {
    $grade7 = DB::table('grade_levels')->where('grade', 7)->value('id');
    DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'JHS')->delete();
    $pattern = DB::table('day_patterns')->insertGetId(['school_year_id' => $this->term->school_year_id, 'level' => 'JHS', 'shift' => 'AM', 'name' => 'Monday – Friday', 'days' => '{1,2,3,4,5}']);
    DB::table('time_slots')->insert([
        ['day_pattern_id' => $pattern, 'period_no' => 1, 'start_time' => '06:00', 'end_time' => '06:45', 'is_break' => false],
        ['day_pattern_id' => $pattern, 'period_no' => null, 'start_time' => '09:45', 'end_time' => '10:05', 'is_break' => true],
    ]);
    $section = Section::create(['school_year_id' => $this->term->school_year_id, 'grade_level_id' => $grade7, 'name' => 'Old 7', 'shift' => 'AM']);

    (require database_path('migrations/2026_12_02_110000_split_junior_high_friday.php'))->up();

    $patterns = DB::table('day_patterns')->where('school_year_id', $this->term->school_year_id)->where('level', 'JHS')->orderBy('id')->get();
    expect($patterns->pluck('name')->all())->toBe(['Monday – Thursday', 'Friday'])
        ->and(DB::table('time_slots')->where('day_pattern_id', $patterns[1]->id)->pluck('is_break')->all())->toBe([true]);

    // Friday's own times no longer clash with Period 1 of Monday to Thursday.
    $glc = User::factory()->create()->assignRole('glc');
    $glc->gradeLevels()->sync([$grade7]);
    $this->actingAs($glc)->postJson("/api/terms/{$this->term->id}/sections/{$section->id}/periods", ['days' => [5], 'start_time' => '06:00', 'end_time' => '06:40'])->assertOk();
});
