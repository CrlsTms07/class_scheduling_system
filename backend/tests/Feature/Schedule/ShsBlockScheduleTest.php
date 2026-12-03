<?php

use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\ShsScheduleSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Senior High block schedule (team decision, Nov 22, 2026, from the Master Teacher's class program):
 * 120-minute face-to-face blocks, a recess, a lunch and a 90-minute asynchronous session; each
 * subject needs 2 F2F blocks and 90 asynchronous minutes a week (Homeroom: at most 60 minutes).
 */

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->term = SchoolTerm::where('is_active', true)->first();
    $this->yearId = $this->term->school_year_id;
    $this->grade11 = DB::table('grade_levels')->where('grade', 11)->value('id');
    // Start each test with no Senior High bell schedule and none of the seeded Grade 11 subjects.
    DB::table('day_patterns')->where('school_year_id', $this->yearId)->where('level', 'SHS')->delete();

    $this->master = User::factory()->create()->assignRole('master_teacher');
    $this->master->gradeLevels()->sync([$this->grade11]);
    $this->actingAs($this->master);
});

function shsPattern(object $test): int
{
    return DB::table('day_patterns')->insertGetId([
        'school_year_id' => $test->yearId, 'level' => 'SHS', 'shift' => 'AM', 'name' => 'Blocks', 'days' => '{1,2,3,4,5}',
    ]);
}

describe('the ShsScheduleSeeder', function () {
    it('adds the Senior High blocks and the Grade 11 subjects, and adds nothing the second time', function () {
        $this->seed(ShsScheduleSeeder::class);

        $pattern = DB::table('day_patterns')->where('school_year_id', $this->yearId)->where('level', 'SHS')->where('name', 'Monday – Friday')->first();
        $slots = DB::table('time_slots')->where('day_pattern_id', $pattern->id)->orderBy('start_time')->get();

        expect($slots->map(fn ($slot) => substr($slot->start_time, 0, 5).'-'.substr($slot->end_time, 0, 5))->all())
            ->toBe(['06:00-08:00', '08:00-10:00', '10:00-10:20', '10:20-12:20', '12:20-13:20', '13:20-14:50'])
            ->and($slots->where('is_break', true)->pluck('label')->all())->toBe(['BREAK', 'BREAK'])
            ->and($slots->where('is_async', true)->count())->toBe(1)
            ->and($slots->last()->is_async)->toBeTrue()
            ->and($slots->whereNotNull('period_no')->pluck('period_no')->all())->toBe([1, 2, 3, 4])
            ->and(DB::table('subjects')->where('school_year_id', $this->yearId)->where('name', 'General Mathematics')->value('level'))->toBe('SHS')
            ->and(DB::table('subjects')->where('school_year_id', $this->yearId)->where('name', 'Mabisang Komunikasyon')->value('code'))->toBe('MAB-KOM')
            // A name already in the year (like the demo's Homeroom Guidance) is not added again.
            ->and(DB::table('subjects')->where('school_year_id', $this->yearId)->whereRaw('LOWER(name) = ?', ['homeroom guidance'])->count())->toBe(1);

        $slotCount = DB::table('time_slots')->count();
        $subjectCount = DB::table('subjects')->count();
        $this->seed(ShsScheduleSeeder::class);

        expect(DB::table('time_slots')->count())->toBe($slotCount)
            ->and(DB::table('subjects')->count())->toBe($subjectCount);
    });

    it('leaves a Senior High bell schedule that is already there alone', function () {
        $pattern = shsPattern($this);
        DB::table('time_slots')->insert(['day_pattern_id' => $pattern, 'period_no' => 1, 'start_time' => '07:00', 'end_time' => '08:00']);

        $this->seed(ShsScheduleSeeder::class);

        expect(DB::table('day_patterns')->where('school_year_id', $this->yearId)->where('level', 'SHS')->count())->toBe(1)
            ->and(DB::table('time_slots')->where('day_pattern_id', $pattern)->count())->toBe(1);
    });
});

