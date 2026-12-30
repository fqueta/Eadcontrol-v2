<?php

use App\Http\Controllers\api\ClientController;
use Illuminate\Support\Facades\Validator;
use Tests\TestCase;

uses(TestCase::class);

test('strict email regex rejects domain without dot and accepts valid emails', function () {
    $rules = [
        'email' => ['required', 'email', 'regex:/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/'],
    ];

    expect(Validator::make(['email' => 'isabelamendes.j.t@gmailcom'], $rules)->fails())->toBeTrue();
    expect(Validator::make(['email' => 'usuario@dominio'], $rules)->fails())->toBeTrue();
    expect(Validator::make(['email' => 'usuario@dominio.a'], $rules)->fails())->toBeTrue();
    expect(Validator::make(['email' => 'isabelamendes.j.t@gmail.com'], $rules)->passes())->toBeTrue();
    expect(Validator::make(['email' => 'nome@escola.edu.br'], $rules)->passes())->toBeTrue();
});

test('RegisterController assigns permission_client_id instead of hardcoded 5', function () {
    $source = file_get_contents(base_path('app/Http/Controllers/api/RegisterController.php'));

    expect($source)->not->toContain("'permission_id'=>5");
    expect($source)->not->toContain("'permission_id' => 5");
    expect($source)->toContain("Qlib::qoption('permission_client_id')");
    expect($source)->toContain("regex:/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/");
});

test('ClientController returns Portuguese validation messages for email errors', function () {
    $controller = (new ReflectionClass(ClientController::class))->newInstanceWithoutConstructor();
    $method = new ReflectionMethod($controller, 'clientValidationMessages');
    $method->setAccessible(true);

    $messages = $method->invoke($controller);

    expect($messages)->toHaveKey('email.unique');
    expect($messages)->toHaveKey('email.regex');
    expect($messages)->toHaveKey('email.email');
    expect($messages['email.unique'])->toBe('Este e-mail já está em uso por outro cadastro.');

    $validator = Validator::make(
        ['email' => 'isabelamendes.j.t@gmailcom'],
        ['email' => ['nullable', 'email', 'regex:/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/']],
        $messages
    );
    expect($validator->fails())->toBeTrue();
    expect($validator->errors()->first('email'))->toBe('Informe um endereço de e-mail válido (ex.: nome@dominio.com).');
});
