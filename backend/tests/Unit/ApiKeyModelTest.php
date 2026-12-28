<?php

use App\Models\ApiKey;
use Carbon\Carbon;
use Tests\TestCase;

uses(TestCase::class);

test('generatePlainKey creates prefixed high-entropy key with matching sha256 hash', function () {
    $first = ApiKey::generatePlainKey();
    $second = ApiKey::generatePlainKey();

    expect($first['plain'])->toStartWith(ApiKey::KEY_PREFIX);
    expect(strlen($first['plain']))->toBe(strlen(ApiKey::KEY_PREFIX) + 48);
    expect($first['prefix'])->toBe(substr($first['plain'], 0, 17));
    expect($first['hash'])->toBe(hash('sha256', $first['plain']));
    expect($first['plain'])->not->toBe($second['plain']);
});

test('isUsable and computedStatus reflect active, inactive, expired and revoked states', function () {
    $active = new ApiKey(['active' => true, 'expires_at' => Carbon::now()->addDays(10)]);
    expect($active->isUsable())->toBeTrue();
    expect($active->computedStatus())->toBe('active');

    $inactive = new ApiKey(['active' => false]);
    expect($inactive->isUsable())->toBeFalse();
    expect($inactive->computedStatus())->toBe('inactive');

    $expired = new ApiKey(['active' => true, 'expires_at' => Carbon::now()->subMinute()]);
    expect($expired->isUsable())->toBeFalse();
    expect($expired->computedStatus())->toBe('expired');

    $revoked = new ApiKey(['active' => true, 'revoked_at' => Carbon::now()->subSecond()]);
    expect($revoked->isUsable())->toBeFalse();
    expect($revoked->computedStatus())->toBe('revoked');
});

test('hasScope supports exact match, missing scope and wildcard', function () {
    $scoped = new ApiKey(['scopes' => ['courses:read', 'clients:write']]);
    expect($scoped->hasScope('courses:read'))->toBeTrue();
    expect($scoped->hasScope('clients:write'))->toBeTrue();
    expect($scoped->hasScope('financial:read'))->toBeFalse();

    $wildcard = new ApiKey(['scopes' => ['*']]);
    expect($wildcard->hasScope('anything:read'))->toBeTrue();
});

test('isIpAllowed enforces optional ip and cidr allowlist', function () {
    $open = new ApiKey(['allowed_ips' => null]);
    expect($open->isIpAllowed('203.0.113.10'))->toBeTrue();

    $restricted = new ApiKey(['allowed_ips' => ['192.168.1.0/24', '10.0.0.5']]);
    expect($restricted->isIpAllowed('192.168.1.42'))->toBeTrue();
    expect($restricted->isIpAllowed('10.0.0.5'))->toBeTrue();
    expect($restricted->isIpAllowed('192.168.2.1'))->toBeFalse();
    expect($restricted->isIpAllowed(null))->toBeFalse();
});
