<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Empties the school's records so a fresh set can be imported: sections, teachers, subjects,
 * rooms and buildings, bell schedules, teacher loading, schedules, approvals and the audit log.
 *
 * Kept: accounts and their roles and grade levels, Grades 7 to 12, school years and terms,
 * the school profile and logos, report settings and signatories, and the short lists the
 * forms offer (departments, designations, teaching tasks and tracks).
 *
 * --only-admins also deletes every account that is not an Admin (Nov 22, 2026, to start the live
 * site over): their roles, grade levels, sign-in codes, remembered devices and sessions go too.
 * Report Settings (school profile, logos, document settings, signatories) are never touched.
 */
class ClearSchoolData extends Command
{
    protected $signature = 'app:clear-school-data
        {--only-admins : Also delete every account that is not an Admin}
        {--force : Do not ask first}';

    protected $description = 'Delete the school records (sections, teachers, subjects, rooms, schedules...) and keep the accounts and settings';

    /** Children before parents, so the order also reads as what depends on what. */
    public const TABLES = [
        'schedule_flag_acknowledgements',
        'schedule_entries',
        'schedule_reviews',
        'section_subjects',
        'activities',
        'sections',
        'subjects',
        'teacher_tasks',
        'teacher_qualifications',
        'teachers',
        'time_slots',
        'day_patterns',
        'rooms',
        'buildings',
        'audit_logs',
    ];

    public function handle(): int
    {
        $database = DB::connection()->getDatabaseName();
        $counts = collect(self::TABLES)->mapWithKeys(fn (string $table) => [$table => DB::table($table)->count()]);

        $onlyAdmins = (bool) $this->option('only-admins');
        $admins = $this->adminIds();
        if ($onlyAdmins && $admins === []) {
            $this->error('There is no Admin account: nothing was deleted. Make one first with php artisan app:create-admin.');

            return self::FAILURE;
        }
        $otherAccounts = $onlyAdmins ? DB::table('users')->whereNotIn('id', $admins)->count() : 0;

        $this->info("Database: {$database}");
        $rows = $counts->map(fn (int $count, string $table) => [$table, $count])->values()->all();
        if ($onlyAdmins) {
            $rows[] = ['users (not Admin)', $otherAccounts];
            $this->line('Kept: '.count($admins).' Admin account(s): '.DB::table('users')->whereIn('id', $admins)->pluck('email')->implode(', '));
        }
        $this->table(['Table', 'Rows to delete'], $rows);

        if (! $this->option('force') && ! $this->confirm("Delete these rows from {$database}? This cannot be undone.")) {
            $this->line('Nothing was deleted.');

            return self::SUCCESS;
        }

        DB::transaction(function () use ($onlyAdmins, $admins) {
            // Delete in order, so no row is left pointing at one that is gone.
            foreach (self::TABLES as $table) {
                DB::table($table)->delete();
                // New records start from 1 again.
                if (Schema::hasColumn($table, 'id')) {
                    DB::statement("SELECT setval(pg_get_serial_sequence('{$table}', 'id'), 1, false) WHERE pg_get_serial_sequence('{$table}', 'id') IS NOT NULL");
                }
            }

            if ($onlyAdmins) {
                $this->deleteOtherAccounts($admins);
            }
        });

        $this->info($onlyAdmins
            ? 'Done. '.$counts->sum()." rows and {$otherAccounts} account(s) were deleted. The Admin accounts, school years and Report Settings were kept."
            : 'Done. '.$counts->sum().' rows were deleted. Accounts, school years and settings were kept.');

        return self::SUCCESS;
    }

    /**
     * @return list<int>
     */
    private function adminIds(): array
    {
        return DB::table('model_has_roles')
            ->join('roles', 'roles.id', '=', 'model_has_roles.role_id')
            ->where('roles.name', 'super_admin')
            ->where('model_has_roles.model_type', User::class)
            ->pluck('model_has_roles.model_id')
            ->map(fn ($id) => (int) $id)
            ->unique()
            ->values()
            ->all();
    }

    /**
     * Every account but the Admins, with what belongs to it. Sign-in codes, remembered devices and
     * grade levels go with the account (ON DELETE CASCADE); roles and sessions have no foreign key.
     *
     * @param  list<int>  $admins
     */
    private function deleteOtherAccounts(array $admins): void
    {
        $others = DB::table('users')->whereNotIn('id', $admins)->get(['id', 'email']);
        if ($others->isEmpty()) {
            return;
        }

        $ids = $others->pluck('id')->all();
        foreach (['model_has_roles', 'model_has_permissions'] as $table) {
            DB::table($table)->where('model_type', User::class)->whereIn('model_id', $ids)->delete();
        }
        DB::table('sessions')->whereIn('user_id', $ids)->delete();
        DB::table('password_reset_tokens')->whereIn('email', $others->pluck('email')->all())->delete();
        DB::table('users')->whereIn('id', $ids)->delete();
    }
}
