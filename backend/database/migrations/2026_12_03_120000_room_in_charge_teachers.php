<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Room in-charge from the teachers list (team decision, Dec 3, 2026): up to two teachers (in Senior High,
 * the advisers of the Grade 11 and Grade 12 sections in the room; a lab, its lab manager). With none
 * chosen, the advisers of the room's sections are its in-charge. The typed in_charge text stays for
 * older rooms until a teacher is chosen.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS in_charge_id BIGINT REFERENCES teachers(id) ON DELETE SET NULL');
        DB::statement('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS in_charge_2_id BIGINT REFERENCES teachers(id) ON DELETE SET NULL');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE rooms DROP COLUMN IF EXISTS in_charge_2_id');
        DB::statement('ALTER TABLE rooms DROP COLUMN IF EXISTS in_charge_id');
    }
};
