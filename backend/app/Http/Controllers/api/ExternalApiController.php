<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\ApiKey;
use App\Models\Appointment;
use App\Models\Client;
use App\Models\Curso;
use App\Models\FinancialAccount;
use App\Models\Matricula;
use App\Models\Product;
use App\Models\Service;
use App\Models\Turma;
use App\Models\User;
use App\Services\AppointmentService;
use App\Services\Qlib;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

/**
 * Endpoints externos sanitizados e escopados para consumo via API key.
 * Nenhum campo interno sensível (password, tokens, flags de lixeira, credenciais) é exposto.
 */
class ExternalApiController extends Controller
{
    private function perPage(Request $request): int
    {
        return max(1, min(100, (int) $request->input('per_page', 20)));
    }

    private function clientPermissionId(): int
    {
        try {
            $opt = Qlib::qoption('permission_client_id');
            if ($opt !== null && $opt !== '' && is_numeric($opt)) {
                return (int) $opt;
            }
        } catch (\Throwable $e) {
            // fallback
        }

        return 7;
    }

    private function paginateEnvelope($paginator, callable $mapper): array
    {
        return [
            'data' => $paginator->getCollection()->map($mapper)->values()->all(),
            'meta' => [
                'current_page' => $paginator->currentPage(),
                'per_page'     => $paginator->perPage(),
                'total'        => $paginator->total(),
                'last_page'    => $paginator->lastPage(),
            ],
        ];
    }

    private function normalizeFlag(mixed $value): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (is_bool($value)) {
            return $value ? 's' : 'n';
        }
        $str = strtolower(trim((string) $value));
        if (in_array($str, ['1', 'true', 's', 'sim', 'yes'], true)) {
            return 's';
        }
        if (in_array($str, ['0', 'false', 'n', 'nao', 'não', 'no'], true)) {
            return 'n';
        }

