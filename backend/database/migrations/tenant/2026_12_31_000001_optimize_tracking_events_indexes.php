<?php

use App\Http\Controllers\api\TrackingEventController;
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

        $existingIndexes = collect(DB::select('SHOW INDEX FROM tracking_events'))
            ->pluck('Key_name')
            ->unique()
            ->all();

        Schema::table('tracking_events', function (Blueprint $table) use ($existingIndexes) {
            if (!in_array('tracking_events_event_bot_created_idx', $existingIndexes, true)) {
                $table->index(['event_type', 'is_bot', 'created_at'], 'tracking_events_event_bot_created_idx');
            }
            if (!in_array('tracking_events_bot_created_idx', $existingIndexes, true)) {
                $table->index(['is_bot', 'created_at'], 'tracking_events_bot_created_idx');
            }
        });

        // Backfill único: marca como is_bot = 1 qualquer evento histórico cujo user_agent case com BOT_UA_KEYWORDS
        $keywords = TrackingEventController::BOT_UA_KEYWORDS;
        DB::table('tracking_events')
            ->where('is_bot', 0)
            ->whereNotNull('user_agent')
            ->where('user_agent', '!=', '')
            ->where(function ($q) use ($keywords) {
                foreach ($keywords as $keyword) {
                    $q->orWhereRaw('LOWER(user_agent) LIKE ?', ['%' . $keyword . '%']);
                }
            })
            ->update(['is_bot' => 1]);
    }

    public function down(): void
    {
        if (!Schema::hasTable('tracking_events')) {
            return;
        }

        $existingIndexes = collect(DB::select('SHOW INDEX FROM tracking_events'))
            ->pluck('Key_name')
            ->unique()
            ->all();

        Schema::table('tracking_events', function (Blueprint $table) use ($existingIndexes) {
            if (in_array('tracking_events_event_bot_created_idx', $existingIndexes, true)) {
                $table->dropIndex('tracking_events_event_bot_created_idx');
            }
            if (in_array('tracking_events_bot_created_idx', $existingIndexes, true)) {
                $table->dropIndex('tracking_events_bot_created_idx');
            }
        });
    }
};
