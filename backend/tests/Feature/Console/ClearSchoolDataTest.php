<?php

use App\Console\Commands\ClearSchoolData;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

beforeEach(function () {
    $this->seed(DatabaseSeeder::class);
});

it('empties the school records and keeps accounts, school years and settings', function () {
    $users = User::count();
    $terms = DB::table('school_terms')->count();
    expect(DB::table('sections')->count())->toBeGreaterThan(0)
        ->and(DB::table('teachers')->count())->toBeGreaterThan(0);

    $this->artisan('app:clear-school-data', ['--force' => true])->assertSuccessful();

    foreach (ClearSchoolData::TABLES as $table) {
        expect(DB::table($table)->count())->toBe(0, "{$table} should be empty");
    }
    expect(User::count())->toBe($users)
        ->and(DB::table('school_terms')->count())->toBe($terms)
        ->and(DB::table('grade_levels')->count())->toBe(6)
        ->and(DB::table('school_profile')->count())->toBeGreaterThan(0);
});

it('asks first, and deletes nothing when the answer is no', function () {
    $sections = DB::table('sections')->count();

    $this->artisan('app:clear-school-data')
        ->expectsConfirmation('Delete these rows from '.DB::connection()->getDatabaseName().'? This cannot be undone.', 'no')
        ->assertSuccessful();

    expect(DB::table('sections')->count())->toBe($sections);
});

describe('--only-admins (to start the live site over, Nov 22, 2026)', function () {
    it('keeps only the Admin accounts and leaves Report Settings and school years as they are', function () {
        $admin = User::factory()->create(['email' => 'keep.admin@deped.gov.ph'])->assignRole('super_admin');
        $chair = User::factory()->create()->assignRole('glc');
        $chair->gradeLevels()->sync([DB::table('grade_levels')->where('grade', 7)->value('id')]);
        DB::table('sessions')->insert(['id' => 'chair-session', 'user_id' => $chair->id, 'payload' => '', 'last_activity' => time()]);

        $term = DB::table('school_terms')->value('id');
        DB::table('report_signatories')->insert(['term_id' => $term, 'label' => 'Approved by', 'name' => 'PSDS Name', 'sort_order' => 9]);
        $settings = ['school_profile', 'school_logos', 'report_settings', 'report_signatories', 'school_years', 'school_terms'];
        $before = collect($settings)->mapWithKeys(fn ($table) => [$table => DB::table($table)->get()->toJson()]);

        $this->artisan('app:clear-school-data', ['--only-admins' => true, '--force' => true])->assertSuccessful();

        $left = User::all();
        expect($left->every(fn (User $user) => $user->hasRole('super_admin')))->toBeTrue()
            ->and($left->pluck('email'))->toContain('keep.admin@deped.gov.ph')
            ->and(User::find($chair->id))->toBeNull()
            ->and(DB::table('user_grade_levels')->where('user_id', $chair->id)->count())->toBe(0)
            ->and(DB::table('model_has_roles')->where('model_id', $chair->id)->count())->toBe(0)
            ->and(DB::table('sessions')->where('id', 'chair-session')->count())->toBe(0)
            ->and(DB::table('teachers')->count())->toBe(0);
        foreach ($settings as $table) {
            expect(DB::table($table)->get()->toJson())->toBe($before[$table], "{$table} must not change");
        }
        expect($admin->fresh())->not->toBeNull();
    });

    it('deletes nothing when there is no Admin account', function () {
        DB::table('model_has_roles')->whereIn('role_id', DB::table('roles')->where('name', 'super_admin')->pluck('id'))->delete();
        $users = User::count();

        $this->artisan('app:clear-school-data', ['--only-admins' => true, '--force' => true])->assertFailed();

        expect(User::count())->toBe($users)
            ->and(DB::table('sections')->count())->toBeGreaterThan(0);
    });
});
