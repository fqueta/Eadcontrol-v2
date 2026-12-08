<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('media_recording_sessions', function (Blueprint $table) {
            $table->id();
            $table->string('uuid', 36)->unique();
            $table->string('user_id', 36)->nullable()->index();
            $table->string('upload_id', 255);
            $table->string('storage_driver', 32)->default('r2');
            $table->string('storage_path', 1000);
            $table->string('original_name', 255);
            $table->string('mime_type', 100)->default('video/webm');
            $table->string('mode', 32)->default('screen_camera');
            $table->string('source', 32)->default('web');
            $table->unsignedBigInteger('activity_id')->nullable()->index();
            $table->unsignedBigInteger('media_file_id')->nullable()->index();
            $table->string('status', 32)->default('recording')->index();
            $table->json('parts')->nullable();
            $table->unsignedBigInteger('total_bytes')->default(0);
            $table->unsignedInteger('duration_seconds')->default(0);
            $table->json('metadata')->nullable();
            $table->timestamp('expires_at')->nullable()->index();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('media_recording_sessions');
    }
};
