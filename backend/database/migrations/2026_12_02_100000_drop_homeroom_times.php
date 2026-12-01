<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * HGP is a subject again (team decision, Dec 2, 2026): it is added on the Subjects page and placed
 * in step 2 of the Schedule Plotter like any subject, so the fixed HGP times per grade are gone.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('DROP TABLE IF EXISTS homeroom_times');
    }

    public function down(): void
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
SQL);
    }
};
