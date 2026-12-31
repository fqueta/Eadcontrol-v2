<?php

namespace Tests\Unit;

use App\Http\Controllers\api\CommentController;
use App\Notifications\NewCommentNotification;
use Illuminate\Contracts\Queue\ShouldQueue;
use PHPUnit\Framework\TestCase;
use ReflectionClass;

class CommentNotificationSilenceTest extends TestCase
{
    public function test_new_comment_notification_implements_should_queue(): void
    {
        $reflection = new ReflectionClass(NewCommentNotification::class);
        $this->assertTrue($reflection->implementsInterface(ShouldQueue::class));
    }

    public function test_comment_email_notification_is_disabled_by_default(): void
    {
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled(null));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled(''));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled('n'));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled('N'));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled('0'));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled(false));
        $this->assertFalse(CommentController::isCommentEmailNotificationEnabled('false'));
    }

    public function test_comment_email_notification_can_be_opted_in(): void
    {
        $this->assertTrue(CommentController::isCommentEmailNotificationEnabled('s'));
        $this->assertTrue(CommentController::isCommentEmailNotificationEnabled('S'));
        $this->assertTrue(CommentController::isCommentEmailNotificationEnabled(' s '));
    }
}
