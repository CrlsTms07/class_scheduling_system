<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * A teacher's load is the number of classes (team decision, Dec 3, 2026): each subject of a section is 1,
 * so 3 sections of UCSP and 2 of Philosophy are 5. An advisory no longer counts. The columns stay the
 * same; adviser_credit is still there for the record, and loads is the number of classes.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
CREATE OR REPLACE VIEW teacher_load AS
SELECT t.id AS teacher_id, ss.term_id,
       COUNT(ss.id)                  AS subject_count,
       t.max_subjects,
       COUNT(ss.id) > t.max_subjects AS is_overloaded,
       adv.credit                    AS adviser_credit,
       COUNT(ss.id)                  AS loads
FROM teachers t
JOIN section_subjects ss ON ss.teacher_id = t.id
JOIN school_terms st ON st.id = ss.term_id
CROSS JOIN LATERAL (
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM sections s WHERE s.adviser_id = t.id AND s.school_year_id = st.school_year_id
    ) THEN 1 ELSE 0 END AS credit
) adv
GROUP BY t.id, ss.term_id, t.max_subjects, adv.credit;
SQL);
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
CREATE OR REPLACE VIEW teacher_load AS
SELECT t.id AS teacher_id, ss.term_id,
       COUNT(ss.id)                                  AS subject_count,
       t.max_subjects,
       COUNT(ss.id) + adv.credit > t.max_subjects    AS is_overloaded,
       adv.credit                                    AS adviser_credit,
       COUNT(ss.id) + adv.credit                     AS loads
FROM teachers t
JOIN section_subjects ss ON ss.teacher_id = t.id
JOIN school_terms st ON st.id = ss.term_id
CROSS JOIN LATERAL (
    SELECT CASE WHEN EXISTS (
        SELECT 1 FROM sections s WHERE s.adviser_id = t.id AND s.school_year_id = st.school_year_id
    ) THEN 1 ELSE 0 END AS credit
) adv
GROUP BY t.id, ss.term_id, t.max_subjects, adv.credit;
SQL);
    }
};
