<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Tenant;
use App\Models\User;
use Illuminate\Auth\Events\Registered;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules;
use Illuminate\Support\Facades\Http;

use App\Helpers\RecaptchaHelper;
use App\Services\Qlib;
use App\Traits\HandlesSecurityTokens;

class RegisterController extends Controller
{
    use HandlesSecurityTokens;

    public function store(Request $request)
    {
        if (!$this->verifySecurityToken($request, 'register')) {
            return response()->json([
                'message' => 'Falha na verificação de segurança.',
                'errors' => ['security' => ['Verificação de segurança falhou ou Honeypot detectado.']],
            ], 422);
        }
        $request->validate([
            'name' => 'required|string|max:255',
            'email' => ['required', 'string', 'lowercase', 'email', 'regex:/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/', 'max:255', 'unique:'.User::class],
            'password' => ['required', 'confirmed', Rules\Password::defaults()],
            // 'empresa' => 'required|string|max:255',
            // 'dominio' => 'required|string|max:255',
        ], [
            'email.email' => 'Informe um endereço de e-mail válido.',
            'email.regex' => 'Informe um endereço de e-mail válido (ex.: nome@dominio.com).',
            'email.unique' => 'Este e-mail já está em uso por outro cadastro.',
        ]);
        $clientPermissionId = (int) (Qlib::qoption('permission_client_id') ?: 7);
        $user = User::create([
            'name' => $request->name,
            'email' => $request->email,
            // 'empresa' => $request->empresa,
            'password' => Hash::make($request->password),
            'permission_id' => $clientPermissionId,
            'token'=>uniqid(),
        ]);
        event(new Registered($user));
        $ret['exec'] = false;
        if(isset($user['id'])){
            $ret['exec'] = true;
            //efetuar login na api
            // $ret['login'] =  (new AuthController)->login($request);
            $ret['user'] = $user;
            // $ret['token'] = $user->createToken('developer')->plainTextToken;
            $ret['message'] = __('Usuário cadastrado com sucesso');
            $ret['status'] = 201;
        }
        // Auth::login($user);
        return response()->json($ret);
        // return redirect()->intended(route('dashboard', absolute: false));
    }
}