        return null;
    }

    /**
     * GET /api/v1/external/me
     */
    public function me(Request $request)
    {
        /** @var ApiKey|null $apiKey */
        $apiKey = $request->attributes->get('api_key');

        $tenantId = null;
        $institutionName = null;
        try {
            $tenantId = tenant('id');
            $institutionName = Qlib::qoption('app_institution_name') ?: $tenantId;
        } catch (\Throwable $e) {
            // ignore
        }

        return response()->json([
            'data' => [
                'api_key' => $apiKey ? [
                    'id'                    => $apiKey->id,
                    'name'                  => $apiKey->name,
                    'key_prefix'            => $apiKey->key_prefix,
                    'scopes'                => array_values(is_array($apiKey->scopes) ? $apiKey->scopes : []),
                    'rate_limit_per_minute' => (int) $apiKey->rate_limit_per_minute,
                    'expires_at'            => $apiKey->expires_at?->toIso8601String(),
                    'last_used_at'          => $apiKey->last_used_at?->toIso8601String(),
                    'usage_count'           => (int) $apiKey->usage_count,
                ] : null,
                'tenant' => [
                    'id'   => $tenantId,
                    'name' => $institutionName,
                ],
            ],
        ]);
    }

    /**
     * GET /api/v1/external/courses
     */
    public function courses(Request $request)
    {
        $query = Curso::query()->orderBy('id', 'desc');

        if ($search = trim((string) $request->input('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('nome', 'like', "%{$search}%")
                    ->orWhere('titulo', 'like', "%{$search}%")
                    ->orWhere('slug', 'like', "%{$search}%");
            });
        }

        if (($active = $this->normalizeFlag($request->input('active'))) !== null) {
            $query->where('ativo', $active);
        }

        if (($published = $this->normalizeFlag($request->input('published'))) !== null) {
            $query->where('publicar', $published);
        }

        if ($request->filled('category_id')) {
            $query->where('categoria_id', (int) $request->input('category_id'));
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (Curso $c) => $this->mapCourse($c, false)));
    }

    /**
     * GET /api/v1/external/courses/{id}
     */
    public function courseShow(Request $request, string $id)
    {
        $course = is_numeric($id)
            ? Curso::find((int) $id)
            : null;

        if (!$course) {
            $course = Curso::where('slug', $id)->first();
        }

        if (!$course) {
            return response()->json(['error' => 'Curso não encontrado.'], 404);
        }

        return response()->json(['data' => $this->mapCourse($course, true)]);
    }

    private function mapCourse(Curso $course, bool $detailed): array
    {
        $config = is_array($course->config) ? $course->config : (json_decode((string) ($course->config ?? '{}'), true) ?: []);
        $coverUrl = $config['cover']['url'] ?? $config['capa']['url'] ?? $config['image_url'] ?? $config['imagem'] ?? null;
        $bannerUrl = $config['banner']['url'] ?? $config['banner_url'] ?? null;

        $payload = [
            'id'              => $course->id,
            'name'            => $course->nome,
            'title'           => $course->titulo ?: $course->nome,
            'slug'            => $course->slug,
            'type'            => $course->tipo,
            'category'        => $course->categoria,
            'category_id'     => $course->categoria_id ? (int) $course->categoria_id : null,
            'active'          => $course->ativo === 's',
            'published'       => $course->publicar === 's',
            'featured'        => $course->destaque === 's',
            'price'           => $course->valor !== null ? (float) $course->valor : 0.0,
            'enrollment_fee'  => $course->inscricao !== null ? (float) $course->inscricao : 0.0,
            'installments'    => $course->parcelas !== null ? (int) $course->parcelas : 1,
            'duration'        => $course->duracao,
            'duration_unit'   => $course->unidade_duracao,
            'cover_url'       => is_string($coverUrl) ? $coverUrl : null,
            'banner_url'      => is_string($bannerUrl) ? $bannerUrl : null,
            'created_at'      => $course->created_at?->toIso8601String(),
            'updated_at'      => $course->updated_at?->toIso8601String(),
        ];

        if ($detailed) {
            $payload['description'] = $course->descricao;
            $payload['notes'] = $course->obs;
        }

        return $payload;
    }

    /**
     * GET /api/v1/external/classes
     */
    public function classes(Request $request)
    {
        $query = Turma::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->orderBy('id', 'desc');

        if ($request->filled('course_id')) {
            $query->where('id_curso', (int) $request->input('course_id'));
        }

        if (($active = $this->normalizeFlag($request->input('active'))) !== null) {
            $query->where('ativo', $active);
        }

        if ($search = trim((string) $request->input('search', ''))) {
            $query->where('nome', 'like', "%{$search}%");
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (Turma $t) => [
            'id'            => $t->id,
            'course_id'     => $t->id_curso ? (int) $t->id_curso : null,
            'name'          => $t->nome,
            'active'        => $t->ativo === 's',
            'starts_on'     => $t->inicio?->toDateString(),
            'ends_on'       => $t->fim?->toDateString(),
            'start_time'    => $t->hora_inicio ? Carbon::parse($t->hora_inicio)->format('H:i:s') : null,
            'end_time'      => $t->hora_fim ? Carbon::parse($t->hora_fim)->format('H:i:s') : null,
            'duration'      => $t->duracao,
            'duration_unit' => $t->unidade_duracao,
            'max_students'  => $t->max_alunos !== null ? (int) $t->max_alunos : null,
            'min_students'  => $t->min_alunos !== null ? (int) $t->min_alunos : null,
            'city'          => $t->Cidade,
            'notes'         => $t->obs,
            'created_at'    => $t->created_at?->toIso8601String(),
            'updated_at'    => $t->updated_at?->toIso8601String(),
        ]));
    }

    /**
     * GET /api/v1/external/clients
     */
    public function clients(Request $request)
    {
        $query = Client::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->orderByDesc('created_at');

        if ($search = trim((string) $request->input('search', ''))) {
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', "%{$search}%")
                    ->orWhere('email', 'like', "%{$search}%")
                    ->orWhere('cpf', 'like', "%{$search}%")
                    ->orWhere('cnpj', 'like', "%{$search}%")
                    ->orWhere('celular', 'like', "%{$search}%");
            });
        }

        if ($email = trim((string) $request->input('email', ''))) {
            $query->where('email', $email);
        }

        if ($cpf = preg_replace('/\D/', '', (string) $request->input('cpf', ''))) {
            $query->where('cpf', 'like', "%{$cpf}%");
        }

        if (($active = $this->normalizeFlag($request->input('active'))) !== null) {
            $query->where('ativo', $active);
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (Client $c) => $this->mapClient($c)));
    }

    /**
     * GET /api/v1/external/clients/{id}
     */
    public function clientShow(string $id)
    {
        $client = Client::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->find($id);

        if (!$client) {
            return response()->json(['error' => 'Cliente não encontrado.'], 404);
        }

        return response()->json(['data' => $this->mapClient($client)]);
    }

    /**
     * POST /api/v1/external/clients
     */
    public function clientStore(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'name'        => 'required|string|max:255',
            'email'       => 'required|email|max:255|unique:users,email',
            'cpf'         => 'nullable|string|max:20',
            'cnpj'        => 'nullable|string|max:25',
            'phone'       => 'nullable|string|max:30',
            'person_type' => 'nullable|in:pf,pj',
            'gender'      => 'nullable|string|max:20',
            'active'      => 'nullable|in:s,n',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error'  => 'Erro de validação.',
                'errors' => $validator->errors(),
            ], 422);
        }

        $client = new Client();
        $client->name = trim((string) $request->input('name'));
        $client->email = strtolower(trim((string) $request->input('email')));
        $client->cpf = $request->filled('cpf') ? preg_replace('/\D/', '', (string) $request->input('cpf')) : null;
        $client->cnpj = $request->filled('cnpj') ? preg_replace('/\D/', '', (string) $request->input('cnpj')) : null;
        $client->celular = $request->filled('phone') ? preg_replace('/\D/', '', (string) $request->input('phone')) : null;
        $client->tipo_pessoa = $request->input('person_type', 'pf');
        $client->genero = $request->input('gender');
        $client->ativo = $request->input('active', 's');
        $client->status = $client->ativo === 's' ? 'actived' : 'inactive';
        $client->permission_id = $this->clientPermissionId();
        $client->password = Hash::make(Str::random(32));
        $client->save();

        return response()->json([
            'message' => 'Cliente criado com sucesso.',
            'data'    => $this->mapClient($client),
        ], 201);
    }

    /**
     * PUT /api/v1/external/clients/{id}
     */
    public function clientUpdate(Request $request, string $id)
    {
        $client = Client::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->find($id);

        if (!$client) {
            return response()->json(['error' => 'Cliente não encontrado.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'name'   => 'sometimes|required|string|max:255',
            'email'  => ['sometimes', 'required', 'email', 'max:255', Rule::unique('users', 'email')->ignore($client->id)],
            'cpf'    => 'nullable|string|max:20',
            'cnpj'   => 'nullable|string|max:25',
            'phone'  => 'nullable|string|max:30',
            'gender' => 'nullable|string|max:20',
            'active' => 'nullable|in:s,n',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error'  => 'Erro de validação.',
                'errors' => $validator->errors(),
            ], 422);
        }

        if ($request->has('name')) {
            $client->name = trim((string) $request->input('name'));
        }
        if ($request->has('email')) {
            $client->email = strtolower(trim((string) $request->input('email')));
        }
        if ($request->has('cpf')) {
            $client->cpf = $request->filled('cpf') ? preg_replace('/\D/', '', (string) $request->input('cpf')) : null;
        }
        if ($request->has('cnpj')) {
            $client->cnpj = $request->filled('cnpj') ? preg_replace('/\D/', '', (string) $request->input('cnpj')) : null;
        }
        if ($request->has('phone')) {
            $client->celular = $request->filled('phone') ? preg_replace('/\D/', '', (string) $request->input('phone')) : null;
        }
        if ($request->has('gender')) {
            $client->genero = $request->input('gender');
        }
        if ($request->has('active') && $request->input('active') !== null) {
            $client->ativo = $request->input('active');
            $client->status = $client->ativo === 's' ? 'actived' : 'inactive';
        }

        $client->save();

        return response()->json([
            'message' => 'Cliente atualizado com sucesso.',
            'data'    => $this->mapClient($client),
        ]);
    }

    private function mapClient(Client $client): array
    {
        return [
            'id'          => $client->id,
            'name'        => $client->name,
            'email'       => $client->email,
            'cpf'         => $client->cpf,
            'cnpj'        => $client->cnpj,
            'phone'       => $client->celular,
            'person_type' => $client->tipo_pessoa,
            'gender'      => $client->genero,
            'active'      => $client->ativo === 's',
            'status'      => $client->status,
            'created_at'  => $client->created_at?->toIso8601String(),
            'updated_at'  => $client->updated_at?->toIso8601String(),
        ];
    }

    /**
     * GET /api/v1/external/enrollments
     */
    public function enrollments(Request $request)
    {
        $query = Matricula::with(['student:id,name,email', 'course:id,nome,titulo,slug'])
            ->orderByDesc('data');

        if ($request->filled('client_id')) {
            $query->where('id_cliente', (string) $request->input('client_id'));
        }
        if ($request->filled('course_id')) {
            $query->where('id_curso', (int) $request->input('course_id'));
        }
        if ($request->filled('class_id')) {
            $query->where('id_turma', (int) $request->input('class_id'));
        }
        if ($status = trim((string) $request->input('status', ''))) {
            $query->where('status', $status);
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (Matricula $m) => $this->mapEnrollment($m)));
    }

    /**
     * GET /api/v1/external/enrollments/{id}
     */
    public function enrollmentShow(int $id)
    {
        $enrollment = Matricula::with(['student:id,name,email', 'course:id,nome,titulo,slug'])->find($id);
        if (!$enrollment) {
            return response()->json(['error' => 'Matrícula não encontrada.'], 404);
        }

        return response()->json(['data' => $this->mapEnrollment($enrollment)]);
    }

    /**
     * POST /api/v1/external/enrollments
     */
    public function enrollmentStore(Request $request)
    {
        $clientPermId = $this->clientPermissionId();
        $validator = Validator::make($request->all(), [
            'client_id'   => [
                'required',
                'string',
                Rule::exists('users', 'id')->where(fn ($q) => $q->where('permission_id', $clientPermId)),
            ],
            'course_id'   => 'required|integer|exists:cursos,id',
            'class_id'    => 'nullable|integer|min:0',
            'status'      => 'nullable|string|max:30',
            'subtotal'    => 'nullable|numeric|min:0',
            'discount'    => 'nullable|numeric|min:0',
            'total'       => 'nullable|numeric|min:0',
            'valid_until' => 'nullable|date',
            'notes'       => 'nullable|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error'  => 'Erro de validação.',
                'errors' => $validator->errors(),
            ], 422);
        }

        $course = Curso::find((int) $request->input('course_id'));
        $subtotal = $request->has('subtotal') ? (float) $request->input('subtotal') : (float) ($course?->valor ?? 0);
        $discount = (float) ($request->input('discount') ?? 0);
        $total = $request->has('total') ? (float) $request->input('total') : max(0, $subtotal - $discount);

        $enrollment = Matricula::create([
            'id_cliente'      => (string) $request->input('client_id'),
            'id_curso'        => (int) $request->input('course_id'),
            'id_turma'        => (int) ($request->input('class_id') ?? 0),
            'status'          => (string) ($request->input('status') ?? 'a'),
            'ativo'           => 's',
            'subtotal'        => $subtotal,
            'desconto'        => $discount,
            'total'           => $total,
            'validade_acesso' => $request->input('valid_until') ?: null,
            'descricao'       => $request->input('notes'),
        ]);

        $enrollment->load(['student:id,name,email', 'course:id,nome,titulo,slug']);

        return response()->json([
            'message' => 'Matrícula criada com sucesso.',
            'data'    => $this->mapEnrollment($enrollment),
        ], 201);
    }

    /**
     * PATCH /api/v1/external/enrollments/{id}
     */
    public function enrollmentUpdate(Request $request, int $id)
    {
        $enrollment = Matricula::find($id);
        if (!$enrollment) {
            return response()->json(['error' => 'Matrícula não encontrada.'], 404);
        }

        $validator = Validator::make($request->all(), [
            'status'      => 'nullable|string|max:30',
            'class_id'    => 'nullable|integer|min:0',
            'valid_until' => 'nullable|date',
            'notes'       => 'nullable|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error'  => 'Erro de validação.',
                'errors' => $validator->errors(),
            ], 422);
        }

        if ($request->has('status') && $request->input('status') !== null) {
            $enrollment->status = (string) $request->input('status');
        }
        if ($request->has('class_id')) {
            $enrollment->id_turma = (int) ($request->input('class_id') ?? 0);
        }
        if ($request->has('valid_until')) {
            $enrollment->validade_acesso = $request->input('valid_until') ?: null;
        }
        if ($request->has('notes')) {
            $enrollment->descricao = $request->input('notes');
        }

        $enrollment->save();
        $enrollment->load(['student:id,name,email', 'course:id,nome,titulo,slug']);

        return response()->json([
            'message' => 'Matrícula atualizada com sucesso.',
            'data'    => $this->mapEnrollment($enrollment),
        ]);
    }

    private function mapEnrollment(Matricula $m): array
    {
        return [
            'id'           => $m->id,
            'client_id'    => $m->id_cliente,
            'client_name'  => $m->student?->name,
            'client_email' => $m->student?->email,
            'course_id'    => $m->id_curso ? (int) $m->id_curso : null,
            'course_title' => $m->course?->titulo ?: $m->course?->nome,
            'course_slug'  => $m->course?->slug,
            'class_id'     => $m->id_turma !== null ? (int) $m->id_turma : null,
            'status'       => $m->status,
            'active'       => $m->ativo === 's',
            'subtotal'     => $m->subtotal !== null ? (float) $m->subtotal : 0.0,
            'discount'     => $m->desconto !== null ? (float) $m->desconto : 0.0,
            'total'        => $m->total !== null ? (float) $m->total : 0.0,
            'valid_until'  => $m->validade_acesso?->toDateString(),
            'notes'        => $m->descricao,
            'created_at'   => $m->data ? Carbon::parse($m->data)->toIso8601String() : null,
            'updated_at'   => $m->atualizado ? Carbon::parse($m->atualizado)->toIso8601String() : null,
        ];
    }

    /**
     * GET /api/v1/external/products
     */
    public function products(Request $request)
    {
        $query = Product::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->orderByDesc('created_at');

        if ($search = trim((string) $request->input('search', ''))) {
            $query->where('post_title', 'like', "%{$search}%");
        }
        if ($category = trim((string) $request->input('category', ''))) {
            $query->where('guid', $category);
        }
        if ($status = trim((string) $request->input('status', ''))) {
            $query->where('post_status', $status);
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, function (Product $p) {
            $config = is_array($p->config) ? $p->config : [];
            return [
                'id'          => $p->ID,
                'name'        => $p->post_title,
                'slug'        => $p->post_name,
                'description' => $p->post_content,
                'category'    => $p->guid,
                'active'      => $p->post_status === 'publish',
                'cost_price'  => $p->post_value1 !== null ? (float) $p->post_value1 : 0.0,
                'sale_price'  => $p->post_value2 !== null ? (float) $p->post_value2 : 0.0,
                'stock'       => (int) ($p->comment_count ?? 0),
                'image_url'   => $config['image'] ?? null,
                'created_at'  => $p->created_at?->toIso8601String(),
                'updated_at'  => $p->updated_at?->toIso8601String(),
            ];
        }));
    }

    /**
     * GET /api/v1/external/services
     */
    public function services(Request $request)
    {
        $query = Service::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->orderBy('post_title');

        if ($search = trim((string) $request->input('search', ''))) {
            $query->where('post_title', 'like', "%{$search}%");
        }
        if ($status = trim((string) $request->input('status', ''))) {
            $query->where('post_status', $status);
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, function (Service $s) {
            $duration = null;
            try {
                $duration = AppointmentService::serviceDuration($s);
            } catch (\Throwable $e) {
                $duration = null;
            }

            return [
                'id'               => $s->ID,
                'name'             => $s->post_title,
                'slug'             => $s->post_name,
                'description'      => $s->post_content,
                'active'           => $s->post_status === 'publish',
                'price'            => $s->post_value1 !== null ? (float) $s->post_value1 : 0.0,
                'duration_minutes' => $duration,
                'created_at'       => $s->created_at?->toIso8601String(),
                'updated_at'       => $s->updated_at?->toIso8601String(),
            ];
        }));
    }

    /**
     * GET /api/v1/external/appointments
     */
    public function appointments(Request $request)
    {
        $query = Appointment::with(['service:ID,post_title', 'assignedUser:id,name'])
            ->orderByDesc('start_at');

        if ($status = trim((string) $request->input('status', ''))) {
            $query->where('status', $status);
        }
        if ($request->filled('service_id')) {
            $query->where('service_id', (int) $request->input('service_id'));
        }
        if ($dateFrom = $request->input('date_from')) {
            $query->where('start_at', '>=', Carbon::parse($dateFrom)->startOfDay());
        }
        if ($dateTo = $request->input('date_to')) {
            $query->where('start_at', '<=', Carbon::parse($dateTo)->endOfDay());
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (Appointment $a) => $this->mapAppointment($a)));
    }

    /**
     * POST /api/v1/external/appointments
     */
    public function appointmentStore(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'service_id'       => [
                'required',
                'integer',
                Rule::exists('posts', 'ID')->where(fn ($q) => $q->where('post_type', 'service')),
            ],
            'start_at'         => 'required|date',
            'duration_minutes' => 'nullable|integer|min:5|max:480',
            'client_name'      => 'nullable|string|max:255',
            'client_phone'     => 'nullable|string|max:40',
            'client_email'     => 'nullable|email|max:255',
            'client_id'        => 'nullable|string|exists:users,id',
            'assigned_to'      => 'nullable|string|exists:users,id',
            'notes'            => 'nullable|string|max:1000',
        ]);

        if ($validator->fails()) {
            return response()->json([
                'error'  => 'Erro de validação.',
                'errors' => $validator->errors(),
            ], 422);
        }

        $service = Service::find((int) $request->input('service_id'));
        $duration = (int) ($request->input('duration_minutes') ?? 60);
        if (!$request->filled('duration_minutes') && $service) {
            try {
                $duration = (int) AppointmentService::serviceDuration($service) ?: 60;
            } catch (\Throwable $e) {
                $duration = 60;
            }
        }

        $startAt = Carbon::parse((string) $request->input('start_at'));
        $endAt = $startAt->copy()->addMinutes($duration);

        $appointment = Appointment::create([
            'service_id'       => (int) $request->input('service_id'),
            'client_id'        => $request->input('client_id') ?: null,
            'assigned_to'      => $request->input('assigned_to') ?: null,
            'title'            => $service?->post_title ?: 'Agendamento via API',
            'start_at'         => $startAt,
            'end_at'           => $endAt,
            'duration_minutes' => $duration,
            'status'           => 'agendado',
            'source'           => 'api',
            'client_name'      => $request->input('client_name'),
            'client_phone'     => $request->input('client_phone'),
            'client_email'     => $request->input('client_email'),
            'notes'            => $request->input('notes'),
        ]);

        $appointment->load(['service:ID,post_title', 'assignedUser:id,name']);

        return response()->json([
            'message' => 'Agendamento criado com sucesso.',
            'data'    => $this->mapAppointment($appointment),
        ], 201);
    }

    private function mapAppointment(Appointment $a): array
    {
        return [
            'id'                => $a->id,
            'service_id'        => $a->service_id ? (int) $a->service_id : null,
            'service_name'      => $a->service?->post_title,
            'client_id'         => $a->client_id,
            'client_name'       => $a->client_name,
            'client_phone'      => $a->client_phone,
            'client_email'      => $a->client_email,
            'assigned_to'       => $a->assigned_to,
            'professional_name' => $a->assignedUser?->name,
            'title'             => $a->title,
            'start_at'          => $a->start_at?->toIso8601String(),
            'end_at'            => $a->end_at?->toIso8601String(),
            'duration_minutes'  => $a->duration_minutes !== null ? (int) $a->duration_minutes : null,
            'status'            => $a->status,
            'source'            => $a->source,
            'notes'             => $a->notes,
            'created_at'        => $a->created_at?->toIso8601String(),
            'updated_at'        => $a->updated_at?->toIso8601String(),
        ];
    }

    /**
     * GET /api/v1/external/financial/accounts
     */
    public function financialAccounts(Request $request)
    {
        $query = FinancialAccount::query()->orderByDesc('due_date');

        if ($type = trim((string) $request->input('type', ''))) {
            if (in_array($type, ['receivable', 'payable'], true)) {
                $query->where('type', $type);
            }
        }
        if ($status = trim((string) $request->input('status', ''))) {
            $query->where('status', $status);
        }
        if ($dueFrom = $request->input('due_from')) {
            $query->where('due_date', '>=', Carbon::parse($dueFrom)->toDateString());
        }
        if ($dueTo = $request->input('due_to')) {
            $query->where('due_date', '<=', Carbon::parse($dueTo)->toDateString());
        }
        if ($request->filled('client_id')) {
            $query->where('client_id', (string) $request->input('client_id'));
        }

        $paginated = $query->paginate($this->perPage($request));

        return response()->json($this->paginateEnvelope($paginated, fn (FinancialAccount $f) => [
            'id'              => $f->id,
            'type'            => $f->type,
            'status'          => $f->status,
            'description'     => $f->description,
            'amount'          => (float) ($f->amount ?? 0),
            'discount_amount' => (float) ($f->discount_amount ?? 0),
            'interest_amount' => (float) ($f->interest_amount ?? 0),
            'paid_amount'     => (float) ($f->paid_amount ?? 0),
            'due_date'        => $f->due_date?->toDateString(),
            'payment_date'    => $f->payment_date?->toDateString(),
            'payment_method'  => $f->payment_method,
            'client_id'       => $f->client_id,
            'customer_name'   => $f->customer_name,
            'supplier_name'   => $f->supplier_name,
            'invoice_number'  => $f->invoice_number,
            'installments'    => $f->installments !== null ? (int) $f->installments : 1,
            'category_id'     => $f->category_id ? (int) $f->category_id : null,
            'created_at'      => $f->created_at?->toIso8601String(),
            'updated_at'      => $f->updated_at?->toIso8601String(),
        ]));
    }

    /**
     * GET /api/v1/external/reports/summary
     */
    public function reportsSummary()
    {
        $clientsTotal = Client::query()
            ->where(function ($q) {
                $q->whereNull('deletado')->orWhere('deletado', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('excluido')->orWhere('excluido', '!=', 's');
            })
            ->count();

        $coursesTotal = Curso::query()->count();
        $enrollmentsTotal = Matricula::query()->count();
        $appointmentsTotal = Appointment::query()->count();

        $receivablePending = (float) FinancialAccount::query()
            ->where('type', 'receivable')
            ->whereIn('status', ['pending', 'overdue'])
            ->sum('amount');

        $payablePending = (float) FinancialAccount::query()
            ->where('type', 'payable')
            ->whereIn('status', ['pending', 'overdue'])
            ->sum('amount');

        return response()->json([
            'data' => [
                'clients_total'               => $clientsTotal,
                'courses_total'               => $coursesTotal,
                'enrollments_total'           => $enrollmentsTotal,
                'appointments_total'          => $appointmentsTotal,
                'financial_receivable_pending' => round($receivablePending, 2),
                'financial_payable_pending'    => round($payablePending, 2),
                'generated_at'                => now()->toIso8601String(),
            ],
        ]);
    }
}
