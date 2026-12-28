<?php

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Middleware\TrustProxies;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Tests\TestCase;

uses(TestCase::class);

test('TrustProxies is present in the global HTTP middleware stack', function () {
    $kernel = app(Kernel::class);
    $ref = new ReflectionProperty($kernel, 'middleware');
    $ref->setAccessible(true);
    $middleware = $ref->getValue($kernel);

    expect($middleware)->toContain(TrustProxies::class);
});

test('named rate limiters exist and isolate keys across endpoints', function () {
    foreach ([
        'auth-login',
        'auth-register',
        'auth-password',
        'auth-validate-token',
        'public-welcome-email',
        'public-branding',
        'public-form-token',
        'public-display-config',
        'api-docs',
    ] as $name) {
        expect(RateLimiter::limiter($name))->not->toBeNull("Missing limiter: {$name}");
    }

    $loginReq = Request::create('https://api.hairacademycursos.com.br/api/v1/login', 'POST', ['email' => 'admin@example.com']);
    $brandingReq = Request::create('https://api.hairacademycursos.com.br/api/v1/public/options/branding', 'GET');
    $tokenReq = Request::create('https://api.hairacademycursos.com.br/api/v1/public/form-token/login', 'POST');
    $validateReq = Request::create('https://api.hairacademycursos.com.br/api/v1/user/validate-token', 'POST');

    $loginLimit = RateLimiter::limiter('auth-login')($loginReq);
    $brandingLimit = RateLimiter::limiter('public-branding')($brandingReq);
    $tokenLimit = RateLimiter::limiter('public-form-token')($tokenReq);
    $validateLimit = RateLimiter::limiter('auth-validate-token')($validateReq);

    expect($loginLimit->key)
        ->not->toBe($brandingLimit->key)
        ->not->toBe($tokenLimit->key)
        ->not->toBe($validateLimit->key);

    expect($brandingLimit->key)->not->toBe($tokenLimit->key);
});
