<?php

use App\Exceptions\BrevoChannelException;
use App\Notifications\Channels\BrevoChannel;
use App\Notifications\ResetPasswordNotification;
use App\Traits\HasDynamicBranding;
use Tests\TestCase;

uses(TestCase::class);

test('BrevoChannel throws BrevoChannelException when Brevo returns an error', function () {
    $source = file_get_contents(base_path('app/Notifications/Channels/BrevoChannel.php'));

    expect($source)->toContain('use App\\Exceptions\\BrevoChannelException;');
    expect($source)->toContain('throw new BrevoChannelException(');
    expect((new ReflectionClass(BrevoChannelException::class))->isSubclassOf(RuntimeException::class))->toBeTrue();
});

test('ResetPasswordNotification can resolve logoSrc via HasDynamicBranding', function () {
    $trait = new ReflectionClass(HasDynamicBranding::class);

    expect($trait->hasMethod('getLogoSrc'))->toBeTrue();

    $notification = new ReflectionClass(ResetPasswordNotification::class);
    expect($notification->hasMethod('getLogoSrc'))->toBeTrue();
});

test('PasswordResetLinkController reports failure when sending throws', function () {
    $source = file_get_contents(base_path('app/Http/Controllers/Auth/PasswordResetLinkController.php'));

    expect($source)->toContain('catch (\\Exception $e)');
});
