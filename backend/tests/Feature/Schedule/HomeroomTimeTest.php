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

describe('HGP in every Senior High section', function () {
    it('flags a section without HGP in red, saying the usual time, and blocks submitting', function () {
        placeHgpMath($this);

        $flags = hgpFlags($this);
        expect($flags)->toHaveCount(1)
            ->and($flags[0]['severity'])->toBe('red')
            ->and($flags[0]['message'])->toContain('Schedule Plotter')
            ->and($flags[0]['message'])->toContain('Homeroom Guidance');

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

describe('an asynchronous class time typed in step 2 (Dec 2, 2026)', function () {
    it('uses the asynchronous session of a Senior High section, and refuses the same time as a face-to-face class', function () {
        $url = "/api/terms/{$this->term->id}/sections/{$this->section->id}/periods";
        $slots = $this->postJson($url, ['days' => [1], 'start_time' => '13:20', 'end_time' => '14:50', 'is_async' => true])->assertOk()->json('data.slots');
        expect($slots['1'])->toBe($this->async);

        $this->postJson($url, ['days' => [1], 'start_time' => '13:20', 'end_time' => '14:50'])->assertUnprocessable();
    });
});
