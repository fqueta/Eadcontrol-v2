<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Curso;
use App\Models\FinancialAccount;
use App\Models\Matricula;
use App\Models\Parcelamento;
use App\Models\Turma;
use App\Models\User;
use App\Services\PermissionService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Support\Facades\DB;
use App\Services\Qlib;
// Import removido: Str não é mais necessário

class MatriculaController extends Controller
{
    protected PermissionService $permissionService;
    public $default_funil_vendas_id;
    public $default_etapa_vendas_id;
    public $default_proposal_situacao_id;

    public function __construct()
    {
        $this->permissionService = new PermissionService();
        $this->default_funil_vendas_id = Qlib::qoption('default_funil_vendas_id');
        $this->default_etapa_vendas_id = Qlib::qoption('default_etapa_vendas_id');
        $this->default_proposal_situacao_id = Qlib::qoption('default_proposal_situacao_id');
    }
    //metodo para verificar se um usuario é cliente ou administrador
    private function isClient($user): bool
    {
        if($user['permission_id'] == (new ClientController())->cliente_permission_id){
            return true;
        }else{
            return false;
        }
    }
    /**
     * Lista matriculas com filtros simples e paginação.
     * List enrollments with basic filters and pagination.
     *
     * Filtros suportados via query:
     * - id_cliente, id_curso, id_responsavel, id_consultor, id_turma, status, funnel_id, stage_id|etapa
     * - course (nome ou tipo do curso, parcial), student (nome do usuário, parcial)
     * - search (trecho em descricao)
     *
     * Observação: colunas de filtro da tabela matriculas são sempre qualificadas
     * (ex.: matriculas.id_curso) para evitar ambiguidade em JOINs com cursos/turmas.
     *
     * PT: Suporta listar matrículas com `id_turma = 0` usando LEFT JOIN em turmas.
     * EN: Supports listing enrollments with `id_turma = 0` via LEFT JOIN on turmas.
     */
    public function index(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        // se o usuario não for um cliente valida permissão de view para ver as matriculas de todos os clientes
        if(!$this->isClient($user)){

            if (!$this->permissionService->isHasPermission('view')) {
                return response()->json(['error' => 'Acesso negado'], 403);
            }
        }
        $perPage = (int)($request->input('per_page', 10));
        $orderBy = $request->input('order_by', 'data');
        $order = $request->input('order', 'desc');
        // Qualificar coluna de ordenação para evitar ambiguidade em JOINs
        $orderByQualified = match ($orderBy) {
            'data' => 'matriculas.data',
            'curso_nome' => 'cursos.nome',
            'turma_nome' => 'turmas.nome',
            'cliente_nome' => 'users.name',
            'validade_acesso' => 'matriculas.validade_acesso',
            default => $orderBy,
        };

        $query = Matricula::join('cursos', 'matriculas.id_curso', '=', 'cursos.id')
            // LEFT JOIN permite incluir registros com id_turma = 0 (sem turma associada)
            ->leftJoin('turmas', 'matriculas.id_turma', '=', 'turmas.id')
            ->leftJoin('users', 'matriculas.id_cliente', '=', 'users.id')
            ->leftJoin('posts', 'matriculas.situacao_id', '=', 'posts.ID')
            ->select(
                'matriculas.*',
                'cursos.nome as curso_nome',
                'cursos.titulo as curso_titulo',
                'cursos.tipo as curso_tipo',
                'cursos.valor as curso_valor',
                'cursos.inscricao as curso_inscricao',
                'turmas.nome as turma_nome',
                'users.name as cliente_nome',
                'users.email as email',
                'users.celular as celular',
                'posts.post_title as situacao',
                'cursos.slug as curso_slug',
                'cursos.config as curso_config',
                'cursos.modulos as curso_modulos'
            )
            ->where(function($q) {
                $q->whereNull('matriculas.excluido')
                  ->orWhere('matriculas.excluido', '!=', 's');
            })
            ->orderBy($orderByQualified, $order);
        // pt-BR: Reforça o escopo para segurança e acesso universal na área do aluno (public=1).
        // en-US: Reinforce scope for security and universal access in the student area (public=1).
        $isStandardClient = $this->isClient($user);
        $isStudentArea = $request->input('public') === '1';

        if ($isStandardClient || $isStudentArea) {
            $query->where('matriculas.id_cliente', $user->id);
        }
        // Mapear alias de filtro: 'etapa' -> 'stage_id'
        $stageFilter = $request->filled('stage_id')
            ? $request->input('stage_id')
            : ($request->filled('etapa') ? $request->input('etapa') : null);
        // se tiver um filtro do campos situacao então de ser feito um join com a tabela posts e filtra post_name = a situação do filtro
        //converte cursos_config de json para array
        // $query->selectRaw('JSON_UNQUOTE(cursos_config) as curso_config');
        // dd($request->filled('situacao'));
        if ($request->filled('situacao')) {
            if ($request->input('situacao') == 'mat') {
                if (!$request->filled('situacao_id')) {
                    $query->where('posts.post_name', '!=', 'int');
                }
            } else {
                $query->where('posts.post_name', $request->input('situacao'));
            }
        }
        if ($request->filled('situacao_id')) {
            $sitVal = $request->input('situacao_id');
            if (is_array($sitVal)) {
                $query->whereIn('matriculas.situacao_id', array_filter($sitVal));
            } elseif (is_string($sitVal) && str_contains($sitVal, ',')) {
                $ids = array_filter(array_map('trim', explode(',', $sitVal)));
                $query->whereIn('matriculas.situacao_id', $ids);
            } else {
                $query->where('matriculas.situacao_id', $sitVal);
            }
        }

        // Qualificar colunas para evitar ambiguidade: sempre usar prefixo da tabela
        $filterColumnMap = [
            'id_cliente'    => 'matriculas.id_cliente',
            'id_curso'      => 'matriculas.id_curso',
            'id_responsavel'=> 'matriculas.id_responsavel',
            'id_consultor'  => 'matriculas.id_consultor',
            'id_turma'      => 'matriculas.id_turma',
            'status'        => 'matriculas.status',
            'ativo'         => 'matriculas.ativo',
            'funnel_id'     => 'matriculas.funnel_id',
        ];
        foreach ($filterColumnMap as $field => $column) {
            if ($request->filled($field)) {
                $query->where($column, $request->input($field));
            }
        }
        if ($stageFilter !== null) {
            $query->where('matriculas.stage_id', $stageFilter);
        }

        // Filtro genérico por descrição da matrícula, nome do aluno, curso ou ID
        if ($request->filled('search')) {
            $search = $request->input('search');
            $query->where(function($q) use ($search) {
                $q->where('matriculas.descricao', 'like', "%$search%")
                  ->orWhere('users.name', 'like', "%$search%")
                  ->orWhere('cursos.nome', 'like', "%$search%")
                  ->orWhere('matriculas.id', 'like', "%$search%");
            });
        }

        // Filtro por curso: nome ou tipo (parcial)
        // EN: Filter by course: name or type (partial match)
        if ($request->filled('course')) {
            $courseTerm = trim((string)$request->input('course'));
            if ($courseTerm !== '') {
                $query->where(function($q) use ($courseTerm) {
                    $q->where('cursos.nome', 'like', "%$courseTerm%")
                      ->orWhere('cursos.tipo', 'like', "%$courseTerm%");
                });
            }
        }

        // Filtro por aluno/estudante: nome do usuário (parcial)
        // EN: Filter by student: user name (partial match)
        if ($request->filled('student')) {
            $studentTerm = trim((string)$request->input('student'));
            if ($studentTerm !== '') {
                $query->where(function($q) use ($studentTerm) {
                    $q->where('users.name', 'like', "%$studentTerm%")
                      ->orWhere('users.email', 'like', "%$studentTerm%");
                });
            }
        }

        // Filtro por status de validade de acesso
        if ($request->filled('access_status')) {
            $this->applyAccessStatusFilter($query, (string) $request->input('access_status'));
        }

        // Filtro por status de download do certificado
        if ($request->filled('certificate_downloaded')) {
            $certFilter = strtolower(trim((string) $request->input('certificate_downloaded')));
            try {
                if (\Illuminate\Support\Facades\Schema::hasTable('certificate_downloads')) {
                    if (in_array($certFilter, ['yes', 's', '1', 'true'], true)) {
                        $query->whereExists(function ($sub) {
                            $sub->select(DB::raw(1))
                                ->from('certificate_downloads')
                                ->whereColumn('certificate_downloads.matricula_id', 'matriculas.id');
                        });
                    } elseif ($certFilter === 'student') {
                        $query->whereExists(function ($sub) {
                            $sub->select(DB::raw(1))
                                ->from('certificate_downloads')
                                ->whereColumn('certificate_downloads.matricula_id', 'matriculas.id')
                                ->where('certificate_downloads.actor_role', 'student');
                        });
                    } elseif (in_array($certFilter, ['no', 'n', '0', 'false'], true)) {
                        $query->whereNotExists(function ($sub) {
                            $sub->select(DB::raw(1))
                                ->from('certificate_downloads')
                                ->whereColumn('certificate_downloads.matricula_id', 'matriculas.id');
                        });
                    }
                }
            } catch (\Throwable $e) {
                // Ignora filtro se tabela ainda não existir no tenant
            }
        }

        $items = $query->paginate($perPage);

        // Carrega estatísticas de download de certificado em uma única consulta para a página atual
        $certStatsMap = [];
        try {
            $pageIds = $items->getCollection()->pluck('id')->all();
            if (!empty($pageIds) && \Illuminate\Support\Facades\Schema::hasTable('certificate_downloads')) {
                $certRows = DB::table('certificate_downloads')
                    ->whereIn('matricula_id', $pageIds)
                    ->selectRaw("
                        matricula_id,
                        COUNT(*) as total_downloads,
                        SUM(CASE WHEN actor_role = 'student' THEN 1 ELSE 0 END) as student_downloads,
                        MIN(downloaded_at) as first_downloaded_at,
                        MAX(downloaded_at) as last_downloaded_at
                    ")
                    ->groupBy('matricula_id')
                    ->get();

                foreach ($certRows as $cr) {
                    $certStatsMap[(int) $cr->matricula_id] = $cr;
                }
            }
        } catch (\Throwable $e) {
            $certStatsMap = [];
        }

        // Anexar metacampos a cada item paginado
        $items->getCollection()->transform(function ($item) use ($certStatsMap) {
            $item->meta = $this->getAllMatriculaMeta($item->id);
            //converte curso_config de json para array
            $item->curso_config = json_decode($item->curso_config, true);

            $cs = $certStatsMap[(int) $item->id] ?? null;
            $item->certificate_downloaded = $cs ? ((int) $cs->total_downloads > 0) : false;
            $item->certificate_downloads_count = $cs ? (int) $cs->total_downloads : 0;
            $item->certificate_student_downloads_count = $cs ? (int) $cs->student_downloads : 0;
            $item->certificate_first_downloaded_at = ($cs && !empty($cs->first_downloaded_at))
                ? \Carbon\Carbon::parse((string) $cs->first_downloaded_at, 'UTC')->setTimezone('America/Sao_Paulo')->toIso8601String()
                : null;
            $item->certificate_last_downloaded_at = ($cs && !empty($cs->last_downloaded_at))
                ? \Carbon\Carbon::parse((string) $cs->last_downloaded_at, 'UTC')->setTimezone('America/Sao_Paulo')->toIso8601String()
                : null;
            
            // Calcular o progresso geral do aluno no curso de forma dinâmica
            try {
                $mods = is_string($item->curso_modulos) ? json_decode($item->curso_modulos, true) : $item->curso_modulos;
                $mods = is_array($mods) ? $mods : [];
                $activityIds = [];
                foreach ($mods as $module) {
                    if (isset($module['atividades']) && is_array($module['atividades'])) {
                        foreach ($module['atividades'] as $act) {
                            $raw = is_array($act) ? ($act['activity_id'] ?? $act['id'] ?? null) : null;
                            if (is_numeric($raw)) {
                                $activityIds[] = (int)$raw;
                            }
                        }
                    }
                }
                $activityIds = array_values(array_unique($activityIds));
                $total = count($activityIds);
                if ($total > 0) {
                    $completed = \App\Models\ActivityProgress::where('id_matricula', $item->id)
                        ->whereIn('activity_id', $activityIds)
                        ->where('completed', true)
                        ->count();
                    $prog = (int)round(($completed / $total) * 100);
                } else {
                    $prog = 0;
                }
            } catch (\Throwable $e) {
                $prog = 0;
            }
            $item->progresso = $prog;
            $meta = $item->meta;
            if (is_array($meta)) {
                $meta['progresso'] = $prog;
                $item->meta = $meta;
            }
            
            return $item;
        });
        return response()->json($items);
    }
    /**
     * Metodos para o mapeamento de campos de entrada
     */
    private function mapFields(Request $request): array
    {
        $data = $request->all();

        // Mapear alias de campo: 'etapa' -> 'stage_id'
        if (array_key_exists('etapa', $data) && !array_key_exists('stage_id', $data)) {
            $data['stage_id'] = $data['etapa'];
            unset($data['etapa']);
        }

        return $data;
    }
    /**
     * Mapeia campos de saída: 'stage_id' -> 'etapa'
     */
    private function mapOutputFields(array $data): array
    {
        // Mapear alias de campo: 'stage_id' -> 'etapa'
        if (array_key_exists('stage_id', $data) && !array_key_exists('etapa', $data)) {
            $data['etapa'] = $data['stage_id'];
            unset($data['stage_id']);
        }
        //expoe os dados do cadastro do cliente na matrícula
        if(isset($data['id_cliente'])){
            $cliente = User::find($data['id_cliente']);
            $data['cliente'] = $cliente ? $cliente->toArray() : null;
        }
        //expoe os dados do cadastro do curso na matrícula
        if(isset($data['id_curso'])){
            $curso = Curso::find($data['id_curso']);
            $data['curso'] = $curso ? $curso->toArray() : null;
        }
        //expoe os dados do cadastro do responsável na matrícula
        if(isset($data['id_responsavel'])){
            $responsavel = User::find($data['id_responsavel']);
            $data['responsavel'] = $responsavel ? $responsavel->toArray() : null;
        }
        //expoe os dados do cadastro da turma na matrícula
        if(isset($data['id_turma'])){
            $turma = Turma::find($data['id_turma']);
            $data['turma'] = $turma ? $turma->toArray() : null;
        }

        return $data;
    }

    /**
     * Extrai metacampos do request.
     * EN: Extract meta fields from the request.
     *
     * Aceita:
     * - Campo raiz `meta` como array ou JSON string
     * - Chaves avulsas com prefixo `meta_` (ex.: `meta_origem`)
     * Retorna array `meta_key => meta_value`.
     */
    private function extractMetaFromRequest(Request $request): array
    {
        $meta = [];

        // Campo raiz "meta"
        if ($request->has('meta')) {
            $raw = $request->input('meta');
            if (is_array($raw)) {
                $meta = $raw;
            } elseif (is_string($raw) && trim($raw) !== '') {
                $decoded = json_decode($raw, true);
                if (is_array($decoded)) {
                    $meta = $decoded;
                }
            }
        }

        // Prefixo meta_
        foreach ($request->all() as $key => $value) {
            if (is_string($key) && str_starts_with($key, 'meta_')) {
                $cleanKey = substr($key, 5);
                if ($cleanKey === '') {
                    continue;
                }
                $meta[$cleanKey] = $value;
            }
        }

        // Normalizar valores: arrays -> JSON, strings aparadas
        $normalized = [];
        foreach ($meta as $k => $v) {
            $normalized[$k] = is_array($v) ? json_encode($v) : (is_string($v) ? trim($v) : $v);
        }

        return $normalized;
    }

    /**
     * Persiste metacampos para matrícula usando Qlib::update_matriculameta.
     * EN: Persist meta fields for enrollment via Qlib::update_matriculameta.
     */
    private function persistMatriculaMeta(int|string $matriculaId, array $meta): void
    {
        if (!$matriculaId || empty($meta)) {
            return;
        }
        foreach ($meta as $metaKey => $metaValue) {
            if ($metaKey !== null && $metaKey !== '' && $metaValue !== null && $metaValue !== '') {
                Qlib::update_matriculameta($matriculaId, $metaKey, (string) $metaValue);
            }
        }
    }

    /**
     * Carrega todos os metacampos de uma matrícula e retorna como array associativo.
     * EN: Load all meta fields for an enrollment and return as associative array.
     */
    private function getAllMatriculaMeta(int|string $matriculaId): array
    {
        $out = [];
        if (!$matriculaId) {
            return $out;
        }
        $rows = DB::table('matriculameta')
            ->where('matricula_id', $matriculaId)
            ->select('meta_key', 'meta_value')
            ->get();
        foreach ($rows as $row) {
            $val = $row->meta_value;
            $decoded = null;
            if (is_string($val)) {
                $trimmed = trim($val);
                if ($trimmed !== '') {
                    $decoded = json_decode($trimmed, true);
                }
            }
            $out[$row->meta_key] = is_array($decoded) ? $decoded : $val;
        }
        return $out;
    }

    /**
     * Valida dados do cadastro de matrícula (store/update base).
     * Validate enrollment payload (store/update base).
     */
    private function rules(bool $update = false): array
    {
        $base = [
            // IDs devem existir nas tabelas correspondentes.
            // Valida diretamente em users com permission_id = 7.
            'id_cliente' => [$update ? 'sometimes' : 'required', 'uuid', 'exists:users,id,permission_id,7'],
            'id_curso' => [$update ? 'sometimes' : 'required', 'integer', 'exists:cursos,id'],
            'id_responsavel' => ['nullable', 'uuid'],
            'id_consultor' => ['nullable', 'uuid'],
            // Permitir salvar com turma = 0 ou sem turma definida (id_turma = 0).
            // EN: Allow saving with class (turma) = 0 or without defined turma.
            'id_turma' => [
                $update ? 'sometimes' : 'nullable',
                'integer',
                function ($attribute, $value, $fail) {
                    $intVal = (int) $value;
                    if ($intVal === 0) {
                        return; // 0 é permitido sem validação de existência
                    }
                    if (!\App\Models\Turma::where('id', $intVal)->exists()) {
                        $fail('O campo id turma selecionado é inválido.');
                    }
                },
            ],
            // Situação da matrícula: referência para posts (situacao_matricula)
            'situacao_id' => ['nullable', 'integer', Rule::exists('posts','ID')->where(function($q){ $q->where('post_type','situacao_matricula'); })],
            'descricao' => ['nullable', 'string'],
            // Status da matrícula: 'a' (Atendimento), 'g' (Ganho), 'p' (Perda)
            // EN: Enrollment status: 'a' (Attendance), 'g' (Won), 'p' (Lost)
            'status' => ['nullable', 'string', Rule::in(['a','g','p'])],
            // Ativo: 's' (ativo) ou 'n' (inativo). Opcional no store, às vezes no update.
            'ativo' => [$update ? 'sometimes' : 'nullable', 'string', Rule::in(['s','n'])],
            'config' => ['nullable', 'array'],
            'tags' => ['nullable', 'array'],
            'stage_id' => ['nullable', 'integer', 'exists:stages,id'],
            'funnel_id' => ['nullable', 'integer'],
            'desconto' => ['nullable', 'numeric'],
            'combustivel' => ['nullable', 'numeric'],
            'subtotal' => ['nullable', 'numeric'],
            'total' => ['nullable', 'numeric'],
            'orc'   => ['nullable', 'array'],
            'validade_acesso' => ['nullable', 'date'],
            // Parcelamentos vinculados ao curso da matrícula (máximo 2)
            'parcelamento_ids' => ['nullable', 'array', 'max:2'],
            'parcelamento_ids.*' => ['integer', 'exists:parcelamentos,id'],
            // Faturas a serem geradas automaticamente no contas a receber
            // PT: Array de faturas para criar registros em financial_accounts vinculados à matrícula
            'invoices' => ['nullable', 'array'],
            'invoices.*.id' => ['nullable'],
            'invoices.*.amount' => ['required', 'numeric', 'min:0'],
            'invoices.*.due_date' => ['required', 'date'],
            'invoices.*.payment_method' => ['nullable', 'string'],
            'invoices.*.description' => ['nullable', 'string', 'max:500'],
            'invoices.*.installment_type' => ['nullable', 'string'],
            'invoices.*.installment_index' => ['nullable', 'integer'],
            'invoice_sync_mode' => ['nullable', 'string', Rule::in(['replace_pending', 'append', 'clear_pending'])],
        ];

        return $base;
    }

    /**
     * Verifica se um valor parece ser um UUID (v4).
     * Checks whether a value looks like a UUID (v4).
     */
    // Função removida: não usamos mais UUID para users.id

    /**
     * Normaliza payload: mapeia aliases (etapa -> stage_id) e sanitiza.
     * Normalize payload: map aliases (etapa -> stage_id) and sanitize values.
     */
    private function normalizePayload(array $data): array
    {
        // alias do campo "funnil_id" -> "funnel_id"
        if (array_key_exists('funnil_id', $data) && !array_key_exists('funnel_id', $data)) {
            $data['funnel_id'] = $data['funnil_id'];
            unset($data['funnil_id']);
        }
        // alias do campo "funell_id" -> "funnel_id" (variação)
        if (array_key_exists('funell_id', $data) && !array_key_exists('funnel_id', $data)) {
            $data['funnel_id'] = $data['funell_id'];
            unset($data['funell_id']);
        }
        // alias "Descricao" -> "descricao"
        if (array_key_exists('Descricao', $data) && !array_key_exists('descricao', $data)) {
            $data['descricao'] = $data['Descricao'];
            unset($data['Descricao']);
        }
        // alias "obs" -> "descricao" quando ausente
        if (array_key_exists('obs', $data) && !array_key_exists('descricao', $data)) {
            $data['descricao'] = $data['obs'];
            unset($data['obs']);
        }
        // Remove stage_id se for inválido ou vazio para evitar erro de validação (exists)
        // Permite null explícito (significa remover do flow)
        if (array_key_exists('stage_id', $data)) {
            if ($data['stage_id'] !== null && (empty($data['stage_id']) || !\App\Models\Stage::where('id', $data['stage_id'])->exists())) {
                unset($data['stage_id']);
                unset($data['funnel_id']);
            }
        }
        // alias "etapa" -> "stage_id"
        if (array_key_exists('etapa', $data) && !array_key_exists('stage_id', $data)) {
            $data['stage_id'] = $data['etapa'];
            unset($data['etapa']);
        }
        // strings vazias -> null para campos numéricos e chaveados
        foreach (['status','ativo','stage_id','funnel_id','situacao_id','validade_acesso'] as $k) {
            if (array_key_exists($k, $data) && is_string($data[$k]) && trim($data[$k]) === '') {
                $data[$k] = null;
            }
        }
        // normalizar situacao_id: '0' ou vazio -> colocalar id da proposta padrão; caso contrário, inteiro

        if (array_key_exists('situacao_id', $data)) {
            $vs = trim((string)$data['situacao_id']);
            if ($vs === '' || $vs === '0') {
                $data['situacao_id'] = $this->default_proposal_situacao_id;
            } elseif (is_numeric($vs)) {
                $data['situacao_id'] = (int)$vs;
            }
        }
        foreach (['desconto','combustivel','subtotal','total'] as $k) {
            if (array_key_exists($k, $data)) {
                $v = $data[$k];
                if (is_string($v)) {
                    $v = str_replace([','], ['.'], trim($v));
                    $data[$k] = ($v === '' ? null : (float)$v);
                }
            }
        }
        // Normalizar id_responsavel: '0' ou vazio -> null
        if (array_key_exists('id_responsavel', $data)) {
            $vr = trim((string)$data['id_responsavel']);
            if ($vr === '' || $vr === '0') {
                $data['id_responsavel'] = null;
            }
        }
        // Normalizar id_turma: aceitar "0", vazio, null ou "none" como 0
        // EN: Normalize id_turma: default to 0 if omitted, empty, null or 'none'
        if (array_key_exists('id_turma', $data)) {
            $vt = trim((string)$data['id_turma']);
            if ($vt === '' || $vt === '0' || $vt === 'null' || $vt === 'none' || $data['id_turma'] === null) {
                $data['id_turma'] = 0;
            } else {
                $data['id_turma'] = (int) $vt;
            }
        } else {
            $data['id_turma'] = 0;
        }
        // Garantir string aparada para id_cliente
        if (array_key_exists('id_cliente', $data)) {
            $data['id_cliente'] = trim((string)$data['id_cliente']);
        }
        // Consolidar extras em config
        $config = [];
        if (array_key_exists('config', $data)) {
            if (is_array($data['config'])) {
                $config = $data['config'];
            } elseif (is_string($data['config']) && $data['config'] !== '') {
                $decoded = json_decode($data['config'], true);
                $config = is_array($decoded) ? $decoded : [];
            }
        }
        if (array_key_exists('consultor', $data)) {
            $config['consultor'] = $data['consultor'];
            unset($data['consultor']);
        }
        if (array_key_exists('situacao', $data)) {
            $config['situacao'] = $data['situacao'];
            unset($data['situacao']);
        }
        if (array_key_exists('inscricao', $data)) {
            $insc = str_replace([','], ['.'], trim((string)$data['inscricao']));
            $config['inscricao'] = ($insc === '' ? null : (float)$insc);
            unset($data['inscricao']);
        }
        if (array_key_exists('token', $data)) {
            $config['token'] = $data['token'];
            unset($data['token']);
        }
        if (array_key_exists('tag[]', $data)) {
            $tags = $data['tag[]'];
            $config['tags'] = is_array($tags) ? $tags : [$tags];
            unset($data['tag[]']);
        }
        $data['config'] = $config;
        return $data;
    }

    /**
     * Cria uma nova matrícula.
     * Create a new enrollment.
     */
    public function store(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('create')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        // Antes do validador: capturar metacampos do payload
        $requestMeta = $this->extractMetaFromRequest($request);

        $input = $this->normalizePayload($request->all());
        $validator = Validator::make($input, $this->rules(false));
        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação',
                'errors' => $validator->errors(),
            ], 422);
        }
        $validated = $validator->validated();

        // Pós-validação removida: validação via regra exists já garante integridade

        $matricula = new Matricula();
        // Se o stage_id não foi informado ou é inválido, usar o default dinâmico (Funil de Vendas)
        if (!array_key_exists('stage_id', $validated) || empty($validated['stage_id'])) {
            $defaultStageId = $this->default_etapa_vendas_id;
            
            // Verifica se o ID configurado como padrão realmente existe
            if (!$defaultStageId || !\App\Models\Stage::where('id', $defaultStageId)->exists()) {
                // Se não existe (ex: após rodar seeder), busca o primeiro stage do "Funil de Vendas"
                $vendasFunnel = \App\Models\Funnel::where('name', 'like', '%Vendas%')->first();
                if ($vendasFunnel) {
                    $firstStage = $vendasFunnel->stages()->orderBy('order')->first();
                    if ($firstStage) {
                        $defaultStageId = $firstStage->id;
                        $matricula->funnel_id = $vendasFunnel->id;
                    }
                }
            }

            $matricula->stage_id = $defaultStageId;
        }

        // Se o funnel_id não foi informado, inferir do stage_id
        if (!array_key_exists('funnel_id', $validated) || empty($validated['funnel_id'])) {
            if ($matricula->stage_id) {
                $stage = \App\Models\Stage::find($matricula->stage_id);
                if ($stage) {
                    $matricula->funnel_id = $stage->funnel_id;
                }
            } else {
                $matricula->funnel_id = $this->default_funil_vendas_id;
            }
        }
        
        $matricula->fill($validated);

        // Preencher automaticamente subtotal e total com base no Curso caso não informados
        if ((empty($matricula->total) || (float)$matricula->total === 0.0) && !empty($matricula->id_curso)) {
            $cursoModel = Curso::find($matricula->id_curso);
            if ($cursoModel) {
                $valorLimpo = preg_replace('/[^\d.]/', '', str_replace(',', '.', (string)($cursoModel->valor ?? '')));
                $inscricaoLimpa = preg_replace('/[^\d.]/', '', str_replace(',', '.', (string)($cursoModel->inscricao ?? '')));
                $cursoSubtotal = is_numeric($valorLimpo) ? (float)$valorLimpo : 0.0;
                $cursoInscricao = is_numeric($inscricaoLimpa) ? (float)$inscricaoLimpa : 0.0;
                $cursoTotal = $cursoSubtotal + $cursoInscricao;

                if (empty($matricula->subtotal) || (float)$matricula->subtotal === 0.0) {
                    $matricula->subtotal = number_format($cursoSubtotal, 2, '.', '');
                }
                $matricula->total = number_format($cursoTotal, 2, '.', '');
            }
        }

        // Garantir que a situação_id seja definida para Interessado (default proposal / lead) se não informada ou vazia
        if (empty($matricula->situacao_id)) {
            $interessadoSitId = $this->default_proposal_situacao_id;
            if (!$interessadoSitId || !\DB::table('posts')->where('ID', $interessadoSitId)->where('post_type', 'situacao_matricula')->exists()) {
                $found = \DB::table('posts')
                    ->where('post_type', 'situacao_matricula')
                    ->where(function($q) {
                        $q->where('post_name', 'int')
                          ->orWhere('post_title', 'like', '%Interessado%');
                    })
                    ->first();
                if ($found) {
                    $interessadoSitId = $found->ID;
                }
            }
            if ($interessadoSitId) {
                $matricula->situacao_id = $interessadoSitId;
            }
        }

        $matricula->save();

        // Vincular parcelamentos do curso (até 2), garantindo compatibilidade com o curso da matrícula
        if (array_key_exists('parcelamento_ids', $validated) && is_array($validated['parcelamento_ids'])) {
            $ids = array_unique(array_filter($validated['parcelamento_ids'], fn($v) => is_numeric($v)));
            if (!empty($ids)) {
                $validIds = Parcelamento::whereIn('id', $ids)
                    ->where('id_curso', $matricula->id_curso)
                    ->where('ativo', 's')
                    ->pluck('id')
                    ->all();
                $matricula->parcelamentos()->sync($validIds);
            }
        }

        // Após criação: persistir metacampos capturados
        if (!empty($requestMeta)) {
            $this->persistMatriculaMeta($matricula->id, $requestMeta);
        }

        // Gerar faturas no contas a receber, se informado no payload
        if (array_key_exists('invoices', $validated) && is_array($validated['invoices'])) {
            $this->generateInvoices($matricula, $validated['invoices']);
        } elseif (!empty($requestMeta)) {
            // Auto-gerar faturas com base nos metadados de parcelamento
            $this->autoGenerateInvoicesFromMeta($matricula, $requestMeta, $validated);
        }

        // pt-BR: Alerta opcional por WhatsApp para administradores.
        //        Criada já como matriculada = venda; caso contrário, nova proposta.
        // en-US: Optional WhatsApp alert for admins.
        //        Created already enrolled = sale; otherwise, new proposal.
        try {
            $situacaoName = $matricula->situacao_id
                ? DB::table('posts')->where('ID', $matricula->situacao_id)->value('post_name')
                : null;
            $isEnrolled = $situacaoName
                && \Illuminate\Support\Str::startsWith(strtolower((string) $situacaoName), 'mat');

            $notifier = app(\App\Services\Whatsapp\WhatsappAdminNotifier::class);

            if ($isEnrolled) {
                $notifier->notifySale($matricula, 'manual');
            } else {
                $notifier->notifyEnrollment($matricula);
            }
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Erro ao enfileirar alerta de nova matrícula via WhatsApp: ' . $e->getMessage());
        }

        return response()->json($matricula, 201);
    }

    /**
     * Mostra uma matrícula.
     * Show single enrollment.
     *
     * PT: Suporta `id_turma = 0` usando LEFT JOIN em turmas.
     * EN: Supports `id_turma = 0` via LEFT JOIN on turmas.
     */
    public function show(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        $isClient = $this->isClient($user);
        if (!$isClient && !$this->permissionService->isHasPermission('view')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::join('cursos', 'matriculas.id_curso', '=', 'cursos.id')
            // LEFT JOIN permite incluir registros com id_turma = 0 (sem turma associada)
            ->leftJoin('turmas', 'matriculas.id_turma', '=', 'turmas.id')
            ->leftJoin('users', 'matriculas.id_cliente', '=', 'users.id')
            ->leftJoin('users as consultores', 'matriculas.id_consultor', '=', 'consultores.id')
            ->leftJoin('posts', 'matriculas.situacao_id', '=', 'posts.ID')
            ->select(
                'matriculas.*', 
                'cursos.nome as curso_nome',
                'cursos.titulo as curso_titulo',
                'cursos.tipo as curso_tipo', 
                'cursos.valor as curso_valor',
                'cursos.inscricao as curso_inscricao',
                'turmas.nome as turma_nome', 
                'users.name as cliente_nome',
                'users.email as email',
                'consultores.name as consultor_nome',
                'posts.post_title as situacao',
                'cursos.modulos as curso_modulos'
            )
            ->findOrFail($id);

        if ($isClient && (string) $matricula->id_cliente !== (string) $user->id) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $data = $matricula->toArray();
        $data['meta'] = $this->getAllMatriculaMeta($matricula->id);
        $cfg = is_array($data['config'] ?? null) ? $data['config'] : (json_decode((string)($data['config'] ?? '{}'), true) ?: []);
        if (!isset($data['inscricao']) || $data['inscricao'] === null || $data['inscricao'] === '') {
            $data['inscricao'] = $cfg['inscricao'] ?? $data['curso_inscricao'] ?? 0;
        }
        
        // Calcular o progresso geral do aluno no curso de forma dinâmica
        try {
            $mods = is_string($matricula->curso_modulos) ? json_decode($matricula->curso_modulos, true) : $matricula->curso_modulos;
            $mods = is_array($mods) ? $mods : [];
            $activityIds = [];
            foreach ($mods as $module) {
                if (isset($module['atividades']) && is_array($module['atividades'])) {
                    foreach ($module['atividades'] as $act) {
                        $raw = is_array($act) ? ($act['activity_id'] ?? $act['id'] ?? null) : null;
                        if (is_numeric($raw)) {
                            $activityIds[] = (int)$raw;
                        }
                    }
                }
            }
            $activityIds = array_values(array_unique($activityIds));
            $total = count($activityIds);
            if ($total > 0) {
                $completed = \App\Models\ActivityProgress::where('id_matricula', $matricula->id)
                    ->whereIn('activity_id', $activityIds)
                    ->where('completed', true)
                    ->count();
                $prog = (int)round(($completed / $total) * 100);
            } else {
                $prog = 0;
            }
        } catch (\Throwable $e) {
            $prog = 0;
        }
        $data['progresso'] = $prog;
        if (is_array($data['meta'])) {
            $data['meta']['progresso'] = $prog;
        }

        // Expor parcelamentos vinculados via pivot
        $data['parcelamentos'] = Parcelamento::join('matricula_parcelamento', 'parcelamentos.id', '=', 'matricula_parcelamento.parcelamento_id')
            ->where('matricula_parcelamento.matricula_id', $matricula->id)
            ->select('parcelamentos.*')
            ->get()
            ->toArray();

        // Buscar faturas locais no contas a receber associadas a esta matrícula
        $data['financial_invoices'] = \App\Models\FinancialAccount::withoutGlobalScopes()
            ->where('config->matricula_id', $matricula->id)
            ->orderBy('due_date', 'asc')
            ->get()
            ->toArray();

        // Logs de automação de etapas
        try {
            $data['stage_logs'] = \App\Models\MatriculaStageLog::where('matricula_id', $matricula->id)
                ->orderByDesc('created_at')
                ->limit(20)
                ->get()
                ->toArray();
        } catch (\Throwable $e) {
            $data['stage_logs'] = [];
        }

        // Auditoria de downloads do certificado
        try {
            if (\Illuminate\Support\Facades\Schema::hasTable('certificate_downloads')) {
                $summaryRow = DB::table('certificate_downloads')
                    ->where('matricula_id', $matricula->id)
                    ->selectRaw("
                        COUNT(*) as total_downloads,
                        SUM(CASE WHEN actor_role = 'student' THEN 1 ELSE 0 END) as student_downloads,
                        SUM(CASE WHEN actor_role = 'admin' THEN 1 ELSE 0 END) as admin_downloads,
                        SUM(CASE WHEN actor_role = 'public' THEN 1 ELSE 0 END) as public_downloads,
                        MIN(downloaded_at) as first_downloaded_at,
                        MAX(downloaded_at) as last_downloaded_at
                    ")->first();

                $fmtDt = function ($raw) {
                    if (empty($raw)) {
                        return [null, null];
                    }
                    $dt = \Carbon\Carbon::parse((string) $raw, 'UTC')->setTimezone('America/Sao_Paulo');
                    return [$dt->toIso8601String(), $dt->format('d/m/Y H:i')];
                };

                [$firstIso, $firstBr] = $fmtDt($summaryRow->first_downloaded_at ?? null);
                [$lastIso, $lastBr] = $fmtDt($summaryRow->last_downloaded_at ?? null);
                $totalDownloads = (int) ($summaryRow->total_downloads ?? 0);

                $data['certificate_downloads_summary'] = [
                    'downloaded' => $totalDownloads > 0,
                    'total_downloads' => $totalDownloads,
                    'student_downloads' => (int) ($summaryRow->student_downloads ?? 0),
                    'admin_downloads' => (int) ($summaryRow->admin_downloads ?? 0),
                    'public_downloads' => (int) ($summaryRow->public_downloads ?? 0),
                    'first_downloaded_at' => $firstIso,
                    'first_downloaded_at_br' => $firstBr,
                    'last_downloaded_at' => $lastIso,
                    'last_downloaded_at_br' => $lastBr,
                ];

                $downloads = DB::table('certificate_downloads as cd')
                    ->leftJoin('users as actors', 'cd.downloaded_by_user_id', '=', 'actors.id')
                    ->leftJoin('certificate_models as cm', 'cd.certificate_model_id', '=', 'cm.id')
                    ->where('cd.matricula_id', $matricula->id)
                    ->select([
                        'cd.id',
                        'cd.actor_role',
                        'cd.source',
                        'cd.ip_address',
                        'cd.device_type',
                        'cd.metadata',
                        'cd.downloaded_at',
                        'actors.name as actor_name',
                        'cm.name as model_name',
                    ])
                    ->orderByDesc('cd.downloaded_at')
                    ->orderByDesc('cd.id')
                    ->limit(30)
                    ->get();

                $data['certificate_downloads'] = $downloads->map(function ($row) use ($fmtDt) {
                    $meta = is_string($row->metadata) ? (json_decode($row->metadata, true) ?: []) : ((array) ($row->metadata ?? []));
                    [$iso, $br] = $fmtDt($row->downloaded_at ?? null);
                    return [
                        'id' => (int) $row->id,
                        'actor_role' => $row->actor_role,
                        'actor_name' => $row->actor_name ?: ($meta['actor_name'] ?? ($row->actor_role === 'public' ? 'Validação Pública (QR)' : 'Sistema')),
                        'source' => $row->source,
                        'model_name' => $row->model_name ?: ($meta['model_name'] ?? null),
                        'ip_address' => $row->ip_address,
                        'device_type' => $row->device_type,
                        'metadata' => $meta,
                        'downloaded_at' => $iso,
                        'downloaded_at_br' => $br,
                    ];
                })->values()->toArray();
            } else {
                $data['certificate_downloads_summary'] = null;
                $data['certificate_downloads'] = [];
            }
        } catch (\Throwable $e) {
            $data['certificate_downloads_summary'] = null;
            $data['certificate_downloads'] = [];
        }

        return response()->json($data);
    }

    /**
     * Atualiza uma matrícula existente.
     * Update an existing enrollment.
     */
    public function update(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('edit')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::findOrFail($id);
        // Antes do validador: capturar e persistir metacampos
        $requestMeta = $this->extractMetaFromRequest($request);
        if (!empty($requestMeta)) {
            $this->persistMatriculaMeta($matricula->id, $requestMeta);
        }
        $input = $this->normalizePayload($request->all());
        $validator = Validator::make($input, $this->rules(true));
        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação',
                'errors' => $validator->errors(),
            ], 422);
        }
        $validated = $validator->validated();

        // Pós-validação removida: validação via regra exists já garante integridade
        $originalStageId = $matricula->stage_id;
        if (array_key_exists('config', $validated) && is_array($validated['config'])) {
            $existingConfig = is_array($matricula->config)
                ? $matricula->config
                : (json_decode((string)($matricula->config ?? '{}'), true) ?: []);
            $validated['config'] = array_merge($existingConfig, $validated['config']);
        }
        $matricula->fill($validated);

        $executedActions = [];
        $isStageChange = $matricula->isDirty('stage_id') && !empty($matricula->stage_id);
        if ($isStageChange) {
            $newStageId = (int)$matricula->stage_id;
            $oldStageId = $originalStageId ? (int)$originalStageId : null;
            try {
                $service = app(\App\Services\Enrollment\StageActionService::class);
                $executedActions = $service->handle($matricula, $oldStageId, $newStageId, $user->id ?? null);
            } catch (\Throwable $e) {
                // fallback: log but do not block save
                \Illuminate\Support\Facades\Log::warning('StageActionService failed', ['err'=>$e->getMessage()]);
            }
            // Fallback legado: se nenhuma ação configurada e funil for Matriculado, mantém comportamento antigo
            if (empty($executedActions) && empty($matricula->isDirty('situacao_id'))) {
                $stage = \App\Models\Stage::with('funnel')->find($matricula->stage_id);
                if ($stage && $stage->funnel && strtolower($stage->funnel->name) === 'matriculado') {
                    $matriculadoSit = DB::table('posts')
                        ->where('post_type', 'situacao_matricula')
                        ->where('post_name', 'like', 'mat%')
                        ->first();
                    if ($matriculadoSit && $matricula->situacao_id != $matriculadoSit->ID) {
                        $fromId = $matricula->getOriginal('situacao_id');
                        $matricula->situacao_id = (int) $matriculadoSit->ID;
                        // log legado
                        try {
                            \App\Models\MatriculaStageLog::create([
                                'matricula_id' => $matricula->id,
                                'from_stage_id' => $oldStageId,
                                'to_stage_id' => $newStageId,
                                'funnel_id' => $stage->funnel_id,
                                'stage_id' => $stage->id,
                                'trigger' => 'enter',
                                'from_situacao_id' => $fromId,
                                'to_situacao_id' => $matriculadoSit->ID,
                                'from_situacao_name' => $fromId ? DB::table('posts')->where('ID',$fromId)->value('post_title') : null,
                                'to_situacao_name' => $matriculadoSit->post_title,
                                'actor_id' => $user->id ?? null,
                                'meta' => ['legacy'=>true, 'stage_name'=>$stage->name],
                            ]);
                        } catch (\Throwable $e) {}
                    }
                }
            }
        }

        // Verifica mudança de situação para "Matriculado" (post_name inicia com 'mat') e grava data de início da matrícula (se ainda não veio de ação)
        if ($matricula->isDirty('situacao_id') && !empty($matricula->situacao_id)) {
            $newSituacaoName = DB::table('posts')->where('ID', $matricula->situacao_id)->value('post_name');
            if ($newSituacaoName && \Illuminate\Support\Str::startsWith(strtolower($newSituacaoName), 'mat')) {
                Qlib::update_matriculameta($matricula->id, 'dt_inicio_matricula', now()->format('Y-m-d H:i:s'));
            }
        }

        // Captura a situação anterior antes do save (getOriginal é sincronizado após salvar).
        $originalSituacaoId = $matricula->getOriginal('situacao_id');

        $matricula->save();

        // pt-BR: Alerta opcional por WhatsApp quando a matrícula é efetivada
        //        manualmente (situação passa a iniciar com "mat").
        try {
            $originalSituacaoName = $originalSituacaoId
                ? DB::table('posts')->where('ID', $originalSituacaoId)->value('post_name')
                : null;
            $newSituacaoName = $matricula->situacao_id
                ? DB::table('posts')->where('ID', $matricula->situacao_id)->value('post_name')
                : null;

            $wasEnrolled = $originalSituacaoName
                && \Illuminate\Support\Str::startsWith(strtolower((string) $originalSituacaoName), 'mat');
            $isEnrolled = $newSituacaoName
                && \Illuminate\Support\Str::startsWith(strtolower((string) $newSituacaoName), 'mat');

            if (!$wasEnrolled && $isEnrolled) {
                app(\App\Services\Whatsapp\WhatsappAdminNotifier::class)->notifySale($matricula, 'manual');
            }
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Erro ao enfileirar alerta de matrícula efetivada via WhatsApp: ' . $e->getMessage());
        }

        // Sincronizar parcelamentos do curso, se informados
        if (array_key_exists('parcelamento_ids', $validated) && is_array($validated['parcelamento_ids'])) {
            $ids = array_unique(array_filter($validated['parcelamento_ids'], fn($v) => is_numeric($v)));
            if (!empty($ids)) {
                $validIds = Parcelamento::whereIn('id', $ids)
                    ->where('id_curso', $matricula->id_curso)
                    ->where('ativo', 's')
                    ->pluck('id')
                    ->all();
                $matricula->parcelamentos()->sync($validIds);
            }
        }

        // Se faturas forem enviadas no update, sincroniza de forma segura (preservando faturas já pagas)
        $billingManager = app(\App\Services\Financial\EnrollmentBillingManager::class);
        $syncMode = $validated['invoice_sync_mode'] ?? 'replace_pending';

        if (array_key_exists('invoices', $validated) && is_array($validated['invoices'])) {
            $billingManager->syncInvoices($matricula, $validated['invoices'], $syncMode);
        } elseif ($syncMode === 'clear_pending') {
            $billingManager->syncInvoices($matricula, [], 'clear_pending');
        } elseif (!empty($requestMeta) && ($requestMeta['auto_generate_invoices'] ?? false)) {
            $this->autoGenerateInvoicesFromMeta($matricula, $requestMeta, $validated);
        }

        // retornar com logs recentes, faturas atualizadas e ações executadas
        $matricula->loadMissing([]);
        $response = $matricula->toArray();
        $response['financial_invoices'] = $billingManager->getEnrollmentInvoices($matricula->id);
        $response['executed_actions'] = $executedActions ?? [];
        $response['stage_logs'] = \App\Models\MatriculaStageLog::where('matricula_id', $matricula->id)->orderByDesc('created_at')->limit(20)->get()->toArray();
        return response()->json($response);
    }

    /**
     * Exclui uma matrícula com suporte a lixeira e exclusão permanente.
     * Delete an enrollment, supporting trash (soft delete) and force delete.
     */
    public function destroy(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('delete')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::find($id);
        if (!$matricula) {
            return response()->json(['error' => 'Matrícula não encontrada'], 404);
        }

        // Se a query tiver force=true, exclui definitivamente
        $force = filter_var($request->input('force', false), FILTER_VALIDATE_BOOLEAN);
        if ($force) {
            $matricula->delete();
            return response()->json([
                'message' => 'Matrícula excluída permanentemente',
            ], 200);
        }

        // Caso contrário, marca como excluída (lixeira) usando flags customizadas
        $registro = [
            'por' => (string) $user->id,
            'ip' => $request->ip(),
            'data' => now()->toISOString(),
        ];
        $matricula->update([
            'excluido' => 's',
            'deletado' => 's',
            'excluido_por' => (string) $user->id,
            'deletado_por' => (string) $user->id,
            'reg_excluido' => $registro,
            'reg_deletado' => $registro,
        ]);

        return response()->json([
            'message' => 'Matrícula movida para a lixeira',
            'data' => $matricula->fresh(),
        ], 200);
    }

    /**
     * PT-BR: Lista matrículas na lixeira (excluídas).
     * EN: List trashed enrollments.
     */
    public function trash(Request $request)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('view')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $perPage = $request->input('per_page', 10);
        $order_by = $request->input('order_by', 'atualizado');
        $order = $request->input('order', 'desc');

        $matriculas = Matricula::withoutGlobalScope('notDeleted')
            ->where(function($query) {
                $query->where('excluido', 's')->orWhere('deletado', 's');
            })
            ->orderBy($order_by, $order)
            ->paginate($perPage);

        return response()->json($matriculas);
    }

    /**
     * PT-BR: Restaura uma matrícula da lixeira.
     * EN: Restore an enrollment from trash.
     */
    public function restore(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('edit')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::withoutGlobalScope('notDeleted')
            ->where('id', $id)
            ->where(function($query) {
                $query->where('excluido', 's')->orWhere('deletado', 's');
            })
            ->first();

        if (!$matricula) {
            return response()->json([
                'message' => 'Matrícula não encontrada na lixeira',
                'status' => 404,
            ], 404);
        }

        $matricula->update([
            'excluido' => 'n',
            'deletado' => 'n',
            'excluido_por' => null,
            'deletado_por' => null,
            'reg_excluido' => null,
            'reg_deletado' => null,
        ]);

        return response()->json([
            'exec' => true,
            'message' => 'Matrícula restaurada com sucesso',
            'status' => 200,
        ]);
    }

    /**
     * PT-BR: Exclui permanentemente uma matrícula da lixeira.
     * EN: Permanently delete an enrollment from trash.
     */
    public function forceDelete(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('delete')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::withoutGlobalScope('notDeleted')
            ->where('id', $id)
            ->where(function($query) {
                $query->where('excluido', 's')->orWhere('deletado', 's');
            })
            ->first();

        if (!$matricula) {
            return response()->json([
                'message' => 'Matrícula não encontrada na lixeira',
                'status' => 404,
            ], 404);
        }

        $matricula->forceDelete();

        return response()->json([
            'exec' => true,
            'message' => 'Matrícula excluída permanentemente',
            'status' => 200,
        ]);
    }

    /**
     * PT-BR: Retorna dados completos da matrícula (Matricula) com aliases úteis para o front-end,
     * incluindo metadados, parcelamentos e links públicos. Se o parâmetro $id_cliente for informado,
     * valida a existência do cliente.
     * EN: Returns full enrollment (Matricula) data with helpful aliases for the frontend,
     * including metadata, installments and public links. If $id_cliente is provided, validates
     * the client existence.
     *
     * @param int|string $id Identificador da matrícula
     * @param int|null $id_cliente Identificador do cliente (opcional)
     * @return array Dados agregados e normalizados da matrícula
     */
    public function getCertificateData(Request $request, $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::with([
            'curso:id,nome,descricao,config,tipo,imagem_url',
            'cliente:id,name,email,cpf,rg,telefone,celular,endereco,numero,bairro,cidade,estado,cep',
            'turma:id,nome',
            'consultor:id,name',
            'responsavel:id,name',
            'situacao:id,post_title,post_name'
        ])->find($id);

        if (!$matricula) {
            return response()->json(['error' => 'Matrícula não encontrada'], 404);
        }

        // Verificar permissão
        if (!$this->isClient($user)) {
            if (!$this->permissionService->isHasPermission('view')) {
                return response()->json(['error' => 'Acesso negado'], 403);
            }
        } else {
            if ($matricula->id_cliente != $user->id) {
                return response()->json(['error' => 'Acesso negado'], 403);
            }
        }

        // Verificar se tem certificado
        if (!$matricula->certificado_url && !$matricula->certificado_base64) {
            return response()->json(['error' => 'Certificado não disponível'], 404);
        }

        // Montar dados do certificado
        $certificateData = [
            'id' => $matricula->id,
            'student' => [
                'id' => $matricula->cliente->id,
                'name' => $matricula->cliente->name,
                'email' => $matricula->cliente->email,
                'cpf' => $matricula->cliente->cpf,
                'rg' => $matricula->cliente->rg,
                'phone' => $matricula->cliente->telefone,
                'mobile' => $matricula->cliente->celular,
                'address' => $matricula->cliente->endereco,
                'number' => $matricula->cliente->numero,
                'neighborhood' => $matricula->cliente->bairro,
                'city' => $matricula->cliente->cidade,
                'state' => $matricula->cliente->estado,
                'zip' => $matricula->cliente->cep,
            ],
            'course' => [
                'id' => $matricula->curso->id,
                'name' => $matricula->curso->nome,
                'description' => $matricula->curso->descricao,
                'type' => $matricula->curso->tipo,
                'image_url' => $matricula->curso->imagem_url,
                'config' => $matricula->curso->config,
            ],
            'enrollment' => [
                'id' => $matricula->id,
                'enrollment_date' => $matricula->data,
                'completion_date' => $matricula->data_conclusao,
                'status' => $matricula->status,
                'situation' => $matricula->situacao ? $matricula->situacao->post_title : null,
                'situation_slug' => $matricula->situacao ? $matricula->situacao->post_name : null,
                'certificate_url' => $matricula->certificado_url,
                'certificate_base64' => $matricula->certificado_base64,
                'certificate_code' => $matricula->codigo_certificado,
                'certificate_date' => $matricula->data_certificado,
                'certificate_qrcode' => $matricula->qrcode_certificado,
            ],
            'instructor' => $matricula->consultor ? [
                'id' => $matricula->consultor->id,
                'name' => $matricula->consultor->name,
            ] : null,
            'class' => $matricula->turma ? [
                'id' => $matricula->turma->id,
                'name' => $matricula->turma->nome,
            ] : null,
            'responsible' => $matricula->responsavel ? [
                'id' => $matricula->responsavel->id,
                'name' => $matricula->responsavel->name,
            ] : null,
        ];

        return response()->json($certificateData);
    }
    /**
     * PT-BR: Retorna dados completos da matrícula (Matricula) com aliases úteis para o front-end,
     * incluindo metadados, parcelamentos e links públicos. Se o parâmetro $id_cliente for informado,
     * valida a existência do cliente.
     * EN: Returns full enrollment (Matricula) data with helpful aliases for the frontend,
     * including metadata, installments and public links. If $id_cliente is provided, validates
     * the client existence.
     *
     * @param int|string $id Identificador da matrícula
     * @param int|null $id_cliente Identificador do cliente (opcional)
     * @return array Dados agregados e normalizados da matrícula
     */
    public function dm(int|string $id, int|string|null $id_cliente = null): array
    {
        $cliente = null;
        if (!is_null($id_cliente)) {
            $cliente = User::findOrFail($id_cliente);
        }

        // Consulta principal usando relacionamentos Eloquent e eager loading
        $matricula = Matricula::with([
                'curso:id,nome,tipo',
                'turma:id,nome',
                'cliente:id,name,email,cpf,celular,config,preferencias,ativo,permission_id,created_at,updated_at,autor',
                'funnel:id,name',
                'stage:id,name,funnel_id',
                'situacao:ID,post_title',
                'parcelamentos'
            ])
            ->findOrFail($id);

        $data = $matricula->toArray();
        // Aliases de nomes para compatibilidade com o front
        $data['curso_nome'] = $matricula->curso->nome ?? null;
        $data['curso_tipo'] = $matricula->curso->tipo ?? null;
        $data['turma_nome'] = $matricula->turma->nome ?? null;
        $data['cliente_nome'] = $matricula->cliente->name ?? null;
        $data['funnel_nome'] = $matricula->funnel->name ?? null;
        $data['stage_nome'] = $matricula->stage->name ?? null;
        $data['situacao_nome'] = $matricula->situacao->post_title ?? null;

        // Nó de cliente estruturado
        $data['cliente'] = $matricula->cliente ? $this->mapClientNodeOutput($matricula->cliente) : null;
        $data['meta'] = $this->getAllMatriculaMeta($matricula['id']);
        $data['consultor'] = $this->mapClientNodeOutput(User::find($matricula['id_consultor']));
        // Parcelamentos via relação Eloquent para manter consistência com sync()
        // Parcelamentos já carregados via relação
        $data['numero_contrato'] = $this->numero_contrato($matricula['id']);
        $data['parcelamentos'] = $matricula->parcelamentos ? $matricula->parcelamentos->toArray() : [];
        //incluir o campo com link publico da proposta
        $link = '/aluno/matricula/'.$matricula['id_cliente'].'_'.Qlib::zerofill($matricula['id'],5).'/1';
        $data['link_orcamento'] = Qlib::qoption('front_url') . $link;
        $data['link_assinatura'] = Qlib::qoption('front_url') . str_replace('matricula','assinatura',$link);
        return $data;
    }

    /**
     * Gera faturas (contas a receber) vinculadas a uma matrícula.
     * Generate invoices (accounts receivable) linked to an enrollment.
     *
     * PT: Cria registros em financial_accounts com type='receivable' e
     * config->matricula_id apontando para a matrícula.
     *
     * @param Matricula $matricula Matrícula recém-criada/atualizada
     * @param array $invoices Array de faturas com amount, due_date, payment_method, description
     */
    /**
     * Auto-gera faturas com base nos metadados de parcelamento da matrícula.
     * Auto-generate invoices based on enrollment payment meta.
     *
     * PT: Se a matrícula tiver meta.parcelada='s' e total > 0, gera faturas
     * automaticamente sem precisar do array invoices explícito no payload.
     */
    private function autoGenerateInvoicesFromMeta(Matricula $matricula, array $meta, array $validated): void
    {
        $parcelada = $meta['parcelada'] ?? null;
        if ($parcelada !== 's') {
            return;
        }

        $parcelas = max(1, (int)($meta['parcelas'] ?? 1));
        $total = (float)($validated['total'] ?? $meta['total'] ?? 0);
        if ($total <= 0) {
            return;
        }

        $paymentMethod = $meta['forma_pagamento'] ?? 'other';
        $installmentValue = round($total / $parcelas, 2);
        $firstDueDate = $meta['primeiro_vencimento'] ?? now()->addDays(30)->format('Y-m-d');

        $invoices = [];
        for ($i = 1; $i <= $parcelas; $i++) {
            $due = \Carbon\Carbon::parse($firstDueDate)->addMonths($i - 1);
            $invoices[] = [
                'amount'         => ($i === $parcelas)
                    ? round($total - ($installmentValue * ($parcelas - 1)), 2) // última parcela ajusta diferença
                    : $installmentValue,
                'due_date'       => $due->format('Y-m-d'),
                'payment_method' => $paymentMethod,
                'description'    => "Parcela {$i}/{$parcelas} - Curso",
            ];
        }

        $this->generateInvoices($matricula, $invoices);
    }

    private function generateInvoices(Matricula $matricula, array $invoices): void
    {
        app(\App\Services\Financial\EnrollmentBillingManager::class)
            ->syncInvoices($matricula, $invoices, 'replace_pending');
    }

    /**
     * Endpoint dedicado para sincronizar/recalcular parcelas e valores financeiros de uma matrícula
     * sem apagar faturas já pagas, usando o Strategy Pattern.
     */
    public function syncInvoices(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user || !$this->permissionService->isHasPermission('edit')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $matricula = Matricula::findOrFail($id);

        // Atualiza valores financeiros da matrícula se enviados
        $input = $this->normalizePayload($request->only(['subtotal', 'inscricao', 'desconto', 'total', 'situacao_id']));
        if (array_key_exists('config', $input) && is_array($input['config'])) {
            $existingConfig = is_array($matricula->config)
                ? $matricula->config
                : (json_decode((string)($matricula->config ?? '{}'), true) ?: []);
            $input['config'] = array_merge($existingConfig, $input['config']);
        }
        $matricula->fill(array_filter($input, fn ($v) => $v !== null));
        $matricula->save();

        $requestMeta = $this->extractMetaFromRequest($request);
        if (!empty($requestMeta)) {
            $this->persistMatriculaMeta($matricula->id, $requestMeta);
        }

        $billingManager = app(\App\Services\Financial\EnrollmentBillingManager::class);
        $mode = (string) $request->input('mode', 'replace_pending');
        $invoices = $request->input('invoices');

        if (is_array($invoices)) {
            $updatedInvoices = $billingManager->syncInvoices($matricula, $invoices, $mode);
        } else {
            $strategyKey = (string) $request->input('strategy', $requestMeta['billing_strategy'] ?? 'bundled');
            $course = Curso::find($matricula->id_curso);
            $cfg = is_array($matricula->config) ? $matricula->config : (json_decode((string)($matricula->config ?? '{}'), true) ?: []);
            $params = [
                'subtotal'                => (float) ($matricula->subtotal ?? 0),
                'inscricao'               => (float) ($cfg['inscricao'] ?? $course->inscricao ?? 0),
                'desconto'                => (float) ($matricula->desconto ?? 0),
                'total'                   => (float) ($matricula->total ?? 0),
                'parcelas'                => (int) ($request->input('parcelas', $requestMeta['parcelas'] ?? 1)),
                'first_due_date'          => $request->input('first_due_date', $requestMeta['primeiro_vencimento'] ?? now()->addDays(7)->format('Y-m-d')),
                'fee_due_date'            => $request->input('fee_due_date', $requestMeta['vencimento_taxa'] ?? null),
                'offset_course_after_fee' => $request->boolean('offset_course_after_fee', true),
                'payment_method'          => $request->input('payment_method', $requestMeta['forma_pagamento'] ?? 'pix'),
                'fee_payment_method'      => $request->input('fee_payment_method', $requestMeta['forma_pagamento_taxa'] ?? null),
                'course_title'            => $course->titulo ?? $course->nome ?? 'Curso',
            ];
            $updatedInvoices = $billingManager->generateAndSyncByStrategy($matricula, $strategyKey, $params, $mode);
        }

        return response()->json([
            'message'            => 'Parcelas e valores financeiros sincronizados com sucesso.',
            'matricula'          => $matricula->fresh(),
            'financial_invoices' => $updatedInvoices,
        ]);
    }

    public function gerarCobrancaMatricula($id)
    {
        $matricula = Matricula::findOrFail($id);
        $course = $matricula->course;
        $inscricao = (float) ($course->inscricao ?? 0);

        if ($inscricao <= 0) {
            return response()->json(['message' => 'Este curso não possui taxa de matrícula configurada.'], 400);
        }

        // Verifica se já existe uma fatura de matrícula pendente ou paga para evitar duplicidade
        $exists = FinancialAccount::where('type', 'receivable')
            ->where('description', 'like', '%Taxa de Matrícula%')
            ->where('client_id', $matricula->id_cliente)
            ->where('status', '!=', 'cancelled')
            ->exists();

        if ($exists) {
            return response()->json(['message' => 'Já existe uma cobrança de taxa de matrícula gerada para este aluno.'], 400);
        }

        $dueDate = now()->addDays(3)->format('Y-m-d');

        $account = FinancialAccount::create([
            'token' => Qlib::token(),
            'type' => 'receivable',
            'status' => 'pending',
            'amount' => $inscricao,
            'description' => "Taxa de Matrícula - {$course->titulo}",
            'due_date' => $dueDate,
            'client_id' => $matricula->id_cliente,
            'payment_method' => 'boleto',
            'contract_number' => "Matrícula " . $matricula->id,
            'config' => json_encode(['matricula_id' => $matricula->id]),
            'excluido' => false,
            'deletado' => false,
        ]);

        return response()->json([
            'message' => 'Cobrança da taxa de matrícula gerada com sucesso nas Faturas Locais.',
            'account' => $account
        ], 201);
    }

    /**
     * Lista logs de automação de etapa para uma matrícula
     */
    public function stageLogs(Request $request, string $id)
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        if (!$this->permissionService->isHasPermission('view')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        $matricula = Matricula::findOrFail($id);
        $perPage = (int) $request->input('per_page', 20);
        $logs = \App\Models\MatriculaStageLog::where('matricula_id', $matricula->id)
            ->orderByDesc('created_at')
            ->paginate($perPage);
        return response()->json($logs);
    }

    /**
     * Aplica filtro de validade de acesso na query de matrículas.
     */
    private function applyAccessStatusFilter($query, string $accessStatus): void
    {
        $status = strtolower(trim($accessStatus));
        $today = now()->toDateString();

        if ($status === 'expired') {
            $query->whereNotNull('matriculas.validade_acesso')
                ->whereDate('matriculas.validade_acesso', '<', $today);
        } elseif ($status === 'expiring_soon') {
            $query->whereNotNull('matriculas.validade_acesso')
                ->whereDate('matriculas.validade_acesso', '>=', $today)
                ->whereDate('matriculas.validade_acesso', '<=', now()->addDays(30)->toDateString());
        } elseif ($status === 'active') {
            $query->where(function ($q) use ($today) {
                $q->whereNull('matriculas.validade_acesso')
                    ->orWhereDate('matriculas.validade_acesso', '>=', $today);
            });
        } elseif ($status === 'lifetime') {
            $query->whereNull('matriculas.validade_acesso');
        }
    }

    /**
     * Atualiza validade_acesso em lote (por IDs, expiradas, filtros atuais ou todas).
     */
    public function bulkUpdateAccessValidity(Request $request)
    {
        $user = $request->user();
        if (!$user || $this->isClient($user) || !$this->permissionService->isHasPermission('edit')) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $validator = Validator::make($request->all(), [
            'mode' => ['required', Rule::in(['set_date', 'extend_days', 'clear_lifetime'])],
            'validade_acesso' => ['required_if:mode,set_date', 'nullable', 'date'],
            'days' => ['required_if:mode,extend_days', 'nullable', 'integer', 'min:1', 'max:3650'],
            'scope' => ['required', Rule::in(['ids', 'expired', 'filtered', 'all'])],
            'ids' => ['required_if:scope,ids', 'array', 'min:1'],
            'ids.*' => ['integer'],
            'id_curso' => ['nullable', 'integer'],
            'id_turma' => ['nullable', 'integer'],
            'situacao_id' => ['nullable'],
            'situacao' => ['nullable', 'string'],
            'search' => ['nullable', 'string'],
            'student' => ['nullable', 'string'],
            'access_status' => ['nullable', 'string'],
        ]);

        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação',
                'errors' => $validator->errors(),
            ], 422);
        }

        $validated = $validator->validated();
        $mode = $validated['mode'];
        $scope = $validated['scope'];

        $query = Matricula::query();

        if ($scope === 'ids') {
            $query->whereIn('matriculas.id', $validated['ids']);
        } elseif ($scope === 'expired') {
            $this->applyAccessStatusFilter($query, 'expired');
            foreach (['id_curso', 'id_turma'] as $col) {
                if (!empty($validated[$col])) {
                    $query->where('matriculas.' . $col, (int) $validated[$col]);
                }
            }
            if (!empty($validated['situacao_id'])) {
                $sitVal = $validated['situacao_id'];
                if (is_array($sitVal)) {
                    $query->whereIn('matriculas.situacao_id', array_filter($sitVal));
                } elseif (is_string($sitVal) && str_contains($sitVal, ',')) {
                    $query->whereIn('matriculas.situacao_id', array_filter(array_map('trim', explode(',', $sitVal))));
                } else {
                    $query->where('matriculas.situacao_id', $sitVal);
                }
            }
        } elseif ($scope === 'filtered') {
            $needsCursosJoin = !empty($validated['search']);
            $needsUsersJoin = !empty($validated['search']) || !empty($validated['student']);
            $needsPostsJoin = !empty($validated['situacao']);

            if ($needsCursosJoin) {
                $query->leftJoin('cursos', 'matriculas.id_curso', '=', 'cursos.id');
            }
            if ($needsUsersJoin) {
                $query->leftJoin('users', 'matriculas.id_cliente', '=', 'users.id');
            }
            if ($needsPostsJoin) {
                $query->leftJoin('posts', 'matriculas.situacao_id', '=', 'posts.ID');
            }

            if (!empty($validated['situacao'])) {
                if ($validated['situacao'] === 'mat') {
                    if (empty($validated['situacao_id'])) {
                        $query->where('posts.post_name', '!=', 'int');
                    }
                } else {
                    $query->where('posts.post_name', $validated['situacao']);
                }
            }
            if (!empty($validated['situacao_id'])) {
                $sitVal = $validated['situacao_id'];
                if (is_array($sitVal)) {
                    $query->whereIn('matriculas.situacao_id', array_filter($sitVal));
                } elseif (is_string($sitVal) && str_contains($sitVal, ',')) {
                    $query->whereIn('matriculas.situacao_id', array_filter(array_map('trim', explode(',', $sitVal))));
                } else {
                    $query->where('matriculas.situacao_id', $sitVal);
                }
            }
            foreach (['id_curso', 'id_turma'] as $col) {
                if (!empty($validated[$col])) {
                    $query->where('matriculas.' . $col, (int) $validated[$col]);
                }
            }
            if (!empty($validated['access_status'])) {
                $this->applyAccessStatusFilter($query, (string) $validated['access_status']);
            }
            if (!empty($validated['search'])) {
                $search = trim((string) $validated['search']);
                $query->where(function ($q) use ($search) {
                    $q->where('matriculas.descricao', 'like', "%{$search}%")
                        ->orWhere('users.name', 'like', "%{$search}%")
                        ->orWhere('cursos.nome', 'like', "%{$search}%")
                        ->orWhere('matriculas.id', 'like', "%{$search}%");
                });
            }
            if (!empty($validated['student'])) {
                $studentTerm = trim((string) $validated['student']);
                $query->where(function ($q) use ($studentTerm) {
                    $q->where('users.name', 'like', "%{$studentTerm}%")
                        ->orWhere('users.email', 'like', "%{$studentTerm}%");
                });
            }
        } elseif ($scope === 'all' && !empty($validated['situacao'])) {
            $query->leftJoin('posts', 'matriculas.situacao_id', '=', 'posts.ID');
            if ($validated['situacao'] === 'mat') {
                $query->where('posts.post_name', '!=', 'int');
            } else {
                $query->where('posts.post_name', $validated['situacao']);
            }
        }

        $matchingIds = $query->distinct()->pluck('matriculas.id')->map(fn ($id) => (int) $id)->all();
        if (empty($matchingIds)) {
            return response()->json([
                'updated_count' => 0,
                'mode' => $mode,
                'validade_acesso' => $mode === 'set_date' ? \Carbon\Carbon::parse($validated['validade_acesso'])->toDateString() : null,
                'message' => 'Nenhuma matrícula encontrada para atualização.',
            ]);
        }

        $updated = 0;
        $targetDate = null;
        $now = now();

        if ($mode === 'set_date') {
            $targetDate = \Carbon\Carbon::parse($validated['validade_acesso'])->toDateString();
            foreach (array_chunk($matchingIds, 500) as $chunk) {
                $updated += Matricula::whereIn('id', $chunk)->update([
                    'validade_acesso' => $targetDate,
                    'atualizado' => $now,
                ]);
            }
        } elseif ($mode === 'clear_lifetime') {
            foreach (array_chunk($matchingIds, 500) as $chunk) {
                $updated += Matricula::whereIn('id', $chunk)->update([
                    'validade_acesso' => null,
                    'atualizado' => $now,
                ]);
            }
        } else {
            $days = (int) $validated['days'];
            foreach (array_chunk($matchingIds, 500) as $chunk) {
                $updated += Matricula::whereIn('id', $chunk)->update([
                    'validade_acesso' => DB::raw("DATE_ADD(GREATEST(COALESCE(validade_acesso, CURDATE()), CURDATE()), INTERVAL {$days} DAY)"),
                    'atualizado' => $now,
                ]);
            }
        }

        return response()->json([
            'updated_count' => $updated,
            'mode' => $mode,
            'validade_acesso' => $targetDate,
            'message' => "{$updated} matrícula(s) atualizada(s) com sucesso.",
        ]);
    }
}
