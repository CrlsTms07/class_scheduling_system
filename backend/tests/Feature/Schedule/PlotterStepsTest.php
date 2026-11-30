<?php

use App\Models\SchoolTerm;
use App\Models\Section;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

/*
 * The Schedule Plotter in three steps (team decision, Nov 29, 2026): 1 the section, 2 its subjects on
 * the periods (no teacher yet), 3 their teachers. A class without a teacher is flagged, so the
 * schedule cannot be submitted until step 3 is done; a teacher who would clash is refused.
 */

beforeEach(function () {
    $this->withHeader('Referer', 'http://localhost:5173');
    $this->seed(DatabaseSeeder::class);
    $this->term = SchoolTerm::where('is_active', true)->first();
    $this->actingAs(User::where('email', 'glc@deped.gov.ph')->first());
    $this->section = Section::where('name', 'Sample B')->first();
    $this->subject = DB::table('subjects')->where('school_year_id', $this->term->school_year_id)->where('name', 'Filipino')->first();
    $this->slot = DB::table('time_slots')
        ->join('day_patterns', 'day_patterns.id', '=', 'time_slots.day_pattern_id')
        ->where('day_patterns.school_year_id', $this->term->school_year_id)->where('day_patterns.level', 'JHS')->where('day_patterns.name', 'Monday – Thursday')
        ->where('time_slots.is_break', false)->orderBy('time_slots.start_time')->select('time_slots.*')->first();
    DB::table('section_subjects')->where('term_id', $this->term->id)->where('section_id', $this->section->id)->where('subject_id', $this->subject->id)->delete();
});

function stepsUrl(object $test, string $path = ''): string
{
    return "/api/terms/{$test->term->id}/sections/{$test->section->id}{$path}";
}

/** Step 2: the subject goes to the section without a teacher and onto Monday's first period. */
function placeWithoutTeacher(object $test): int
{
    $test->putJson(stepsUrl($test, "/loading/{$test->subject->id}"), ['teacher_id' => null])->assertOk();
    $loading = DB::table('section_subjects')->where('term_id', $test->term->id)->where('section_id', $test->section->id)->where('subject_id', $test->subject->id)->first();
    expect($loading->teacher_id)->toBeNull();

    $test->putJson(stepsUrl($test, "/slots/{$test->slot->id}"), ['section_subject_id' => $loading->id, 'room_id' => $test->section->home_room_id, 'days' => [1]])->assertOk();

    return $loading->id;
}

it('places a subject without a teacher in step 2, flagged until its teacher is chosen', function () {
    $loadingId = placeWithoutTeacher($this);

    $entry = DB::table('schedule_entries')->where('section_subject_id', $loadingId)->first();
    expect($entry->teacher_id)->toBeNull();

    $data = $this->getJson(stepsUrl($this, '/plotter'))->assertOk()->json('data');
    $flag = collect($data['flags'])->firstWhere('type', 'no_teacher');
    expect($flag['severity'])->toBe('red')
        ->and($flag['message'])->toContain('step 3')
        ->and(collect($data['loading'])->firstWhere('id', $loadingId)['teacher'])->toBeNull();

    $this->postJson(stepsUrl($this, '/submit'))->assertUnprocessable()->assertJsonPath('code', 'flags_to_fix');
});

it('gives the classes their teacher in step 3, and the flag goes', function () {
    $loadingId = placeWithoutTeacher($this);
    $teacher = DB::table('teachers')->insertGetId(['first_name' => 'Step', 'last_name' => 'Three', 'department_id' => DB::table('departments')->value('id')]);

    $this->putJson(stepsUrl($this, "/loading/{$this->subject->id}"), ['teacher_id' => $teacher])->assertOk();

    expect(DB::table('schedule_entries')->where('section_subject_id', $loadingId)->value('teacher_id'))->toBe($teacher);
    $flags = $this->getJson(stepsUrl($this, '/plotter'))->json('data.flags');
    expect(collect($flags)->where('type', 'no_teacher')->all())->toBe([]);
});

it('refuses a teacher in step 3 who already teaches another section at that time', function () {
    placeWithoutTeacher($this);
    $busy = DB::table('teachers')->insertGetId(['first_name' => 'Busy', 'last_name' => 'Teacher', 'department_id' => DB::table('departments')->value('id')]);

    // The busy teacher has a class in Sample A at the same time.
    $other = Section::where('name', 'Sample A')->first();
    $otherSubject = DB::table('subjects')->where('school_year_id', $this->term->school_year_id)->where('name', 'Values Education')->value('id');
    DB::table('section_subjects')->where('term_id', $this->term->id)->where('section_id', $other->id)->where('subject_id', $otherSubject)->delete();
    $this->putJson("/api/terms/{$this->term->id}/sections/{$other->id}/loading/{$otherSubject}", ['teacher_id' => $busy])->assertOk();
    $otherLoading = DB::table('section_subjects')->where('term_id', $this->term->id)->where('section_id', $other->id)->where('subject_id', $otherSubject)->value('id');
    DB::table('schedule_entries')->where('section_id', $other->id)->where('day_of_week', 1)->where('start_time', $this->slot->start_time)->delete();
    $this->putJson("/api/terms/{$this->term->id}/sections/{$other->id}/slots/{$this->slot->id}", ['section_subject_id' => $otherLoading, 'room_id' => $other->home_room_id, 'days' => [1]])->assertOk();

    $this->putJson(stepsUrl($this, "/loading/{$this->subject->id}"), ['teacher_id' => $busy])
        ->assertUnprocessable()->assertJsonValidationErrors(['teacher_id']);
    expect(DB::table('section_subjects')->where('section_id', $this->section->id)->where('subject_id', $this->subject->id)->value('teacher_id'))->toBeNull();
});

it('still refuses a class without a teacher in a room another section uses at that time', function () {
    placeWithoutTeacher($this);

    // Sample A at the same period, in Sample B's room.
    $other = Section::where('name', 'Sample A')->first();
    $subject = DB::table('subjects')->where('school_year_id', $this->term->school_year_id)->where('name', 'Enhanced Science')->value('id');
    DB::table('schedule_entries')->where('section_id', $other->id)->where('day_of_week', 1)->where('start_time', $this->slot->start_time)->delete();
    DB::table('section_subjects')->where('term_id', $this->term->id)->where('section_id', $other->id)->where('subject_id', $subject)->delete();
    $this->putJson("/api/terms/{$this->term->id}/sections/{$other->id}/loading/{$subject}", ['teacher_id' => null])->assertOk();
    $loading = DB::table('section_subjects')->where('term_id', $this->term->id)->where('section_id', $other->id)->where('subject_id', $subject)->value('id');

    $this->putJson("/api/terms/{$this->term->id}/sections/{$other->id}/slots/{$this->slot->id}", ['section_subject_id' => $loading, 'room_id' => $this->section->home_room_id, 'days' => [1]])
        ->assertStatus(422);
});
