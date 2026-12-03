<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Laboratories and special rooms (team decision, Dec 4, 2026), like a Computer Laboratory, a Science
 * Laboratory or a Culinary Room: no section has one as its classroom; sections go there for some classes,
 * chosen per class in step 2. So the 2-sections-a-room rule is for classrooms only, and a lab is shared by
 * any number of sections at different times (two classes there at once are still a room conflict).
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE rooms ADD COLUMN IF NOT EXISTS is_lab BOOLEAN NOT NULL DEFAULT false');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE rooms DROP COLUMN IF EXISTS is_lab');
    }
};
