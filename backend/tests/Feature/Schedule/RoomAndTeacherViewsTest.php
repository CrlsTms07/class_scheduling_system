<?php

use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\SectionSubject;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->term = SchoolTerm::where('is_active', true)->first();
    $this->sectionA = Section::where('name', 'Sample A')->first();
    $this->glc = User::where('email', 'glc@deped.gov.ph')->first();
});

describe('a section in a room', function () {
    it('puts a section in a room from the room card, and takes it out', function () {
        $this->actingAs($this->glc);
        // Another room of the same building: a Junior High section may not take a Senior High room.
        $building = DB::table('rooms')->where('id', $this->sectionA->home_room_id)->value('building_id');
        $room = DB::table('rooms')->where('building_id', $building)->whereNotIn('id', DB::table('sections')->whereNotNull('home_room_id')->pluck('home_room_id'))->value('id')
            ?? DB::table('rooms')->insertGetId(['building_id' => $building, 'room_number' => 'Empty-1']);

        // A section is in one room only (Dec 3, 2026): it leaves its room first.
        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => $room])
            ->assertUnprocessable()->assertJsonValidationErrors(['room_id' => 'is already in']);
        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => null])->assertOk();
        expect($this->sectionA->fresh()->home_room_id)->toBeNull();

        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => $room])->assertOk()->assertJsonPath('message', fn ($text) => str_contains($text, 'now uses'));
        expect($this->sectionA->fresh()->home_room_id)->toBe($room);
    });

    it('holds 2 sections at most: one AM and one PM section in Junior High (Dec 3, 2026)', function () {
        $this->actingAs($this->glc);
        $room = DB::table('rooms')->insertGetId(['building_id' => DB::table('rooms')->where('id', $this->sectionA->home_room_id)->value('building_id'), 'room_number' => 'R-2X']);
        $grade = $this->sectionA->grade_level_id;
        $make = fn (string $name, string $shift) => Section::create(['school_year_id' => $this->sectionA->school_year_id, 'grade_level_id' => $grade, 'name' => $name, 'shift' => $shift]);
        [$am, $am2, $pm, $pm2] = [$make('Room AM', 'AM'), $make('Room AM 2', 'AM'), $make('Room PM', 'PM'), $make('Room PM 2', 'PM')];

        $this->putJson("/api/sections/{$am->id}/room", ['room_id' => $room])->assertOk();
        $this->putJson("/api/sections/{$am2->id}/room", ['room_id' => $room])
            ->assertUnprocessable()->assertJsonValidationErrors(['room_id' => 'already has an AM Session section (Grade 7 – Room AM). A room holds one AM Session and one PM Session section.']);
        $this->putJson("/api/sections/{$pm->id}/room", ['room_id' => $room])->assertOk();
        $this->putJson("/api/sections/{$pm2->id}/room", ['room_id' => $room])
            ->assertUnprocessable()->assertJsonValidationErrors(['room_id' => 'already has 2 sections']);
    });

    it('is for the sections of the user only', function () {
        $master = User::factory()->create()->assignRole('master_teacher');
        $master->gradeLevels()->sync(DB::table('grade_levels')->where('grade', 11)->pluck('id'));
        $this->actingAs($master);

        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => null])->assertForbidden();
    });
});

describe('a teacher\'s classes', function () {
    it('lists each section and subject, with the day, time and room of every class', function () {
        $this->actingAs($this->glc);
        $loading = SectionSubject::where('section_id', $this->sectionA->id)->whereNotNull('teacher_id')->first();
        foreach ([1, 3] as $day) {
            DB::table('schedule_entries')->insert([
                'term_id' => $this->term->id, 'section_id' => $this->sectionA->id, 'section_subject_id' => $loading->id,
                'teacher_id' => $loading->teacher_id, 'room_id' => $this->sectionA->home_room_id, 'day_of_week' => $day,
                'start_time' => '07:15', 'end_time' => '08:00', 'created_by' => $this->glc->id,
            ]);
        }

        $data = $this->getJson("/api/terms/{$this->term->id}/teachers/{$loading->teacher_id}/schedule")->assertOk()->json('data');

        expect($data['classes'])->toHaveCount(1)
            ->and($data['classes'][0]['section'])->toBe('Grade 7 – Sample A')
            ->and($data['classes'][0]['meetings'])->toHaveCount(2)
            ->and($data['classes'][0]['meetings'][1])->toMatchArray(['day' => 3, 'start_time' => '07:15', 'end_time' => '08:00', 'minutes' => 45])
            ->and($data['minutes_per_week'])->toBe(90);
    });
});

