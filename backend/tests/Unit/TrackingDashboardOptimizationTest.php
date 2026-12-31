<?php

use App\Http\Controllers\api\TrackingEventController;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

uses(TestCase::class);

test('applyNonBotFilter uses indexed is_bot column without user_agent LIKE scans', function () {
    $controller = new TrackingEventController();
    $method = new ReflectionMethod($controller, 'applyNonBotFilter');
    $method->setAccessible(true);

    $query = DB::table('tracking_events');
    $method->invoke($controller, $query);

    $sql = strtolower($query->toSql());
    expect($sql)->toContain('`is_bot` = ?');
    expect($sql)->not->toContain('not like');
    expect($sql)->not->toContain('lower(user_agent)');
    expect($query->getBindings())->toBe([false]);
});

test('isBotUserAgent identifies known bots and allows regular browsers', function () {
    $controller = new TrackingEventController();
    $method = new ReflectionMethod($controller, 'isBotUserAgent');
    $method->setAccessible(true);

    expect($method->invoke($controller, 'Mozilla/5.0 (compatible; Googlebot/2.1)'))->toBeTrue();
    expect($method->invoke($controller, 'curl/8.4.0'))->toBeTrue();
    expect($method->invoke($controller, ''))->toBeTrue();
    expect($method->invoke($controller, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36'))->toBeFalse();
});

test('classifyDevice and classifyChannel work accurately', function () {
    $controller = new TrackingEventController();

    $deviceMethod = new ReflectionMethod($controller, 'classifyDevice');
    $deviceMethod->setAccessible(true);
    expect($deviceMethod->invoke($controller, null, 'mobile'))->toBe('mobile');
    expect($deviceMethod->invoke($controller, 'Mozilla/5.0 (iPad; CPU OS 17_0)', null))->toBe('tablet');
    expect($deviceMethod->invoke($controller, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', null))->toBe('desktop');

    $channelMethod = new ReflectionMethod($controller, 'classifyChannel');
    $channelMethod->setAccessible(true);
    expect($channelMethod->invoke($controller, 'https://www.google.com/', null, 'incluireeducar.com.br'))->toBe('Google (Orgânico)');
    expect($channelMethod->invoke($controller, 'https://cursos.incluireeducar.com.br/login', null, 'incluireeducar.com.br'))->toBe('Direto');
    expect($channelMethod->invoke($controller, '', 'instagram_ads', 'incluireeducar.com.br'))->toBe('instagram_ads');
});
