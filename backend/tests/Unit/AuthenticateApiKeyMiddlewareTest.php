<?php

use App\Http\Middleware\AuthenticateApiKey;
use App\Models\ApiKey;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;
use Tests\TestCase;

uses(TestCase::class);

function makeStubApiKeyMiddleware(?ApiKey $keyToReturn): AuthenticateApiKey
{
    return new class($keyToReturn) extends AuthenticateApiKey {
        public function __construct(private readonly ?ApiKey $stubKey)
        {
        }

        protected function findApiKeyByHash(string $hash): ?ApiKey
        {
            if ($this->stubKey && hash_equals((string) $this->stubKey->key_hash, $hash)) {
                return $this->stubKey;
            }

            return null;
        }

        protected function recordUsage(ApiKey $apiKey, ?string $ip): void
        {
            // No-op in unit tests (no DB required)
        }
    };
}

function makeTestApiKey(array $overrides = []): array
{
    $gen = ApiKey::generatePlainKey();
    $model = new ApiKey(array_merge([
        'name'                  => 'Test Key',
        'key_prefix'            => $gen['prefix'],
        'key_hash'              => $gen['hash'],
        'scopes'                => ['courses:read'],
        'rate_limit_per_minute' => 60,
        'active'                => true,
        'expires_at'            => Carbon::now()->addDay(),
    ], $overrides));
    $model->id = $overrides['id'] ?? random_int(1000, 99999);

    return [$gen['plain'], $model];
}

test('rejects missing key and ignores query string key', function () {
    [$plain, $apiKey] = makeTestApiKey();
    $mw = makeStubApiKeyMiddleware($apiKey);

    $missing = Request::create('/api/v1/external/courses', 'GET');
    $res = $mw->handle($missing, fn () => response()->json(['ok' => true]), 'courses:read');
    expect($res->getStatusCode())->toBe(401);
    expect(json_decode($res->getContent(), true)['code'])->toBe('api_key_missing');

    $queryOnly = Request::create('/api/v1/external/courses?api_key=' . $plain, 'GET');
    $res2 = $mw->handle($queryOnly, fn () => response()->json(['ok' => true]), 'courses:read');
    expect($res2->getStatusCode())->toBe(401);
});

test('rejects invalid, revoked and expired api keys with 401', function () {
    [, $validKey] = makeTestApiKey();
    $invalidReq = Request::create('/api/v1/external/me', 'GET', [], [], [], ['HTTP_X_API_KEY' => 'ead_live_wrong']);
    $resInvalid = makeStubApiKeyMiddleware($validKey)->handle($invalidReq, fn () => response()->json(['ok' => true]));
    expect($resInvalid->getStatusCode())->toBe(401);
    expect(json_decode($resInvalid->getContent(), true)['code'])->toBe('api_key_invalid');

    [$revokedPlain, $revokedKey] = makeTestApiKey(['revoked_at' => Carbon::now()->subMinute(), 'active' => false]);
    $revokedReq = Request::create('/api/v1/external/me', 'GET', [], [], [], ['HTTP_X_API_KEY' => $revokedPlain]);
    $resRevoked = makeStubApiKeyMiddleware($revokedKey)->handle($revokedReq, fn () => response()->json(['ok' => true]));
    expect($resRevoked->getStatusCode())->toBe(401);
    expect(json_decode($resRevoked->getContent(), true)['code'])->toBe('api_key_revoked');

    [$expiredPlain, $expiredKey] = makeTestApiKey(['expires_at' => Carbon::now()->subMinute()]);
    $expiredReq = Request::create('/api/v1/external/me', 'GET', [], [], [], ['HTTP_X_API_KEY' => $expiredPlain]);
    $resExpired = makeStubApiKeyMiddleware($expiredKey)->handle($expiredReq, fn () => response()->json(['ok' => true]));
    expect($resExpired->getStatusCode())->toBe(401);
    expect(json_decode($resExpired->getContent(), true)['code'])->toBe('api_key_expired');
});

test('enforces ip allowlist and required scope with 403', function () {
    [$plainIp, $keyIp] = makeTestApiKey(['allowed_ips' => ['10.10.10.1']]);
    $reqIp = Request::create('/api/v1/external/courses', 'GET', [], [], [], [
        'REMOTE_ADDR'    => '203.0.113.9',
        'HTTP_X_API_KEY' => $plainIp,
    ]);
    $resIp = makeStubApiKeyMiddleware($keyIp)->handle($reqIp, fn () => response()->json(['ok' => true]), 'courses:read');
    expect($resIp->getStatusCode())->toBe(403);
    expect(json_decode($resIp->getContent(), true)['code'])->toBe('ip_not_allowed');

    [$plainScope, $keyScope] = makeTestApiKey(['scopes' => ['courses:read']]);
    $reqScope = Request::create('/api/v1/external/financial/accounts', 'GET', [], [], [], [
        'HTTP_X_API_KEY' => $plainScope,
    ]);
    $resScope = makeStubApiKeyMiddleware($keyScope)->handle($reqScope, fn () => response()->json(['ok' => true]), 'financial:read');
    expect($resScope->getStatusCode())->toBe(403);
    expect(json_decode($resScope->getContent(), true)['code'])->toBe('insufficient_scope');
});

test('allows valid X-API-Key and Bearer ead_live_ key with rate limit headers', function () {
    [$plain, $apiKey] = makeTestApiKey(['id' => 77001, 'rate_limit_per_minute' => 10]);
    RateLimiter::clear('external-api-key:central:77001');
    $mw = makeStubApiKeyMiddleware($apiKey);

    $reqHeader = Request::create('/api/v1/external/courses', 'GET', [], [], [], [
        'HTTP_X_API_KEY' => $plain,
    ]);
    $res1 = $mw->handle($reqHeader, fn (Request $r) => response()->json(['key' => $r->attributes->get('api_key')->name]), 'courses:read');
    expect($res1->getStatusCode())->toBe(200);
    expect($res1->headers->get('X-RateLimit-Limit'))->toBe('10');
    expect($res1->headers->get('X-RateLimit-Remaining'))->toBe('9');

    $reqBearer = Request::create('/api/v1/external/courses', 'GET', [], [], [], [
        'HTTP_AUTHORIZATION' => 'Bearer ' . $plain,
    ]);
    $res2 = $mw->handle($reqBearer, fn () => new Response('ok', 200), 'courses:read');
    expect($res2->getStatusCode())->toBe(200);
    expect($res2->headers->get('X-RateLimit-Remaining'))->toBe('8');
});

test('returns 429 with Retry-After when rate limit is exceeded', function () {
    [$plain, $apiKey] = makeTestApiKey(['id' => 77002, 'rate_limit_per_minute' => 2]);
    RateLimiter::clear('external-api-key:central:77002');
    $mw = makeStubApiKeyMiddleware($apiKey);

    $makeReq = fn () => Request::create('/api/v1/external/courses', 'GET', [], [], [], ['HTTP_X_API_KEY' => $plain]);

    expect($mw->handle($makeReq(), fn () => response()->json(['ok' => true]), 'courses:read')->getStatusCode())->toBe(200);
    expect($mw->handle($makeReq(), fn () => response()->json(['ok' => true]), 'courses:read')->getStatusCode())->toBe(200);

    $res429 = $mw->handle($makeReq(), fn () => response()->json(['ok' => true]), 'courses:read');
    expect($res429->getStatusCode())->toBe(429);
    expect($res429->headers->get('Retry-After'))->not->toBeNull();
    expect($res429->headers->get('X-RateLimit-Remaining'))->toBe('0');
});
