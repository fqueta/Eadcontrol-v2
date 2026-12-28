<?php

use App\Http\Middleware\HandleAppearance;
use App\Http\Middleware\HandleInertiaRequests;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Middleware\AddLinkHeadersForPreloadedAssets;

return Application::configure(basePath: dirname(__DIR__))
    ->withProviders([
         \Laravel\Octane\OctaneServiceProvider::class,
    ])
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware) {
        $middleware->prepend(\App\Http\Middleware\SaasTenancyByHeader::class);
        $middleware->trustProxies(at: '*');
        $middleware->encryptCookies(except: ['appearance', 'sidebar_state']);

        // Registra TrustProxies e HandleCors globalmente para resolver IP real e garantir cabeçalhos em erros
        $middleware->use([
            \Illuminate\Http\Middleware\TrustProxies::class,
            \Illuminate\Http\Middleware\HandleCors::class,
        ]);

        // Aplicar CORS globalmente para todas as rotas da API e cabeçalhos defensivos
        $middleware->api(prepend: [
            \Illuminate\Http\Middleware\HandleCors::class,
        ]);
        $middleware->api(append: [
            \App\Http\Middleware\SecurityHeadersMiddleware::class,
        ]);

        // Alias para middlewares customizados
        $middleware->alias([
            'tenant.headers' => \App\Http\Middleware\TenantHeadersMiddleware::class,
            'auth.active'    => \App\Http\Middleware\EnsureActiveUser::class,
            'saas.admin'     => \App\Http\Middleware\CheckSaasPermission::class,
            'saas.tenancy'   => \App\Http\Middleware\SaasTenancyByHeader::class,
            'api.key'        => \App\Http\Middleware\AuthenticateApiKey::class,
        ]);

        $middleware->web(append: [
            HandleAppearance::class,
            HandleInertiaRequests::class,
            AddLinkHeadersForPreloadedAssets::class,
        ]);
    })
    ->withExceptions(function (Exceptions $exceptions) {
        //
    })->create();
