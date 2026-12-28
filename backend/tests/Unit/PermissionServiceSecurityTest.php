<?php

use App\Models\User;
use App\Services\PermissionService;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Tests\TestCase;

uses(TestCase::class);

function bindRequestWithUserAndRoute(?User $user, string $routeName): void
{
    $request = Request::create('/api/v1/test', 'GET');
    $route = new Route('GET', '/api/v1/test', fn () => 'ok');
    $route->name($routeName);
    $request->setRouteResolver(fn () => $route);
    app()->instance('request', $request);
    // Set user resolver AFTER app()->instance('request', ...) so AuthServiceProvider's rebind listener doesn't overwrite it
    $request->setUserResolver(fn () => $user);
}

test('denies client users on administrative routes', function () {
    $service = new PermissionService();
    $client = new User([
        'permission_id' => 7,
        'ativo'         => 's',
        'status'        => 'actived',
    ]);

    $deniedCases = [
        ['api.users.index', 'view'],
        ['api.clients.index', 'view'],
        ['api.financial.accounts.index', 'view'],
        ['api.cursos.store', 'create'],
        ['api.options.all', 'view'],
        ['api.cursos.show', 'edit'],
        ['api.cursos.show', 'delete'],
        ['api.financial.categories.index', 'view'],
    ];

    foreach ($deniedCases as [$routeName, $action]) {
        bindRequestWithUserAndRoute($client, $routeName);
        expect(request()->user())->not->toBeNull();
        expect($service->isHasPermission($action))->toBeFalse("Expected deny for {$routeName} ({$action})");
    }
});

test('allows active client users only on safe read-only shared exceptions', function () {
    $service = new PermissionService();
    $client = new User([
        'permission_id' => 7,
        'ativo'         => 's',
        'status'        => 'actived',
    ]);

    foreach (['api.cursos.show', 'api.courses.show', 'api.situacoes-matricula.index', 'api.categories.index'] as $routeName) {
        bindRequestWithUserAndRoute($client, $routeName);
        expect(request()->user())->not->toBeNull();
        expect($service->isHasPermission('view'))->toBeTrue("Expected allow for {$routeName} (view)");
    }
});

test('blocks inactive users even on shared read-only routes', function () {
    $service = new PermissionService();
    $inactiveClient = new User([
        'permission_id' => 7,
        'ativo'         => 'n',
        'status'        => 'inactive',
    ]);

    bindRequestWithUserAndRoute($inactiveClient, 'api.cursos.show');
    expect(request()->user())->not->toBeNull();
    expect($service->isHasPermission('view'))->toBeFalse();
});