describe('room in-charge (Dec 3, 2026)', function () {
    it('names the advisers of the room\'s sections until teachers are chosen for it', function () {
        $admin = User::where('email', 'admin@deped.gov.ph')->first();
        $this->actingAs($admin);
        $room = DB::table('rooms')->where('id', $this->sectionA->home_room_id)->first();
        $adviser = \App\Models\Teacher::find($this->sectionA->adviser_id);
        $inCharge = fn () => collect($this->getJson('/api/buildings')->assertOk()->json('data'))->flatMap(fn ($building) => $building['rooms'])->firstWhere('id', $room->id)['in_charge'];

        expect($inCharge())->toContain($adviser->printedName());

        $manager = DB::table('teachers')->insertGetId(['first_name' => 'Lara', 'last_name' => 'Manager']);
        $this->putJson("/api/rooms/{$room->id}", ['room_number' => $room->room_number, 'is_active' => true, 'in_charge_id' => $manager, 'in_charge_2_id' => $manager])
            ->assertUnprocessable()->assertJsonValidationErrors(['in_charge_2_id']);
        $this->putJson("/api/rooms/{$room->id}", ['room_number' => $room->room_number, 'is_active' => true, 'in_charge_id' => $manager])->assertOk();
        expect($inCharge())->toBe('Lara Manager');
    });
});

describe('laboratories (Dec 4, 2026)', function () {
    it('are no section\'s classroom, and any section can use one for a class at another time', function () {
        $this->actingAs($this->glc);
        $building = DB::table('rooms')->where('id', $this->sectionA->home_room_id)->value('building_id');
        $lab = DB::table('rooms')->insertGetId(['building_id' => $building, 'room_number' => 'Lab-1', 'room_name' => 'Computer Laboratory', 'is_lab' => true]);
        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => null])->assertOk();

        $this->putJson("/api/sections/{$this->sectionA->id}/room", ['room_id' => $lab])
            ->assertUnprocessable()->assertJsonValidationErrors(['room_id' => 'is a laboratory']);
        $rooms = $this->getJson("/api/terms/{$this->term->id}/sections/{$this->sectionA->id}/plotter")->json('data.rooms');
        expect(collect($rooms)->firstWhere('id', $lab)['is_lab'])->toBeTrue();
    });
});

describe('checking a time while Add Schedule is filled in (Dec 4, 2026)', function () {
    it('says the same teacher or room in another section at that time, and saves nothing', function () {
        $this->actingAs($this->glc);
        $sectionB = Section::where('name', 'Sample B')->first();
        $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Busy', 'last_name' => 'Teacher']);
        $subject = DB::table('subjects')->insertGetId(['school_year_id' => $sectionB->school_year_id, 'level' => 'JHS', 'name' => 'Busy Subject']);
        $loading = SectionSubject::create(['term_id' => $this->term->id, 'section_id' => $sectionB->id, 'subject_id' => $subject, 'teacher_id' => $teacher]);
        $other = \App\Models\ScheduleEntry::create(['term_id' => $this->term->id, 'section_id' => $sectionB->id, 'section_subject_id' => $loading->id, 'teacher_id' => $teacher, 'day_of_week' => 3, 'start_time' => '09:00', 'end_time' => '10:00', 'created_by' => $this->glc->id]);
        $count = \App\Models\ScheduleEntry::count();
        $url = "/api/terms/{$this->term->id}/sections/{$this->sectionA->id}/check-time";
        $query = ['days' => [$other->day_of_week], 'start_time' => substr($other->start_time, 0, 5), 'end_time' => substr($other->end_time, 0, 5), 'teacher_id' => $other->teacher_id];

        $conflicts = $this->getJson($url.'?'.http_build_query($query))->assertOk()->json('data');
        expect($conflicts[0]['type'])->toBe('teacher')
            ->and($conflicts[0]['message'])->toContain('is teaching')
            ->and(\App\Models\ScheduleEntry::count())->toBe($count);

        $free = [...$query, 'days' => [$other->day_of_week === 5 ? 4 : 5]];
        $busyThen = \App\Models\ScheduleEntry::where('term_id', $this->term->id)->where('teacher_id', $other->teacher_id)->where('day_of_week', $free['days'][0])->where('start_time', '<', $other->end_time)->where('end_time', '>', $other->start_time)->where('section_id', '<>', $this->sectionA->id)->exists();
        if (! $busyThen) {
            expect($this->getJson($url.'?'.http_build_query($free))->json('data'))->toBe([]);
        }
    });

    it('sends the session hours of the section\'s level for the teacher check', function () {
        $this->actingAs($this->glc);
        $windows = $this->getJson("/api/terms/{$this->term->id}/sections/{$this->sectionA->id}/plotter")->json('data.shift_windows');
        expect($windows['AM']['from'])->toBe('06:00');
    });
});
