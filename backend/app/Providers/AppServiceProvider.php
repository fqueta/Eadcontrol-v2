<?php

namespace App\Providers;

use Illuminate\Support\ServiceProvider;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use App\Helpers\StringHelper;
use Inertia\Inertia;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->app->singleton('escola', function () {
            return new \App\Services\Escola();
        });
        $this->app->singleton('qlib', function () {
            return new \App\Services\Qlib();
        });
        // $this->app->singleton(StringHelper::class, function () {
        //     return new StringHelper();
        // });
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        Inertia::share('nav', [
            ['label' => 'Dashboard', 'href' => '/dashboard'],
            ['label' => 'Usuários', 'href' => '/users'],
            ['label' => 'Configurações', 'href' => '/settings'],
        ]);

        // Define custom rate limiters for public endpoints
        // pt-BR: Limitadores por IP para endpoints públicos de matrícula e interesse
        // en-US: IP-based rate limiters for public enrollment and interest endpoints
        RateLimiter::for('public-enroll-ip', function (Request $request) {
            return Limit::perMinute(20)->by($request->ip());
        });

        RateLimiter::for('public-interest-ip', function (Request $request) {
            return Limit::perMinute(40)->by($request->ip());
        });

        RateLimiter::for('public-form-token-ip', function (Request $request) {
            return Limit::perMinute(30)->by($request->ip());
        });

        // Dedicated per-endpoint rate limiters keyed by endpoint + host + real client IP
        RateLimiter::for('auth-login', function (Request $request) {
            $email = strtolower(trim((string) $request->input('email', '')));
            return Limit::perMinute(20)->by('login|' . $request->getHost() . '|' . $email . '|' . $request->ip());
        });

        RateLimiter::for('auth-register', function (Request $request) {
            return Limit::perMinute(10)->by('register|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('auth-password', function (Request $request) {
            return Limit::perMinute(10)->by('password|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('auth-validate-token', function (Request $request) {
            return Limit::perMinute(120)->by('validate-token|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('public-welcome-email', function (Request $request) {
            return Limit::perMinute(15)->by('welcome-email|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('public-branding', function (Request $request) {
            return Limit::perMinute(120)->by('branding|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('public-form-token', function (Request $request) {
            return Limit::perMinute(60)->by('form-token|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('public-display-config', function (Request $request) {
            return Limit::perMinute(120)->by('display-config|' . $request->getHost() . '|' . $request->ip());
        });

        RateLimiter::for('api-docs', function (Request $request) {
            return Limit::perMinute(120)->by('api-docs|' . $request->getHost() . '|' . $request->ip());
        });

        // Dedicated per-user rate limiters for student progress routes
        RateLimiter::for('activities-progress-read', function (Request $request) {
            $userKey = $request->user()?->id ?? $request->ip();
            return Limit::perMinute(300)->by('progress-read|' . $request->getHost() . '|' . $userKey);
        });

        RateLimiter::for('activities-progress-write', function (Request $request) {
            $userKey = $request->user()?->id ?? $request->ip();
            return Limit::perMinute(180)->by('progress-write|' . $request->getHost() . '|' . $userKey);
        });
    }
}
