<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Class times are free (team decision, Dec 2, 2026): sections of one session may keep their own class
 * hours, so class hours of a bell schedule may overlap. Real clashes stay blocked by the exclusion
 * constraints on schedule_entries (teacher, room and section); a time cutting into a BREAK is refused
 * by the app.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE time_slots DROP CONSTRAINT IF EXISTS time_slots_day_pattern_id_timerange_excl');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE time_slots ADD CONSTRAINT time_slots_day_pattern_id_timerange_excl EXCLUDE USING gist (day_pattern_id WITH =, timerange(start_time, end_time) WITH &&)');
    }
};
