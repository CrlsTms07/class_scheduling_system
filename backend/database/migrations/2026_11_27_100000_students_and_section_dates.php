<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Students of each section (team decision, Nov 27, 2026): the basic details only (RA 10173, most are
 * minors): LRN, name, birthdate (the age is worked out), sex and one contact person. A section's
 * "No. of students" is the count of its students, so the typed class_size goes. Sections also keep
 * the date they were registered (sections made before this date have none).
 *
 * school_year_id is the section's school year, kept here so one LRN is in only one section a year.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
CREATE TABLE students (
    id                   BIGSERIAL PRIMARY KEY,
    section_id           INT NOT NULL REFERENCES sections(id) ON DELETE RESTRICT,
    school_year_id       INT NOT NULL REFERENCES school_years(id) ON DELETE RESTRICT,
    lrn                  CHAR(12) NOT NULL CHECK (lrn ~ '^[0-9]{12}$'),
    first_name           VARCHAR(80) NOT NULL,
    middle_name          VARCHAR(80),
    last_name            VARCHAR(80) NOT NULL,
    birthdate            DATE NOT NULL,
    sex                  CHAR(1) NOT NULL CHECK (sex IN ('M', 'F')),
    contact_name         VARCHAR(160) NOT NULL,
    contact_relationship VARCHAR(40) NOT NULL,
    contact_phone        VARCHAR(13) NOT NULL,
    created_at           TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at           TIMESTAMP(0) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (school_year_id, lrn)
);
CREATE INDEX students_section_idx ON students (section_id);

ALTER TABLE sections ADD COLUMN created_at TIMESTAMP(0);
ALTER TABLE sections ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE sections DROP COLUMN class_size;
SQL);
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
DROP TABLE IF EXISTS students;
ALTER TABLE sections DROP COLUMN IF EXISTS created_at;
ALTER TABLE sections ADD COLUMN class_size SMALLINT CHECK (class_size >= 0);
SQL);
    }
};
