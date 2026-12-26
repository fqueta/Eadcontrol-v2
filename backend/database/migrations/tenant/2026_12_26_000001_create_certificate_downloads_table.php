<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    /**
     * Create certificate_downloads table for tenant DB.
     * pt-BR: Tabela de auditoria de downloads e impressões de certificados.
     * en-US: Audit table for certificate downloads and prints.
     */
    public function up(): void
    {
        if (Schema::hasTable('certificate_downloads')) {
            return;
        }

        Schema::create('certificate_downloads', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('matricula_id')->index();
            $table->char('student_id', 36)->nullable()->index();
            $table->unsignedInteger('course_id')->nullable()->index();
            $table->unsignedInteger('turma_id')->nullable()->index();
            $table->unsignedBigInteger('certificate_model_id')->nullable()->index();
            $table->char('downloaded_by_user_id', 36)->nullable()->index();
            $table->string('actor_role', 20)->default('student')->index();
            $table->string('source', 40)->default('student_portal')->index();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->string('device_type', 20)->nullable();
            $table->json('metadata')->nullable();
            $table->timestamp('downloaded_at')->useCurrent()->index();
            $table->timestamps();

            $table->foreign('matricula_id')->references('id')->on('matriculas')->cascadeOnDelete();
            $table->index(['matricula_id', 'downloaded_at']);
            $table->index(['student_id', 'downloaded_at']);
            $table->index(['course_id', 'downloaded_at']);
            $table->index(['actor_role', 'downloaded_at']);
        });
    }

    /**
     * Drop certificate_downloads table.
     */
    public function down(): void
    {
        Schema::dropIfExists('certificate_downloads');
    }
};
