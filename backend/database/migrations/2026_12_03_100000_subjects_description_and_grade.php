<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Subjects (team decisions, Dec 3, 2026): the code becomes an optional description (like "Core 11" or
 * "Effective Communication 11", longer than a code), and a name is entered once per grade level of a
 * school year, whatever its track or term. Duplicates already there stop the migration and are listed,
 * so nothing is deleted without a person deciding.
 */
return new class extends Migration
{
    public function up(): void
    {
        $repeats = DB::select("SELECT sy.name AS school_year, COALESCE(g.grade::text, 'no grade') AS grade, MIN(s.name) AS name, COUNT(*) AS total
            FROM subjects s JOIN school_years sy ON sy.id = s.school_year_id LEFT JOIN grade_levels g ON g.id = s.grade_level_id
            GROUP BY sy.name, g.grade, s.school_year_id, COALESCE(s.level::text, ''), COALESCE(s.grade_level_id, 0), LOWER(TRIM(s.name)) HAVING COUNT(*) > 1");
        if ($repeats !== []) {
            $list = implode('; ', array_map(fn ($row) => "{$row->name} (S.Y. {$row->school_year}, grade {$row->grade}, {$row->total} times)", $repeats));
            throw new RuntimeException("These subjects are entered more than once. Rename or delete the extra ones on the Subjects page, then migrate again: {$list}");
        }

        DB::statement('ALTER TABLE subjects ALTER COLUMN code TYPE VARCHAR(100)');
        DB::statement('DROP INDEX IF EXISTS subjects_unique_no_level');
        DB::statement('DROP INDEX IF EXISTS subjects_unique');
        DB::statement('CREATE UNIQUE INDEX subjects_unique ON subjects (school_year_id, level, COALESCE(grade_level_id, 0), LOWER(TRIM(name))) WHERE level IS NOT NULL');
        DB::statement('CREATE UNIQUE INDEX subjects_unique_no_level ON subjects (school_year_id, COALESCE(grade_level_id, 0), LOWER(TRIM(name))) WHERE level IS NULL');
    }

    public function down(): void
    {
        DB::statement('DROP INDEX IF EXISTS subjects_unique_no_level');
        DB::statement('DROP INDEX IF EXISTS subjects_unique');
        DB::statement('CREATE UNIQUE INDEX subjects_unique ON subjects (school_year_id, level, COALESCE(grade_level_id, 0), COALESCE(track_id, 0), COALESCE(term_no, 0), name) WHERE level IS NOT NULL');
        DB::statement('CREATE UNIQUE INDEX subjects_unique_no_level ON subjects (school_year_id, COALESCE(grade_level_id, 0), COALESCE(track_id, 0), COALESCE(term_no, 0), name) WHERE level IS NULL');
    }
};
