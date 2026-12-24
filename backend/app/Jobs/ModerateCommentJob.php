<?php

namespace App\Jobs;

use App\Models\Comment;
use App\Services\Ai\CommentAiModerationService;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Queue\InteractsWithQueue;
use Illuminate\Queue\SerializesModels;
use Illuminate\Support\Facades\Log;

class ModerateCommentJob implements ShouldQueue
{
    use Dispatchable, InteractsWithQueue, Queueable, SerializesModels;

    public int $tries = 2;
    public int $timeout = 60;

    public function __construct(public int $commentId)
    {
    }

    public function handle(CommentAiModerationService $service): void
    {
        $comment = Comment::find($this->commentId);
        if (!$comment || $comment->status !== 'pending') {
            return;
        }

        try {
            $service->moderateComment($comment);
        } catch (\Throwable $e) {
            Log::error('ModerateCommentJob failed: ' . $e->getMessage(), [
                'comment_id' => $this->commentId,
            ]);
        }
    }
}
