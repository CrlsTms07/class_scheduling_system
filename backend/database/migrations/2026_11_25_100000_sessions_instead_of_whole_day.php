<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Sections and bell schedules have sessions, not a whole day (team decision, Nov 25, 2026): Junior
 * High has an AM and a PM session, Senior High an AM, a PM and a Mid-Shift. Teachers may still be
 * Whole day (they can teach in both sessions), so their shift is left as it is.
 *
 * A Whole-day section becomes an AM-session one. A Whole-day bell schedule becomes an AM one, or a PM
 * one when the AM session of that year and department already has its days; nothing is deleted.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::transaction(function () {
            DB::table('sections')->where('shift', 'WHOLE_DAY')->update(['shift' => 'AM']);
            // A new section starts in the AM session (teachers keep their Whole day default).
            DB::statement("ALTER TABLE sections ALTER COLUMN shift SET DEFAULT 'AM'");

            $patterns = DB::table('day_patterns')->where('shift', 'WHOLE_DAY')->orderBy('id')->get();
            foreach ($patterns as $pattern) {
                foreach (['AM', 'PM'] as $session) {
                    $taken = DB::table('day_patterns')
                        ->where('school_year_id', $pattern->school_year_id)
                        ->where('level', $pattern->level)
                        ->where('shift', $session)
                        // Its days or its name already used there (the name is unique per session).
                        ->where(fn ($query) => $query->whereRaw('days && ?::smallint[]', [$pattern->days])->orWhere('name', $pattern->name))
                        ->exists();
                    if (! $taken) {
                        DB::table('day_patterns')->where('id', $pattern->id)->update(['shift' => $session]);
                        break;
                    }
                }
            }
        });
    }

    public function down(): void
    {
        // Which records were Whole day is not kept, so only the default goes back.
        DB::statement("ALTER TABLE sections ALTER COLUMN shift SET DEFAULT 'WHOLE_DAY'");
    }
};
