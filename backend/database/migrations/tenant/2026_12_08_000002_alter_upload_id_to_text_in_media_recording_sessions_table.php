<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('media_recording_sessions')) {
            Schema::table('media_recording_sessions', function (Blueprint $table) {
                $table->text('upload_id')->change();
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('media_recording_sessions')) {
            Schema::table('media_recording_sessions', function (Blueprint $table) {
                $table->string('upload_id', 255)->change();
            });
        }
    }
};