describe('"Use the Senior High blocks" on Class Hours', function () {
    it('fills an empty Senior High bell schedule with the blocks from the config', function () {
        $pattern = shsPattern($this);

        $this->postJson("/api/day-patterns/{$pattern}/slots/preset", ['preset' => 'shs_blocks'])->assertCreated();

        expect(DB::table('time_slots')->where('day_pattern_id', $pattern)->count())->toBe(6)
            ->and(DB::table('time_slots')->where('day_pattern_id', $pattern)->where('is_async', true)->value('start_time'))->toStartWith('13:20');
    });

    it('is for Senior High only', function () {
        $admin = User::factory()->create()->assignRole('super_admin');
        $jhs = DB::table('day_patterns')->insertGetId([
            'school_year_id' => $this->yearId, 'level' => 'JHS', 'shift' => 'AM', 'name' => 'Empty JHS', 'days' => '{1}',
        ]);

        $this->actingAs($admin)->postJson("/api/day-patterns/{$jhs}/slots/preset", ['preset' => 'shs_blocks'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['slots' => 'Senior High bell schedules only']);
    });
});

describe('the weekly minutes of a Senior High subject', function () {
    beforeEach(function () {
        $pattern = shsPattern($this);
        $this->blockA = DB::table('time_slots')->insertGetId(['day_pattern_id' => $pattern, 'period_no' => 1, 'start_time' => '06:00', 'end_time' => '08:00']);
        $this->async = DB::table('time_slots')->insertGetId(['day_pattern_id' => $pattern, 'period_no' => 2, 'start_time' => '13:20', 'end_time' => '14:50', 'is_async' => true]);
        $this->section = Section::create(['school_year_id' => $this->yearId, 'grade_level_id' => $this->grade11, 'name' => 'Block 11-A', 'adviser_id' => DB::table('teachers')->insertGetId(['first_name' => 'Ada', 'last_name' => 'Adviser'])]);
        $subject = DB::table('subjects')->insertGetId(['school_year_id' => $this->yearId, 'level' => 'SHS', 'name' => 'General Mathematics Block']);
        $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Juan', 'last_name' => 'Reyes']);
        $this->loading = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->section->id, 'subject_id' => $subject, 'teacher_id' => $teacher]);
        $this->room = DB::table('rooms')->value('id');
    });

    function placeBlock(object $test, int $slotId, int $day): void
    {
        $test->putJson("/api/terms/{$test->term->id}/sections/{$test->section->id}/slots/{$slotId}", [
            'section_subject_id' => $test->loading->id, 'room_id' => $test->room, 'days' => [$day],
        ])->assertOk();
    }

    function blockFlag(object $test): ?array
    {
        $data = $test->getJson("/api/terms/{$test->term->id}/sections/{$test->section->id}/plotter")->json('data');

        return collect($data['flags'])->firstWhere('type', 'shs_blocks');
    }

    it('no longer counts blocks: a subject twice on one day is the conflict (Dec 4, 2026)', function () {
        placeBlock($this, $this->blockA, 1);
        expect(blockFlag($this))->toBeNull();

        $later = DB::table('time_slots')->insertGetId(['day_pattern_id' => DB::table('time_slots')->where('id', $this->blockA)->value('day_pattern_id'), 'period_no' => 9, 'start_time' => '10:20', 'end_time' => '12:20']);
        placeBlock($this, $later, 1);
        $flag = collect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.flags'))->firstWhere('type', 'subject_twice_a_day');
        expect($flag['severity'])->toBe('red')
            ->and($flag['blocking'])->toBeTrue()
            ->and($flag['message'])->toBe('General Mathematics Block is face to face on Monday 2 times (6:00 AM – 8:00 AM and 10:20 AM – 12:20 PM).');

        // One face-to-face and one asynchronous class on the same day are fine.
        DB::table('schedule_entries')->where('start_time', '10:20')->delete();
        placeBlock($this, $this->async, 1);
        expect(collect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.flags'))->where('type', 'subject_twice_a_day')->all())->toBe([]);
    });

    it('needs every priority subject on the schedule (Dec 4, 2026)', function () {
        $pe = DB::table('subjects')->insertGetId(['school_year_id' => $this->yearId, 'level' => 'SHS', 'grade_level_id' => $this->grade11, 'name' => 'Physical Education 11', 'is_priority' => true]);
        $flags = fn () => collect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.flags'))->where('type', 'priority_missing')->values();
        expect($flags()[0]['message'])->toBe('Physical Education 11 is a priority subject and is not on the schedule yet.')
            ->and($flags()[0]['blocking'])->toBeTrue();

        $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Pia', 'last_name' => 'Coach']);
        $loading = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->section->id, 'subject_id' => $pe, 'teacher_id' => $teacher]);
        $this->putJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/slots/{$this->blockA}", ['section_subject_id' => $loading->id, 'room_id' => $this->room, 'days' => [2]])->assertOk();
        expect($flags()->all())->toBe([]);
    });

    it('is satisfied by 2 blocks on 2 days and the asynchronous session, and shows them apart', function () {
        placeBlock($this, $this->blockA, 1);
        placeBlock($this, $this->blockA, 3);
        placeBlock($this, $this->async, 5);

        expect(blockFlag($this))->toBeNull();

        $loading = collect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.loading'))->first();
        expect($loading['days_placed'])->toBe(2)
            ->and($loading['scheduled_async_minutes'])->toBe(90)
            ->and($loading['target'])->toBe(['sessions' => 2, 'minutes' => 240, 'async_minutes' => 90]);
    });

    it('puts Homeroom Guidance in the second hour of a 120-minute block by default, like the class program (Nov 25, 2026)', function () {
        DB::table('subjects')->where('id', $this->loading->subject_id)->update(['name' => 'Homeroom Guidance']);

        placeBlock($this, $this->blockA, 1);

        $entry = DB::table('schedule_entries')->where('section_subject_id', $this->loading->id)->first();
        expect(substr($entry->start_time, 0, 5))->toBe('07:00')
            ->and(substr($entry->end_time, 0, 5))->toBe('08:00');

        $data = $this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data');
        expect(collect($data['flags'])->whereIn('type', ['minutes_over', 'shs_blocks'])->all())->toBe([])
            ->and($data['loading'][0]['required_minutes'])->toBe(60)
            ->and($data['loading'][0]['scheduled_minutes'])->toBe(60);
    });

    it('puts Homeroom Guidance in the first hour when chosen', function () {
        DB::table('subjects')->where('id', $this->loading->subject_id)->update(['name' => 'Homeroom Guidance']);

        $this->putJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/slots/{$this->blockA}", [
            'section_subject_id' => $this->loading->id, 'room_id' => $this->room, 'days' => [1], 'homeroom_hour' => 'first',
        ])->assertOk();

        $entry = DB::table('schedule_entries')->where('section_subject_id', $this->loading->id)->first();
        expect(substr($entry->start_time, 0, 5))->toBe('06:00')
            ->and(substr($entry->end_time, 0, 5))->toBe('07:00');
    });

    it('prints Homeroom Guidance in its block on the Senior High Class Program', function () {
        DB::table('subjects')->where('id', $this->loading->subject_id)->update(['name' => 'Homeroom Guidance']);
        placeBlock($this, $this->blockA, 1);

        $data = app(\App\Services\ReportService::class)->classProgramData($this->term, $this->section->fresh());
        // Its own row inside the 6:00 – 8:00 block: 7:00 – 8:00 (Dec 2, 2026).
        $rows = collect($data['weekly']['rows']);
        expect($rows->firstWhere('time', '7:00 - 8:00')['cells'][1]['subject'] ?? null)->toBe('Homeroom Guidance')
            ->and($rows->firstWhere('time', '6:00 - 7:00')['cells'][1] ?? null)->toBeNull();
    });

    it('moves a Homeroom class to another block and still takes only 60 minutes there', function () {
        DB::table('subjects')->where('id', $this->loading->subject_id)->update(['name' => 'Homeroom Guidance']);
        placeBlock($this, $this->blockA, 1);

        $this->postJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/slots/{$this->blockA}/move", [
            'from_slot_id' => $this->blockA, 'from_days' => [1], 'days' => [2],
        ])->assertOk();

        // It keeps its part: the second hour of the block, on the new day.
        $entry = DB::table('schedule_entries')->where('section_subject_id', $this->loading->id)->first();
        expect($entry->day_of_week)->toBe(2)
            ->and(substr($entry->start_time, 0, 5))->toBe('07:00')
            ->and(substr($entry->end_time, 0, 5))->toBe('08:00');
    });

    it('follows the official class program: paired subjects share one asynchronous class, Social Science has 4 blocks (Dec 2, 2026)', function () {
        $slots = [];
        foreach ([['08:00', '10:00'], ['10:20', '12:20']] as [$from, $to]) {
            $slots[] = DB::table('time_slots')->insertGetId(['day_pattern_id' => DB::table('time_slots')->where('id', $this->blockA)->value('day_pattern_id'), 'period_no' => count($slots) + 3, 'start_time' => $from, 'end_time' => $to]);
        }
        $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Nora', 'last_name' => 'Dime']);
        $loadingOf = fn (string $name) => SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $this->section->id, 'teacher_id' => $teacher,
            'subject_id' => DB::table('subjects')->where('school_year_id', $this->yearId)->where('name', $name)->value('id')
                ?? DB::table('subjects')->insertGetId(['school_year_id' => $this->yearId, 'level' => 'SHS', 'name' => $name])]);
        $place = fn (SectionSubject $loading, int $slotId, int $day) => $this->putJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/slots/{$slotId}", [
            'section_subject_id' => $loading->id, 'room_id' => $this->room, 'days' => [$day],
        ])->assertOk();

        $english = $loadingOf('Effective Communication');
        $filipino = $loadingOf('Mabisang Komunikasyon');
        $social = $loadingOf('Social Science in Theory and Practice');
        $place($english, $slots[1], 4);
        $place($filipino, $slots[1], 3);
        $place($english, $this->async, 2);
        foreach ([[$slots[0], 2], [$slots[0], 4], [$slots[1], 1], [$slots[1], 5]] as [$slotId, $day]) {
            $place($social, $slotId, $day);
        }

        // Blocks are no longer counted (Dec 4, 2026): no flag for any of them.
        $flags = collect($this->getJson("/api/terms/{$this->term->id}/sections/{$this->section->id}/plotter")->json('data.flags'))->where('type', 'shs_blocks');
        expect($flags->all())->toBe([]);
    });
});

