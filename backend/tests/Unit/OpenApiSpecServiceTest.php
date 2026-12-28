<?php

use App\Services\OpenApiSpecService;
use Illuminate\Http\Request;
use Tests\TestCase;

uses(TestCase::class);

test('OpenAPI spec contains 3.1.0 metadata, dynamic server, security schemes and all external/public paths', function () {
    $service = new OpenApiSpecService();
    $request = Request::create('https://api.exemplo.com.br/api/v1/openapi.json', 'GET');

    $spec = $service->build($request);

    expect($spec['openapi'])->toBe('3.1.0');
    expect($spec['servers'][0]['url'])->toBe('https://api.exemplo.com.br/api/v1');
    expect($spec['components']['securitySchemes'])->toHaveKeys(['ApiKeyHeader', 'ApiKeyBearer']);

    $expectedPaths = [
        '/external/me',
        '/external/courses',
        '/external/courses/{id}',
        '/external/classes',
        '/external/clients',
        '/external/clients/{id}',
        '/external/enrollments',
        '/external/enrollments/{id}',
        '/external/products',
        '/external/services',
        '/external/appointments',
        '/external/financial/accounts',
        '/external/reports/summary',
        '/public/courses',
        '/public/courses/by-slug/{slug}',
        '/public/products',
        '/public/booking/services',
        '/public/booking/slots',
        '/public/options/branding',
    ];

    foreach ($expectedPaths as $path) {
        expect($spec['paths'])->toHaveKey($path);
    }

    $json = json_encode($spec);
    expect($json)->toBeString()->and(json_last_error())->toBe(JSON_ERROR_NONE);
});
