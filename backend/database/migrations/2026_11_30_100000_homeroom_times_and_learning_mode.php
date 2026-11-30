<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Team decisions, Nov 30, 2026:
 * - HGP has a fixed day and time per grade (homeroom_times), set with a day and a time (no blocks):
 *   Grades 7 and 9 Friday 11:40 AM – 12:20 PM, Grade 11 Monday 7:00 – 8:00 AM by default; others are
 *   added, changed or removed. It replaces the usual HGP time of each bell schedule.
 * - Students are not part of the system: their table and data are removed.
 * - A subject has a mode of learning: face to face, asynchronous or both.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
CREATE TABLE homeroom_times (
    id              SERIAL PRIMARY KEY,
    school_year_id  INT NOT NULL REFERENCES school_years(id) ON DELETE CASCADE,
    grade_level_id  SMALLINT NOT NULL REFERENCES grade_levels(id) ON DELETE RESTRICT,
    day_of_week     SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 5),
    start_time      TIME NOT NULL,
    end_time        TIME NOT NULL CHECK (end_time > start_time),
    UNIQUE (school_year_id, grade_level_id)
);

ALTER TABLE day_patterns DROP CONSTRAINT IF EXISTS day_patterns_homeroom_check;
ALTER TABLE day_patterns DROP COLUMN IF EXISTS homeroom_day;
ALTER TABLE day_patterns DROP COLUMN IF EXISTS homeroom_start;
ALTER TABLE day_patterns DROP COLUMN IF EXISTS homeroom_end;

DROP TABLE IF EXISTS students;

ALTER TABLE subjects ADD COLUMN learning_mode VARCHAR(5) NOT NULL DEFAULT 'F2F'
    CHECK (learning_mode IN ('F2F', 'ASYNC', 'BOTH'));
SQL);

        // The fixed HGP times for the school years already there.
        foreach (DB::table('school_years')->pluck('id') as $yearId) {
            app(\App\Services\HomeroomTimeService::class)->addDefaults((int) $yearId);
        }
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
ALTER TABLE subjects DROP COLUMN IF EXISTS learning_mode;
DROP TABLE IF EXISTS homeroom_times;
ALTER TABLE day_patterns ADD COLUMN homeroom_day SMALLINT, ADD COLUMN homeroom_start TIME, ADD COLUMN homeroom_end TIME;
SQL);
    }
};
