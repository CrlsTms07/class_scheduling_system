<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Homeroom Guidance in Senior High (team decision, Nov 26, 2026):
 * - each Senior High bell schedule has a usual HGP time (a day and a part of a face-to-face block,
 *   like Monday 7:00 – 8:00 AM), set on Class Hours. The plotter starts from it; each section may
 *   still use another time.
 * - HGP is required in every Senior High section (any track): a section without it is flagged,
 *   and flags must be fixed before submitting (see FlagService).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('day_patterns', function (Blueprint $table) {
            $table->smallInteger('homeroom_day')->nullable();
            $table->time('homeroom_start')->nullable();
            $table->time('homeroom_end')->nullable();
        });
        DB::statement('ALTER TABLE day_patterns ADD CONSTRAINT day_patterns_homeroom_check CHECK (
            (homeroom_day IS NULL AND homeroom_start IS NULL AND homeroom_end IS NULL)
            OR (homeroom_day BETWEEN 1 AND 5 AND homeroom_start < homeroom_end))');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE day_patterns DROP CONSTRAINT IF EXISTS day_patterns_homeroom_check');
        Schema::table('day_patterns', function (Blueprint $table) {
            $table->dropColumn(['homeroom_day', 'homeroom_start', 'homeroom_end']);
        });
    }
};
