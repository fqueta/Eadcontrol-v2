<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('tracking_events')) {
            return;
        }

        // Convert enum('view','whatsapp_contact') to VARCHAR(50) so engagement/conversion events are accepted
        DB::statement("ALTER TABLE tracking_events MODIFY COLUMN event_type VARCHAR(50) NOT NULL DEFAULT 'view'");

        Schema::table('tracking_events', function (Blueprint $table) {
            if (!Schema::hasColumn('tracking_events', 'event_name')) {
                $table->string('event_name', 80)->nullable()->index();
            }
            if (!Schema::hasColumn('tracking_events', 'page_path')) {
                $table->string('page_path', 500)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'page_title')) {
                $table->string('page_title', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'referrer')) {
                $table->string('referrer', 500)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'visitor_id')) {
                $table->string('visitor_id', 100)->nullable()->index();
            }
            if (!Schema::hasColumn('tracking_events', 'session_id')) {
                $table->string('session_id', 100)->nullable()->index();
            }
            if (!Schema::hasColumn('tracking_events', 'utm_source')) {
                $table->string('utm_source', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'utm_medium')) {
                $table->string('utm_medium', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'utm_campaign')) {
                $table->string('utm_campaign', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'utm_term')) {
                $table->string('utm_term', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'utm_content')) {
                $table->string('utm_content', 255)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'user_agent')) {
                $table->string('user_agent', 1000)->nullable();
            }
            if (!Schema::hasColumn('tracking_events', 'device_type')) {
                $table->string('device_type', 30)->nullable()->index();
            }
            if (!Schema::hasColumn('tracking_events', 'is_bot')) {
                $table->boolean('is_bot')->default(false)->index();
            }
        });
    }

    public function down(): void
    {
        if (!Schema::hasTable('tracking_events')) {
            return;
        }

        $columns = [
            'event_name', 'page_path', 'page_title', 'referrer',
            'visitor_id', 'session_id', 'utm_source', 'utm_medium',
            'utm_campaign', 'utm_term', 'utm_content', 'user_agent',
            'device_type', 'is_bot',
        ];

        Schema::table('tracking_events', function (Blueprint $table) use ($columns) {
            foreach ($columns as $column) {
                if (Schema::hasColumn('tracking_events', $column)) {
                    $table->dropColumn($column);
                }
            }
        });
    }
};
