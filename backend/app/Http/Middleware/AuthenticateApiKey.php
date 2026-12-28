<?php

namespace App\Http\Middleware;

use App\Models\ApiKey;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Symfony\Component\HttpFoundation\Response;

/**
 * Autentica requisições para a API externa usando chave de API do tenant
 * enviada via header X-API-Key ou Authorization: Bearer ead_live_...
 */
class AuthenticateApiKey
{
    public function handle(Request $request, Closure $next, ?string $requiredScope = null): Response
    {
        $plainKey = $this->extractApiKey($request);
        if ($plainKey === null || $plainKey === '') {
            return $this->errorResponse(
                'API key ausente. Envie no header X-API-Key ou Authorization: Bearer.',
                'api_key_missing',
                401
            );
        }

        $hash = hash('sha256', $plainKey);
        $apiKey = $this->findApiKeyByHash($hash);

        if (!$apiKey) {
            return $this->errorResponse('API key inválida.', 'api_key_invalid', 401);
        }

        if ($apiKey->isRevoked() || !$apiKey->active) {
            return $this->errorResponse('API key revogada ou desativada.', 'api_key_revoked', 401);
        }

        if ($apiKey->isExpired()) {
            return $this->errorResponse('API key expirada.', 'api_key_expired', 401);
        }

        if (!$apiKey->isIpAllowed($request->ip())) {
            return $this->errorResponse('Endereço IP não autorizado para esta API key.', 'ip_not_allowed', 403);
        }

        if ($requiredScope !== null && $requiredScope !== '' && !$apiKey->hasScope($requiredScope)) {
            return response()->json([
                'error'          => 'Escopo insuficiente para acessar este recurso.',
                'code'           => 'insufficient_scope',
                'required_scope' => $requiredScope,
            ], 403);
        }

        $tenantScope = 'central';
        try {
            if (function_exists('tenant') && tenant('id')) {
                $tenantScope = (string) tenant('id');
            }
        } catch (\Throwable $e) {
            $tenantScope = 'central';
        }

        $limit = max(1, (int) ($apiKey->rate_limit_per_minute ?: 60));
        $rateKey = 'external-api-key:' . $tenantScope . ':' . ($apiKey->id ?? $apiKey->key_prefix);

        if (RateLimiter::tooManyAttempts($rateKey, $limit)) {
            $retryAfter = max(1, RateLimiter::availableIn($rateKey));
            return response()->json([
                'error' => 'Limite de requisições excedido para esta API key.',
                'code'  => 'rate_limit_exceeded',
            ], 429)->withHeaders([
                'Retry-After'                  => (string) $retryAfter,
                'X-RateLimit-Limit'            => (string) $limit,
                'X-RateLimit-Remaining'        => '0',
                'Cache-Control'                => 'no-store, private',
                'Access-Control-Expose-Headers' => 'X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After, X-Tenant-Id, X-Tenant-Slug',
            ]);
        }

        RateLimiter::hit($rateKey, 60);
        $remaining = max(0, RateLimiter::remaining($rateKey, $limit));

        $this->recordUsage($apiKey, $request->ip());
        $request->attributes->set('api_key', $apiKey);

        $response = $next($request);
        $response->headers->set('X-RateLimit-Limit', (string) $limit);
        $response->headers->set('X-RateLimit-Remaining', (string) $remaining);
        $response->headers->set('Cache-Control', 'no-store, private');
        $response->headers->set(
            'Access-Control-Expose-Headers',
            'X-RateLimit-Limit, X-RateLimit-Remaining, Retry-After, X-Tenant-Id, X-Tenant-Slug'
        );

        return $response;
    }

    /**
     * Extrai a chave exclusivamente dos headers (nunca da query string).
     */
    protected function extractApiKey(Request $request): ?string
    {
        $headerKey = trim((string) $request->header('X-API-Key', ''));
        if ($headerKey !== '') {
            return $headerKey;
        }

        $bearer = trim((string) ($request->bearerToken() ?? ''));
        if ($bearer !== '' && str_starts_with($bearer, ApiKey::KEY_PREFIX)) {
            return $bearer;
        }

        return null;
    }

    protected function findApiKeyByHash(string $hash): ?ApiKey
    {
        return ApiKey::where('key_hash', $hash)->first();
    }

    protected function recordUsage(ApiKey $apiKey, ?string $ip): void
    {
        if (!$apiKey->id) {
            return;
        }

        try {
            DB::table('api_keys')
                ->where('id', $apiKey->id)
                ->update([
                    'last_used_at' => now(),
                    'last_used_ip' => $ip,
                    'usage_count'  => DB::raw('usage_count + 1'),
                ]);
        } catch (\Throwable $e) {
            // Não interrompe a resposta caso o registro de telemetria falhe
        }
    }

    protected function errorResponse(string $message, string $code, int $status): Response
    {
        return response()->json([
            'error' => $message,
            'code'  => $code,
        ], $status);
    }
}