describe('the Senior High AM session (Nov 25, 2026)', function () {
    it('ends face-to-face periods by 12:20 PM, with the BREAK and the asynchronous session after', function () {
        $pattern = shsPattern($this);
        $day = [
            ['is_break' => false, 'label' => null, 'start_time' => '06:00', 'end_time' => '08:00'],
            ['is_break' => false, 'label' => null, 'start_time' => '08:00', 'end_time' => '10:00'],
            ['is_break' => true, 'label' => 'BREAK', 'start_time' => '10:00', 'end_time' => '10:20'],
            ['is_break' => false, 'label' => null, 'start_time' => '10:20', 'end_time' => '12:20'],
            ['is_break' => true, 'label' => 'BREAK', 'start_time' => '12:20', 'end_time' => '13:20'],
            ['is_break' => false, 'is_async' => true, 'label' => 'Asynchronous session', 'start_time' => '13:20', 'end_time' => '14:50'],
        ];
        $this->postJson("/api/day-patterns/{$pattern}/slots/preset", ['slots' => $day])->assertCreated();

        $late = $day;
        $late[3]['end_time'] = '12:40';
        $late[4]['start_time'] = '12:40';
        $this->postJson("/api/day-patterns/{$pattern}/slots/preset", ['slots' => $late])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['slots' => 'end by 12:20 PM']);

        $patterns = collect($this->getJson("/api/school-years/{$this->yearId}/day-patterns")->json('data'))->keyBy('id');
        expect($patterns[$pattern]['face_to_face_until'])->toBe('12:20');
    });

    it('refuses a class time typed while plotting that runs past 12:20 PM', function () {
        shsPattern($this);
        $section = Section::create(['school_year_id' => $this->yearId, 'grade_level_id' => $this->grade11, 'name' => 'Typed 11', 'shift' => 'AM']);

        $this->postJson("/api/terms/{$this->term->id}/sections/{$section->id}/periods", ['days' => [1], 'start_time' => '11:30', 'end_time' => '12:40'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['end_time' => 'end by 12:20 PM']);
    });
});
