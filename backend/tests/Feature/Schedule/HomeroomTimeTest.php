<?php

use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Homeroom Guidance in Senior High (team decisions, Nov 26, 2026): each Senior High schedule has a
 * usual HGP time set on Class Hours (a day and a part of a face-to-face block), each section may
 * still use another time, and every Senior High section (any track) needs HGP: without it, a red
 * flag, so it cannot be submitted.
 */

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->term = SchoolTerm::where('is_active', true)->first();
    $this->yearId = $this->term->school_year_id;
    $this->grade11 = DB::table('grade_levels')->where('grade', 11)->value('id');
    DB::table('day_patterns')->where('school_year_id', $this->yearId)->where('level', 'SHS')->delete();

    $this->master = User::factory()->create()->assignRole('master_teacher');
    $this->master->gradeLevels()->sync([$this->grade11]);
    $this->actingAs($this->master);

    $this->pattern = DB::table('day_patterns')->insertGetId([
        'school_year_id' => $this->yearId, 'level' => 'SHS', 'shift' => 'AM', 'name' => 'Monday – Friday', 'days' => '{1,2,3,4,5}',
    ]);
    $this->blockA = DB::table('time_slots')->insertGetId(['day_pattern_id' => $this->pattern, 'period_no' => 1, 'start_time' => '06:00', 'end_time' => '08:00']);
    $this->blockB = DB::table('time_slots')->insertGetId(['day_pattern_id' => $this->pattern, 'period_no' => 2, 'start_time' => '08:00', 'end_time' => '10:00']);
    DB::table('time_slots')->insert(['day_pattern_id' => $this->pattern, 'period_no' => null, 'label' => 'BREAK', 'is_break' => true, 'start_time' => '10:00', 'end_time' => '10:20']);
    $this->async = DB::table('time_slots')->insertGetId(['day_pattern_id' => $this->pattern, 'period_no' => 3, 'start_time' => '13:20', 'end_time' => '14:50', 'is_async' => true]);

    $this->academic = DB::table('tracks')->where('name', 'Academic')->value('id');
    $this->techPro = DB::table('tracks')->where('name', 'TechPro')->value('id');
    $adviser = DB::table('teachers')->insertGetId(['first_name' => 'Ada', 'last_name' => 'Adviser']);
    $this->section = Section::create(['school_year_id' => $this->yearId, 'grade_level_id' => $this->grade11, 'track_id' => $this->academic, 'name' => 'HGP 11-A', 'adviser_id' => $adviser]);
    $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Juan', 'last_name' => 'Reyes']);
    $math = DB::table('subjects')->insertGetId(['school_year_id' => $this->yearId, 'level' => 'SHS', 'name' => 'General Mathematics HGP']);
    $this->math = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->section->id, 'subject_id' => $math, 'teacher_id' => $teacher]);
    $this->room = DB::table('rooms')->value('id');
});

function hgpFlags(object $test): array
{
    $flags = $test->getJson("/api/terms/{$test->term->id}/sections/{$test->section->id}/plotter")->assertOk()->json('data.flags');

    return collect($flags)->where('type', 'homeroom_missing')->values()->all();
}

function placeHgpMath(object $test): void
{
    $test->putJson("/api/terms/{$test->term->id}/sections/{$test->section->id}/slots/{$test->blockB}", [
        'section_subject_id' => $test->math->id, 'room_id' => $test->room, 'days' => [2],
    ])->assertOk();
}

describe('the fixed HGP time of each grade (Nov 30, 2026)', function () {
    it('starts with Grade 11 on Monday 7:00 – 8:00 AM, shown on the plotter at that time', function () {
        $times = collect($this->getJson("/api/school-years/{$this->yearId}/homeroom-times")->assertOk()->json('data'));
        expect($times->firstWhere('grade', 11))->toMatchArray(['day' => 1, 'start_time' => '07:00', 'end_time' => '08:00']);

        $patterns = $this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.patterns');
        expect($patterns[0]['homeroom'])->toBe(['day' => 1, 'start_time' => '07:00', 'end_time' => '08:00']);
        // "Add HGP" starts with the adviser as its teacher.
        expect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.section.adviser_id'))->toBe($this->section->adviser_id);
    });

    it('is changed, added and removed by day and time, at most 60 minutes in Senior High', function () {
        $grade11 = collect($this->getJson("/api/school-years/{$this->yearId}/homeroom-times")->json('data'))->firstWhere('grade', 11);
        $this->putJson("/api/homeroom-times/{$grade11['id']}", ['grade_level_id' => $this->grade11, 'day' => 5, 'start_time' => '07:00', 'end_time' => '08:00'])->assertOk();
        $this->putJson("/api/homeroom-times/{$grade11['id']}", ['grade_level_id' => $this->grade11, 'day' => 5, 'start_time' => '07:00', 'end_time' => '08:30'])
            ->assertUnprocessable()->assertJsonValidationErrors(['end_time' => 'at most 60 minutes']);

        $grade12 = DB::table('grade_levels')->where('grade', 12)->value('id');
        $this->master->gradeLevels()->sync([$this->grade11, $grade12]);
        $this->postJson("/api/school-years/{$this->yearId}/homeroom-times", ['grade_level_id' => $grade12, 'day' => 3, 'start_time' => '10:20', 'end_time' => '11:20'])->assertCreated();
        $this->postJson("/api/school-years/{$this->yearId}/homeroom-times", ['grade_level_id' => $grade12, 'day' => 2, 'start_time' => '10:20', 'end_time' => '11:20'])
            ->assertUnprocessable()->assertJsonValidationErrors(['grade_level_id' => 'already has its HGP time']);

        $this->deleteJson("/api/homeroom-times/{$grade11['id']}")->assertOk();
        expect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.patterns.0.homeroom'))->toBeNull();
    });

    it('keeps the Master Teacher to Senior High grades: Junior High HGP times belong to the Chairperson', function () {
        $grade7 = DB::table('grade_levels')->where('grade', 7)->value('id');
        $this->postJson("/api/school-years/{$this->yearId}/homeroom-times", ['grade_level_id' => $grade7, 'day' => 5, 'start_time' => '11:40', 'end_time' => '12:20'])->assertForbidden();
        $grade7Time = DB::table('homeroom_times')->where('school_year_id', $this->yearId)->where('grade_level_id', $grade7)->first();
        expect($grade7Time->day_of_week)->toBe(5)
            ->and(substr($grade7Time->start_time, 0, 5))->toBe('11:40');
    });
});

