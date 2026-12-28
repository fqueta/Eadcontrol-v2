<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\ApiKey;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class ApiKeyController extends Controller
{
    /**
     * Permite gerenciamento apenas para Dev/Master (1) e Administrador (2).
     */
    protected function checkAdminAccess(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['message' => 'Não autenticado.'], 401);
        }

        $permissionId = (int) ($user->permission_id ?? 0);
        if (!in_array($permissionId, [1, 2], true)) {
            return response()->json([
                'message' => 'Acesso negado. Apenas administradores podem gerenciar chaves de API.',
            ], 403);
        }

        return null;
    }

    /**
     * Lista os escopos disponíveis e presets recomendados.
     */
    public function scopes(Request $request)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $scopes = [];
        $groups = [];
        foreach (ApiKey::AVAILABLE_SCOPES as $code => $meta) {
            $entry = [
                'code'        => $code,
                'label'       => $meta['label'],
                'description' => $meta['description'],
                'group'       => $meta['group'],
            ];
            $scopes[] = $entry;
            $groups[$meta['group']][] = $entry;
        }

        $presets = [
            [
                'id'          => 'readonly',
                'label'       => 'Somente Leitura',
                'description' => 'Permite consultar todos os recursos expostos sem alterar dados.',
                'scopes'      => array_values(array_filter(ApiKey::validScopeCodes(), fn (string $s) => str_ends_with($s, ':read'))),
            ],
            [
                'id'          => 'crm_school',
                'label'       => 'CRM & Escola',
                'description' => 'Acesso completo a cursos, turmas, clientes/alunos e matrículas.',
                'scopes'      => [
                    'courses:read',
                    'classes:read',
                    'clients:read',
                    'clients:write',
                    'enrollments:read',
                    'enrollments:write',
                    'reports:read',
                ],
            ],
            [
                'id'          => 'full',
                'label'       => 'Acesso Completo',
                'description' => 'Todos os escopos disponíveis da API externa.',
                'scopes'      => ApiKey::validScopeCodes(),
            ],
        ];

        return response()->json([
            'scopes'  => $scopes,
            'groups'  => $groups,
            'presets' => $presets,
        ]);
    }

    /**
     * Lista chaves de API do tenant com filtros e resumo.
     */
    public function index(Request $request)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $perPage = max(1, min(100, (int) $request->input('per_page', 20)));
        $search = trim((string) $request->input('search', ''));
        $statusFilter = trim((string) $request->input('status', ''));

        $query = ApiKey::with('creator:id,name')->orderByDesc('created_at');

        if ($search !== '') {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('description', 'like', "%{$search}%")
                    ->orWhere('key_prefix', 'like', "%{$search}%");
            });
        }

        if ($statusFilter === 'revoked') {
            $query->whereNotNull('revoked_at');
        } elseif ($statusFilter === 'expired') {
            $query->whereNull('revoked_at')
                ->whereNotNull('expires_at')
                ->where('expires_at', '<=', now());
        } elseif ($statusFilter === 'inactive') {
            $query->whereNull('revoked_at')
                ->where('active', false)
                ->where(function ($q) {
                    $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
                });
        } elseif ($statusFilter === 'active') {
            $query->whereNull('revoked_at')
                ->where('active', true)
                ->where(function ($q) {
                    $q->whereNull('expires_at')->orWhere('expires_at', '>', now());
                });
        }

        $paginated = $query->paginate($perPage);
        $data = $paginated->getCollection()->map(fn (ApiKey $key) => $this->serialize($key))->values();

        // Resumo global do tenant
        $allKeys = ApiKey::query()->get(['active', 'expires_at', 'revoked_at', 'usage_count']);
        $summary = [
            'total'          => $allKeys->count(),
            'active'         => $allKeys->filter(fn (ApiKey $k) => $k->computedStatus() === 'active')->count(),
            'inactive'       => $allKeys->filter(fn (ApiKey $k) => $k->computedStatus() === 'inactive')->count(),
            'expired'        => $allKeys->filter(fn (ApiKey $k) => $k->computedStatus() === 'expired')->count(),
            'revoked'        => $allKeys->filter(fn (ApiKey $k) => $k->computedStatus() === 'revoked')->count(),
            'total_requests' => (int) $allKeys->sum('usage_count'),
        ];

        return response()->json([
            'data'    => $data,
            'meta'    => [
                'current_page' => $paginated->currentPage(),
                'per_page'     => $paginated->perPage(),
                'total'        => $paginated->total(),
                'last_page'    => $paginated->lastPage(),
            ],
            'summary' => $summary,
        ]);
    }

    /**
     * Cria uma nova chave de API e devolve o segredo em texto plano apenas uma vez.
     */
    public function store(Request $request)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $validator = $this->makeValidator($request->all(), false);
        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação.',
                'errors'  => $validator->errors(),
            ], 422);
        }

        $generated = ApiKey::generatePlainKey();
        $allowedIps = $this->normalizeAllowedIps($request->input('allowed_ips'));

        $apiKey = ApiKey::create([
            'name'                  => trim((string) $request->input('name')),
            'description'           => $request->filled('description') ? trim((string) $request->input('description')) : null,
            'key_prefix'            => $generated['prefix'],
            'key_hash'              => $generated['hash'],
            'scopes'                => array_values(array_unique($request->input('scopes', []))),
            'rate_limit_per_minute' => (int) ($request->input('rate_limit_per_minute') ?? 60),
            'allowed_ips'           => !empty($allowedIps) ? $allowedIps : null,
            'active'                => true,
            'expires_at'            => $request->input('expires_at') ?: null,
            'created_by'            => (string) ($request->user()->id ?? ''),
        ]);

        $apiKey->load('creator:id,name');

        return response()->json([
            'message'        => 'Chave de API criada com sucesso.',
            'warning'        => 'Copie esta chave agora. Por segurança, ela não poderá ser exibida novamente.',
            'plain_text_key' => $generated['plain'],
            'data'           => $this->serialize($apiKey),
        ], 201);
    }

    /**
     * Atualiza metadados, escopos, limites ou status ativo/inativo de uma chave.
     */
    public function update(Request $request, int $id)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $apiKey = ApiKey::find($id);
        if (!$apiKey) {
            return response()->json(['message' => 'Chave de API não encontrada.'], 404);
        }

        if ($apiKey->isRevoked()) {
            return response()->json(['message' => 'Chaves revogadas não podem ser editadas. Rotacione a chave se desejar reativá-la.'], 422);
        }

        $validator = $this->makeValidator($request->all(), true);
        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação.',
                'errors'  => $validator->errors(),
            ], 422);
        }

        if ($request->has('name')) {
            $apiKey->name = trim((string) $request->input('name'));
        }
        if ($request->has('description')) {
            $apiKey->description = $request->filled('description') ? trim((string) $request->input('description')) : null;
        }
        if ($request->has('scopes')) {
            $apiKey->scopes = array_values(array_unique($request->input('scopes', [])));
        }
        if ($request->has('rate_limit_per_minute')) {
            $apiKey->rate_limit_per_minute = (int) ($request->input('rate_limit_per_minute') ?? 60);
        }
        if ($request->has('allowed_ips')) {
            $allowedIps = $this->normalizeAllowedIps($request->input('allowed_ips'));
            $apiKey->allowed_ips = !empty($allowedIps) ? $allowedIps : null;
        }
        if ($request->has('expires_at')) {
            $apiKey->expires_at = $request->input('expires_at') ?: null;
        }
        if ($request->has('active')) {
            $apiKey->active = filter_var($request->input('active'), FILTER_VALIDATE_BOOLEAN);
        }

        $apiKey->save();
        $apiKey->load('creator:id,name');

        return response()->json([
            'message' => 'Chave de API atualizada com sucesso.',
            'data'    => $this->serialize($apiKey),
        ]);
    }

    /**
     * Rotaciona o segredo da chave, invalidando o valor anterior imediatamente.
     */
    public function rotate(Request $request, int $id)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $apiKey = ApiKey::find($id);
        if (!$apiKey) {
            return response()->json(['message' => 'Chave de API não encontrada.'], 404);
        }

        $generated = ApiKey::generatePlainKey();
        $apiKey->key_prefix = $generated['prefix'];
        $apiKey->key_hash = $generated['hash'];
        $apiKey->active = true;
        $apiKey->revoked_at = null;
        $apiKey->revoked_by = null;
        $apiKey->save();
        $apiKey->load('creator:id,name');

        return response()->json([
            'message'        => 'Chave de API rotacionada com sucesso. O valor anterior foi invalidado.',
            'warning'        => 'Copie esta nova chave agora. Por segurança, ela não poderá ser exibida novamente.',
            'plain_text_key' => $generated['plain'],
            'data'           => $this->serialize($apiKey),
        ]);
    }

    /**
     * Revoga uma chave de API imediatamente.
     */
    public function revoke(Request $request, int $id)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $apiKey = ApiKey::find($id);
        if (!$apiKey) {
            return response()->json(['message' => 'Chave de API não encontrada.'], 404);
        }

        $apiKey->active = false;
        $apiKey->revoked_at = now();
        $apiKey->revoked_by = (string) ($request->user()->id ?? '');
        $apiKey->save();
        $apiKey->load('creator:id,name');

        return response()->json([
            'message' => 'Chave de API revogada com sucesso.',
            'data'    => $this->serialize($apiKey),
        ]);
    }

    /**
     * Exclui definitivamente o registro da chave de API.
     */
    public function destroy(Request $request, int $id)
    {
        if ($deny = $this->checkAdminAccess($request)) {
            return $deny;
        }

        $apiKey = ApiKey::find($id);
        if (!$apiKey) {
            return response()->json(['message' => 'Chave de API não encontrada.'], 404);
        }

        $apiKey->delete();

        return response()->json(['message' => 'Chave de API excluída com sucesso.']);
    }

    protected function makeValidator(array $input, bool $isUpdate)
    {
        $validScopes = ApiKey::validScopeCodes();

        $rules = [
            'name'                  => ($isUpdate ? 'sometimes|' : '') . 'required|string|max:120',
            'description'           => 'nullable|string|max:500',
            'scopes'                => ($isUpdate ? 'sometimes|' : '') . 'required|array|min:1',
            'scopes.*'              => ['required', 'string', Rule::in($validScopes)],
            'rate_limit_per_minute' => 'nullable|integer|min:1|max:600',
            'allowed_ips'           => 'nullable|array|max:50',
            'allowed_ips.*'         => ['required', 'string', function (string $attribute, mixed $value, \Closure $fail) {
                if (!$this->isValidIpOrCidr((string) $value)) {
                    $fail("O endereço IP/CIDR \"{$value}\" é inválido.");
                }
            }],
            'expires_at'            => 'nullable|date|after:now',
            'active'                => 'sometimes|boolean',
        ];

        return Validator::make($input, $rules);
    }

    protected function normalizeAllowedIps(mixed $allowedIps): array
    {
        if (!is_array($allowedIps)) {
            return [];
        }

        return array_values(array_unique(array_filter(array_map(fn ($ip) => trim((string) $ip), $allowedIps))));
    }

    protected function isValidIpOrCidr(string $value): bool
    {
        $value = trim($value);
        if ($value === '') {
            return false;
        }

        if (str_contains($value, '/')) {
            $parts = explode('/', $value);
            if (count($parts) !== 2) {
                return false;
            }
            [$ip, $mask] = $parts;
            if (!ctype_digit($mask)) {
                return false;
            }
            $maskInt = (int) $mask;
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) {
                return $maskInt >= 0 && $maskInt <= 32;
            }
            if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV6)) {
                return $maskInt >= 0 && $maskInt <= 128;
            }

            return false;
        }

        return filter_var($value, FILTER_VALIDATE_IP) !== false;
    }

    protected function serialize(ApiKey $key): array
    {
        return [
            'id'                    => $key->id,
            'name'                  => $key->name,
            'description'           => $key->description,
            'key_prefix'            => $key->key_prefix,
            'masked_key'            => $key->key_prefix . '••••••••',
            'scopes'                => array_values(is_array($key->scopes) ? $key->scopes : []),
            'rate_limit_per_minute' => (int) $key->rate_limit_per_minute,
            'allowed_ips'           => array_values(is_array($key->allowed_ips) ? $key->allowed_ips : []),
            'active'                => (bool) $key->active,
            'computed_status'       => $key->computedStatus(),
            'expires_at'            => $key->expires_at?->toIso8601String(),
            'last_used_at'          => $key->last_used_at?->toIso8601String(),
            'last_used_ip'          => $key->last_used_ip,
            'usage_count'           => (int) $key->usage_count,
            'revoked_at'            => $key->revoked_at?->toIso8601String(),
            'created_by'            => $key->created_by,
            'creator_name'          => $key->creator?->name,
            'created_at'            => $key->created_at?->toIso8601String(),
            'updated_at'            => $key->updated_at?->toIso8601String(),
        ];
    }
}
