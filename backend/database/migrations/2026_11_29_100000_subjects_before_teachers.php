<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * The Schedule Plotter in three steps (team decision, Nov 29, 2026): 1 the section, 2 its subjects on
 * the periods, 3 their teachers. So a section's subject may have no teacher yet (step 2), and its
 * classes carry no teacher until step 3. A class without a teacher stays a draft: it can be
 * submitted only once it has one. NULL teachers never clash (no_teacher_conflict ignores NULL).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(<<<'SQL'
ALTER TABLE section_subjects ALTER COLUMN teacher_id DROP NOT NULL;

-- The old rule "a class has a subject exactly when it has a teacher" (an unnamed CHECK).
DO $$
DECLARE name text;
BEGIN
    FOR name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'schedule_entries'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) ILIKE '%section_subject_id IS NULL%teacher_id IS NULL%'
          AND conname NOT IN ('entry_complete_unless_draft', 'activity_has_no_class')
    LOOP
        EXECUTE format('ALTER TABLE schedule_entries DROP CONSTRAINT %I', name);
    END LOOP;
END $$;

ALTER TABLE schedule_entries ADD CONSTRAINT teacher_needs_subject
    CHECK (teacher_id IS NULL OR section_subject_id IS NOT NULL);

ALTER TABLE schedule_entries DROP CONSTRAINT entry_complete_unless_draft;
ALTER TABLE schedule_entries ADD CONSTRAINT entry_complete_unless_draft
    CHECK (status = 'draft' OR activity_id IS NOT NULL
           OR (section_subject_id IS NOT NULL AND teacher_id IS NOT NULL AND (room_id IS NOT NULL OR is_async)));
SQL);
    }

    public function down(): void
    {
        DB::unprepared(<<<'SQL'
ALTER TABLE schedule_entries DROP CONSTRAINT IF EXISTS teacher_needs_subject;
ALTER TABLE schedule_entries DROP CONSTRAINT entry_complete_unless_draft;
ALTER TABLE schedule_entries ADD CONSTRAINT entry_complete_unless_draft
    CHECK (status = 'draft' OR activity_id IS NOT NULL OR (section_subject_id IS NOT NULL AND (room_id IS NOT NULL OR is_async)));
ALTER TABLE schedule_entries ADD CHECK ((section_subject_id IS NULL) = (teacher_id IS NULL));
ALTER TABLE section_subjects ALTER COLUMN teacher_id SET NOT NULL;
SQL);
    }
};