describe('HGP placed by itself at its fixed time (Dec 1, 2026)', function () {
    it('gives the section HGP (no teacher yet) and puts it on Monday 7:00 – 8:00 AM, once', function () {
        $url = "/api/terms/{$this->term->id}/sections/{$this->section->id}/homeroom";
        $this->postJson($url)->assertOk()->assertJsonPath('placed', ['day' => 1, 'start_time' => '07:00', 'end_time' => '08:00']);

        $entry = DB::table('schedule_entries')->join('section_subjects', 'section_subjects.id', '=', 'schedule_entries.section_subject_id')
            ->join('subjects', 'subjects.id', '=', 'section_subjects.subject_id')
            ->where('schedule_entries.section_id', $this->section->id)->whereRaw("subjects.name ~* 'home\\s*room'")
            ->first(['schedule_entries.*']);
        expect($entry->day_of_week)->toBe(1)
            ->and(substr($entry->start_time, 0, 5))->toBe('07:00')
            ->and(substr($entry->end_time, 0, 5))->toBe('08:00')
            ->and($entry->teacher_id)->toBeNull();

        // Already there: nothing changes.
        $this->postJson($url)->assertOk()->assertJsonPath('placed', null);
        expect(hgpFlags($this))->toBe([]);
    });

    it('says when the grade has no HGP time', function () {
        DB::table('homeroom_times')->where('grade_level_id', $this->grade11)->delete();
        $this->postJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/homeroom")
            ->assertUnprocessable()->assertJsonValidationErrors(['homeroom' => 'no HGP time yet']);
    });
});

describe('HGP in every Senior High section', function () {
    it('flags a section without HGP in red, saying the usual time, and blocks submitting', function () {
        placeHgpMath($this);

        $flags = hgpFlags($this);
        expect($flags)->toHaveCount(1)
            ->and($flags[0]['severity'])->toBe('red')
            ->and($flags[0]['message'])->toContain('Schedule Plotter')
            ->and($flags[0]['message'])->toContain('Monday 7:00 AM – 8:00 AM');

        $this->postJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/submit")
            ->assertUnprocessable()->assertJsonPath('code', 'flags_to_fix');
    });

    it('asks to place HGP once it is in Teacher Loading, and is gone once placed', function () {
        placeHgpMath($this);
        $hgp = DB::table('subjects')->where('school_year_id', $this->yearId)->whereRaw("name ~* 'home\\s*room'")->value('id');
        $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Hope', 'last_name' => 'Guidance']);
        $loading = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->section->id, 'subject_id' => $hgp, 'teacher_id' => $teacher]);

        expect(hgpFlags($this)[0]['message'])->toContain('is not on the schedule yet');

        $this->putJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/slots/{$this->blockA}", [
            'section_subject_id' => $loading->id, 'room_id' => $this->room, 'days' => [1], 'homeroom_hour' => 'last',
        ])->assertOk();

        expect(hgpFlags($this))->toBe([]);
    });

    it('flags a TechPro section without HGP too: HGP is required in all of Senior High', function () {
        $this->section->update(['track_id' => $this->techPro]);
        placeHgpMath($this);

        expect(hgpFlags($this))->toHaveCount(1)
            ->and(hgpFlags($this)[0]['message'])->toContain('Senior High sections need Homeroom Guidance');
    });

    it('does not ask Junior High sections for it here', function () {
        $jhs = Section::where('school_year_id', $this->yearId)->whereHas('gradeLevel', fn ($query) => $query->where('level', 'JHS'))->first();
        $this->actingAs(User::factory()->create()->assignRole('super_admin'));
        $flags = $this->getJson("/api/terms/{$this->term->id}/sections/{$jhs->id}/plotter")->assertOk()->json('data.flags');

        expect(collect($flags)->where('type', 'homeroom_missing')->all())->toBe([]);
    });
});
