<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Activity;
use App\Models\CertificateBackground;
use App\Models\CertificateDownload;
use App\Models\CertificateModel;
use App\Models\Matricula;
use App\Models\Option;
use App\Models\Post;
use App\Models\Turma;
use App\Services\Qlib;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;

class CertificatesController extends Controller
{
    private const ALLOWED_DOWNLOAD_SOURCES = [
        'student_portal',
        'certificate_view',
        'admin_panel',
        'public_validation',
        'print',
        'generic_pdf',
    ];

    /**
     * generatePdf
     * pt-BR: Gera o PDF do certificado para uma matrícula específica.
     *        Carrega o modelo do banco, resolve placeholders, injeta QR Code
     *        e registra evento de auditoria em certificate_downloads.
     * en-US: Generates certificate PDF for a specific enrollment.
     *        Loads template from DB, resolves placeholders, injects QR Code
     *        and logs an audit event in certificate_downloads.
     */
    public function generatePdf(Request $request, $matriculaId, array $auditContext = [])
    {
        try {
            $matricula = Matricula::with(['student', 'course'])->find($matriculaId);

            if (!$matricula) {
                return response()->json(['error' => 'Matrícula não encontrada'], 404);
            }

            // Carrega o modelo (convite, turma ou global) e metadados para auditoria
            $templateMeta = $this->resolveTemplateMeta($matricula);
            $config = $templateMeta['config'];

            $title = $config['title'] ?? 'Certificado de Conclusão';
            $showTitle = $config['showTitle'] ?? true;
            $body = $config['body'] ?? 'Certificamos que {studentName} concluiu o curso {courseName}...';
            $footerLeft = $config['footerLeft'] ?? 'Coordenador';
            $footerRight = $config['footerRight'] ?? 'Diretor';
            $bgUrl = $config['bgUrl'] ?? '';
            $signatureLeftUrl = $config['signatureLeftUrl'] ?? '';
            $signatureRightUrl = $config['signatureRightUrl'] ?? '';
            $accentColor = $config['accentColor'] ?? '#111827';
            $qrPosition = $config['qrPosition'] ?? 'integrated';
            $logoPosition = $config['logoPosition'] ?? 'integrated';
            $marginTop = $config['marginTop'] ?? 8;
            $marginRight = $config['marginRight'] ?? 8;
            $marginBottom = $config['marginBottom'] ?? 8;
            $marginLeft = $config['marginLeft'] ?? 8;

            // Prepara placeholders
            $studentName = $matricula->student ? ($matricula->student->name . ' ' . $matricula->student->lastname) : 'Aluno';
            $courseName = $matricula->course ? $matricula->course->nome : 'Curso';
            $completionDate = $matricula->data_conclusao
                ? Carbon::parse($matricula->data_conclusao, 'UTC')->setTimezone('America/Sao_Paulo')->format('d/m/Y')
                : Carbon::now('America/Sao_Paulo')->format('d/m/Y');
            $hours = ($matricula->course->carga_horaria ?? $matricula->course->duracao) ?: 'N/A';

            // Resolve Datas de Início (data de início da turma ou 1ª atividade concluída)
            // e Fim (data em que atingiu a porcentagem mínima definida no curso)
            $dates = $this->resolveCertificateDates($matricula, $completionDate);
            $startDate = $dates['startDate'];
            $endDate = $dates['endDate'];

            /**
             * imgToDataUri
             * pt-BR: Converte imagem (local ou remota) para base64 para evitar erros de renderização no DomPDF.
             */
            $imgToDataUri = function ($url) use ($matriculaId) {
                if (empty($url)) return '';
                try {
                    // Tenta resolver caminho local para Tenancy (evita loop de request no localhost)
                    if (str_contains($url, 'file-storage/') || str_contains($url, 'localhost')) {
                        $filename = basename(parse_url($url, PHP_URL_PATH));
                        // Busca no disco do tenant atual
                        $paths = [
                            storage_path('app/public/file-storage/' . $filename),
                            storage_path('app/public/' . $filename),
                        ];
                        
                        foreach ($paths as $path) {
                            if (file_exists($path)) {
                                $data = file_get_contents($path);
                                $type = pathinfo($path, PATHINFO_EXTENSION);
                                return 'data:image/' . $type . ';base64,' . base64_encode($data);
                            }
                        }
                    }

                    // Se for caminho local padrão do Laravel
                    if (str_contains($url, 'storage/')) {
                        $path = str_replace(url('/storage'), storage_path('app/public'), $url);
                        if (file_exists($path)) {
                            $data = file_get_contents($path);
                            $type = pathinfo($path, PATHINFO_EXTENSION);
                            return 'data:image/' . $type . ';base64,' . base64_encode($data);
                        }
                    }
                    
                    // Se for URL remota (ex: QR Server ou S3)
                    $opts = [
                        "http" => [
                            "method" => "GET",
                            "header" => "User-Agent: PHP\r\n"
                        ]
                    ];
                    $context = stream_context_create($opts);
                    $data = @file_get_contents($url, false, $context);
                    
                    if ($data === false && function_exists('curl_init')) {
                        $ch = curl_init();
                        curl_setopt($ch, CURLOPT_URL, $url);
                        curl_setopt($ch, CURLOPT_RETURNTRANSFER, 1);
                        curl_setopt($ch, CURLOPT_FOLLOWLOCATION, 1);
                        curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);
                        curl_setopt($ch, CURLOPT_USERAGENT, 'PHP');
                        $data = curl_exec($ch);
                        curl_close($ch);
                    }

                    if ($data === false) return '';
                    $base64 = base64_encode($data);
                    return 'data:image/png;base64,' . $base64;
                } catch (\Exception $e) {
                    Log::error('imgToDataUri failed: ' . $e->getMessage(), ['url' => $url]);
                    return '';
                }
            };

            $logoUrl = Qlib::get_logo_url();
            $logoBase64 = $imgToDataUri($logoUrl);
            $logoHtml = '<img src="' . ($logoBase64 ?: $logoUrl) . '" style="max-height: 60px;" />';

            $placeholders = [
                'studentName' => '<strong>' . $studentName . '</strong>',
                'courseName' => '<strong>' . $courseName . '</strong>',
                'completionDate' => $completionDate,
                'startDate' => $startDate,
                'endDate' => $endDate,
                'hours' => $hours,
                'logo' => ($logoPosition === 'integrated') ? $logoHtml : '',
                'startData' => $startDate,
                'endData' => $endDate,
            ];

            $bgBase64 = $imgToDataUri($bgUrl);
            $sigLeftBase64 = $imgToDataUri($signatureLeftUrl);
            $sigRightBase64 = $imgToDataUri($signatureRightUrl);

            // Geração do link de validação seguro (Apontando para o Frontend)
            $hash = substr(hash_hmac('sha256', $matricula->id, config('app.key')), 0, 16);
            $frontendUrl = env('FRONTEND_URL', 'eaddemo.localhost:4000');
            // Garante o protocolo http://
            if (!str_starts_with($frontendUrl, 'http')) {
                $frontendUrl = 'http://' . $frontendUrl;
            }
            $validationUrl = $frontendUrl . '/certificado/validar/' . $matricula->id . '/' . $hash;
            $qrCodeUrl = "https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=" . urlencode($validationUrl);
            $qrCodeBase64 = $imgToDataUri($qrCodeUrl);
            $qrImgHtml = '<img src="' . ($qrCodeBase64 ?: $qrCodeUrl) . '" style="width: 90px; height: 90px; display: block;" />';

            // Se for integrado, resolve o placeholder. Se não for, limpa o placeholder do corpo
            if ($qrPosition === 'integrated') {
                $placeholders['qrcode'] = '<img src="' . ($qrCodeBase64 ?: $qrCodeUrl) . '" style="width: 90px; height: 90px; display: inline-block; vertical-align: middle; margin: 5px;" />';
            } else {
                $placeholders['qrcode'] = '';
            }

            // Resolve placeholders no corpo do texto
            $bodyResolved = preg_replace_callback('/\{(.*?)\}/', function ($m) use ($placeholders) {
                $key = $m[1] ?? '';
                return $placeholders[$key] ?? $m[0];
            }, $body);

            $html = view('certificates.pdf', [
                'title' => $title,
                'showTitle' => $showTitle,
                'body' => $bodyResolved,
                'footerLeft' => $footerLeft,
                'footerRight' => $footerRight,
                'bgUrl' => $bgBase64 ?: $bgUrl,
                'accentColor' => $accentColor,
                'signatureLeftUrl' => $sigLeftBase64 ?: $signatureLeftUrl,
                'signatureRightUrl' => $sigRightBase64 ?: $signatureRightUrl,
                'validationUrl' => $validationUrl,
                'qrPosition' => $qrPosition,
                'qrImgHtml' => $qrImgHtml,
                'logoPosition' => $logoPosition,
                'logoHtml' => $logoHtml,
                'marginTop' => $marginTop,
                'marginRight' => $marginRight,
                'marginBottom' => $marginBottom,
                'marginLeft' => $marginLeft
            ])->render();

            Pdf::setOptions([
                'isRemoteEnabled' => true, 
                'isHtml5ParserEnabled' => true,
            ]);
            
            $pdf = Pdf::loadHTML($html);
            $pdf->setPaper('A4', 'landscape');

            $pdfOutput = $pdf->output();

            $this->recordDownload($request, $matricula, [
                'template_meta' => $templateMeta,
                'source' => $auditContext['source'] ?? $request->input('source'),
                'actor_role' => $auditContext['actor_role'] ?? null,
                'metadata' => [
                    'student_name' => trim($studentName),
                    'student_email' => $matricula->student->email ?? null,
                    'course_name' => $courseName,
                    'model_name' => $templateMeta['model_name'] ?? null,
                    'start_date' => $startDate,
                    'end_date' => $endDate,
                    'completion_date' => $completionDate,
                ],
            ]);

            return response($pdfOutput, 200, [
                'Content-Type' => 'application/pdf',
                'Content-Disposition' => 'inline; filename="certificado_' . $matriculaId . '.pdf"',
            ]);

        } catch (\Exception $e) {
            Log::error('Erro ao gerar PDF: ' . $e->getMessage());
            return response()->json(['error' => 'Erro interno ao gerar PDF: ' . $e->getMessage()], 500);
        }
    }

    /**
     * saveTemplate
     * pt-BR: Salva as configurações do modelo de certificado na tabela options.
     * en-US: Saves certificate template settings in the options table.
     */
    public function saveTemplate(Request $request)
    {
        try {
            $data = $request->only([
                'title', 'showTitle', 'body', 'footerLeft', 'footerRight', 
                'signatureLeftUrl', 'signatureRightUrl', 'bgUrl', 
                'accentColor', 'qrPosition', 'logoPosition',
                'marginTop', 'marginRight', 'marginBottom', 'marginLeft'
            ]);

            Option::updateOrCreate(
                ['name' => 'certificateTemplate'],
                ['value' => json_encode($data)]
            );

            return response()->json(['message' => 'Modelo salvo com sucesso']);
        } catch (\Exception $e) {
            Log::error('Erro ao salvar modelo: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao salvar modelo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * getTemplate
     * pt-BR: Retorna o modelo atual para o frontend.
     */
    public function getTemplate()
    {
        $model = Option::where('name', 'certificateTemplate')->first();
        return response()->json([
            'config' => $model ? json_decode($model->value, true) : []
        ]);
    }

    /**
     * resolveCertificateDates
     * pt-BR: Calcula `startDate` (data de início cadastrada na turma, com fallback para
     *        a primeira atividade concluída) e `endDate` (data exata em que o aluno
     *        atingiu a porcentagem mínima de consumo definida nas configurações do curso,
     *        com fallback para a última atividade concluída).
     * en-US: Computes `startDate` (class start date, falling back to first completed
     *        activity) and `endDate` (exact date when the student reached the minimum
     *        course consumption percentage configured on the course, falling back to
     *        last completed activity).
     */
    protected function resolveCertificateDates(Matricula $matricula, string $fallbackFormatted): array
    {
        $completedRows = \Illuminate\Support\Facades\DB::table('activity_progress')
            ->where('id_matricula', $matricula->id)
            ->where('completed', 1)
            ->orderBy('updated_at', 'asc')
            ->get(['activity_id', 'updated_at']);

        $firstCompleted = $completedRows->first()->updated_at ?? null;
        $lastCompleted = $completedRows->last()->updated_at ?? null;

        // 1. startDate: prioriza data de início cadastrada na turma (turmas.inicio)
        //    Se a matrícula não tiver id_turma diretamente, busca a turma do convite associado.
        $startDate = null;
        $turmaId = (int) ($matricula->id_turma ?? 0);
        if ($turmaId <= 0) {
            $tags = $matricula->tag;
            if (is_string($tags)) {
                $decoded = json_decode($tags, true);
                $tags = is_array($decoded) ? $decoded : [];
            }
            if (is_array($tags)) {
                foreach ($tags as $tag) {
                    if (is_string($tag) && str_starts_with($tag, 'invite-token:')) {
                        $inviteToken = substr($tag, strlen('invite-token:'));
                        if ($inviteToken !== '') {
                            $invite = Post::query()->ofType('convites')->where('token', $inviteToken)->first();
                            $turmaId = (int) (($invite->config ?? [])['id_turma'] ?? 0);
                        }
                        break;
                    }
                }
            }
        }
        if ($turmaId > 0) {
            $turma = Turma::select('id', 'inicio')->find($turmaId);
            if ($turma && !empty($turma->inicio)) {
                $startDate = $turma->inicio->format('d/m/Y');
            }
        }
        if (!$startDate) {
            $startDate = $firstCompleted
                ? Carbon::parse((string) $firstCompleted, 'UTC')->setTimezone('America/Sao_Paulo')->format('d/m/Y')
                : $fallbackFormatted;
        }

        // 2. endDate: data em que o aluno atingiu a porcentagem mínima do curso
        $endDateRaw = null;
        $course = $matricula->course;
        $courseConfig = [];
        if ($course && !empty($course->config)) {
            $courseConfig = is_string($course->config)
                ? (json_decode($course->config, true) ?: [])
                : (array) $course->config;
        }

        $requisito = $courseConfig['certificado_requisito'] ?? 'percentual';
        $minPercent = min(100.0, max(0.0, (float) ($courseConfig['certificado_percentual'] ?? 100)));

        if ($requisito === 'inicio' || $minPercent <= 0) {
            $endDateRaw = $firstCompleted ?: ($matricula->created_at ? $matricula->created_at->toDateTimeString() : null);
        } elseif ($course && is_array($course->modulos)) {
            // Coleta todos os IDs únicos de atividades do curso (mesma regra de checkAndCompleteCourse)
            $allActivityIds = [];
            foreach ($course->modulos as $module) {
                if (!is_array($module)) continue;
                if (isset($module['atividades']) && is_array($module['atividades'])) {
                    foreach ($module['atividades'] as $act) {
                        $aid = $act['activity_id'] ?? ($act['id'] ?? null);
                        if ($aid && is_numeric($aid)) {
                            $allActivityIds[] = (int) $aid;
                        }
                    }
                }
                if (isset($module['aviao']) && is_array($module['aviao'])) {
                    foreach ($module['aviao'] as $aid) {
                        if (is_numeric($aid)) {
                            $allActivityIds[] = (int) $aid;
                        }
                    }
                }
                if (isset($module['idItem']) && is_numeric($module['idItem'])) {
                    $children = Activity::where('post_parent', $module['idItem'])->pluck('ID')->all();
                    foreach ($children as $cid) {
                        $allActivityIds[] = (int) $cid;
                    }
                }
            }
            $allActivityIds = array_values(array_unique($allActivityIds));
            $totalActivities = count($allActivityIds);

            if ($totalActivities > 0) {
                $allowedSet = array_flip($allActivityIds);
                $courseCompleted = $completedRows->filter(function ($row) use ($allowedSet) {
                    return isset($allowedSet[(int) $row->activity_id]);
                })->values();

                $requiredCount = max(1, (int) ceil(($minPercent / 100.0) * $totalActivities));
                if ($courseCompleted->count() >= $requiredCount) {
                    $thresholdRow = $courseCompleted->get($requiredCount - 1);
                    $endDateRaw = $thresholdRow->updated_at ?? null;
                }
            }
        }

        if (!$endDateRaw) {
            $endDateRaw = $lastCompleted;
        }

        $endDate = $endDateRaw
            ? Carbon::parse((string) $endDateRaw, 'UTC')->setTimezone('America/Sao_Paulo')->format('d/m/Y')
            : $fallbackFormatted;

        return [
            'startDate' => $startDate,
            'endDate' => $endDate,
            'endDateRaw' => $endDateRaw,
        ];
    }

    /**
     * resolveTemplateMeta
     * pt-BR: Resolve configuração e metadados (model_id, model_name, turma_id)
     *        do modelo de certificado para uma matrícula.
     *        Prioridade: modelo do convite > modelo da turma > modelo global > Option legada.
     */
    protected function resolveTemplateMeta(Matricula $matricula): array
    {
        $turmaId = (int) ($matricula->id_turma ?? 0);

        // 1. Verifica se a matrícula veio de um convite com modelo de certificado (ou turma) definido
        $tags = $matricula->tag;
        if (is_string($tags)) {
            $decoded = json_decode($tags, true);
            $tags = is_array($decoded) ? $decoded : [];
        }
        if (is_array($tags)) {
            foreach ($tags as $tag) {
                if (is_string($tag) && str_starts_with($tag, 'invite-token:')) {
                    $inviteToken = substr($tag, strlen('invite-token:'));
                    if ($inviteToken !== '') {
                        $invite = Post::query()->ofType('convites')->where('token', $inviteToken)->first();
                        $inviteConfig = (array) ($invite->config ?? []);
                        if ($turmaId <= 0) {
                            $turmaId = (int) ($inviteConfig['id_turma'] ?? 0);
                        }
                        $certModelId = (int) ($inviteConfig['certificate_model_id'] ?? 0);
                        if ($certModelId > 0) {
                            $inviteModel = CertificateModel::where('id', $certModelId)->where('ativo', 's')->first();
                            if ($inviteModel && !empty($inviteModel->config)) {
                                return [
                                    'config' => (array) $inviteModel->config,
                                    'model_id' => (int) $inviteModel->id,
                                    'model_name' => (string) $inviteModel->name,
                                    'turma_id' => $turmaId,
                                ];
                            }
                        }
                    }
                    break;
                }
            }
        }

        // 2. Modelo vinculado à turma da matrícula
        if ($turmaId > 0) {
            $model = CertificateModel::where('id_turma', $turmaId)->where('ativo', 's')->first();
            if ($model && !empty($model->config)) {
                return [
                    'config' => (array) $model->config,
                    'model_id' => (int) $model->id,
                    'model_name' => (string) $model->name,
                    'turma_id' => $turmaId,
                ];
            }
        }

        // 3. Modelo global ativo
        $global = CertificateModel::whereNull('id_turma')->where('ativo', 's')->first();
        if ($global && !empty($global->config)) {
            return [
                'config' => (array) $global->config,
                'model_id' => (int) $global->id,
                'model_name' => (string) $global->name,
                'turma_id' => $turmaId,
            ];
        }

        // 4. Option legada
        $legacy = Option::where('name', 'certificateTemplate')->first();
        return [
            'config' => $legacy ? (array) json_decode($legacy->value, true) : [],
            'model_id' => null,
            'model_name' => $legacy ? 'Modelo Padrão (Global)' : null,
            'turma_id' => $turmaId,
        ];
    }

    /**
     * resolveTemplateConfig
     * pt-BR: Resolve a configuração do modelo de certificado para uma matrícula.
     */
    protected function resolveTemplateConfig(Matricula $matricula): array
    {
        return $this->resolveTemplateMeta($matricula)['config'];
    }

    /**
     * indexModels
     * pt-BR: Lista todos os modelos de certificado, incluindo turma vinculada.
     * en-US: Lists all certificate models, including bound class.
     */
    public function indexModels()
    {
        $models = CertificateModel::with('turma:id,nome')->orderBy('id_turma')->get();

        $data = $models->map(function (CertificateModel $m) {
            return [
                'id' => $m->id,
                'name' => $m->name,
                'id_turma' => $m->id_turma,
                'turma_nome' => $m->turma->nome ?? null,
                'config' => $m->config ?: [],
                'ativo' => $m->ativo,
                'created_at' => optional($m->created_at)->toDateTimeString(),
                'updated_at' => optional($m->updated_at)->toDateTimeString(),
            ];
        });

        return response()->json(['data' => $data]);
    }

    /**
     * storeModel
     * pt-BR: Cria um novo modelo de certificado (opcionalmente vinculado a uma turma).
     * en-US: Creates a new certificate model (optionally bound to a class).
     */
    public function storeModel(Request $request)
    {
        try {
            $validator = Validator::make($request->all(), [
                'name' => ['required', 'string', 'max:200'],
                'id_turma' => ['nullable', 'integer', 'exists:turmas,id'],
                'config' => ['array'],
            ]);
            if ($validator->fails()) {
                return response()->json([
                    'message' => 'Erro de validação',
                    'errors' => $validator->errors(),
                ], 422);
            }

            $config = $this->whitelistTemplateConfig($request->input('config', []));

            $model = CertificateModel::create([
                'name' => trim((string) $request->input('name')),
                'id_turma' => $request->filled('id_turma') ? (int) $request->input('id_turma') : null,
                'config' => $config,
                'ativo' => $request->input('ativo', 's') === 'n' ? 'n' : 's',
            ]);

            return response()->json([
                'id' => $model->id,
                'name' => $model->name,
                'id_turma' => $model->id_turma,
                'config' => $model->config ?: [],
                'ativo' => $model->ativo,
                'message' => 'Modelo criado com sucesso',
            ], 201);
        } catch (\Exception $e) {
            Log::error('Erro ao criar modelo de certificado: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao criar modelo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * updateModel
     * pt-BR: Atualiza um modelo de certificado existente.
     * en-US: Updates an existing certificate model.
     */
    public function updateModel(Request $request, $id)
    {
        try {
            $model = CertificateModel::find($id);
            if (!$model) {
                return response()->json(['error' => 'Modelo não encontrado'], 404);
            }

            $validator = Validator::make($request->all(), [
                'name' => ['sometimes', 'nullable', 'string', 'max:200'],
                'id_turma' => ['sometimes', 'nullable', 'integer', 'exists:turmas,id'],
                'config' => ['sometimes', 'array'],
                'ativo' => ['sometimes', 'in:s,n'],
            ]);
            if ($validator->fails()) {
                return response()->json([
                    'message' => 'Erro de validação',
                    'errors' => $validator->errors(),
                ], 422);
            }

            if ($request->has('name')) {
                $model->name = trim((string) $request->input('name'));
            }
            if ($request->has('id_turma')) {
                $model->id_turma = $request->filled('id_turma') ? (int) $request->input('id_turma') : null;
            }
            if ($request->has('config')) {
                $model->config = $this->whitelistTemplateConfig($request->input('config', []));
            }
            if ($request->has('ativo')) {
                $model->ativo = $request->input('ativo') === 'n' ? 'n' : 's';
            }
            $model->save();

            return response()->json([
                'id' => $model->id,
                'name' => $model->name,
                'id_turma' => $model->id_turma,
                'config' => $model->config ?: [],
                'ativo' => $model->ativo,
                'message' => 'Modelo atualizado com sucesso',
            ]);
        } catch (\Exception $e) {
            Log::error('Erro ao atualizar modelo de certificado: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao atualizar modelo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * destroyModel
     * pt-BR: Exclui um modelo de certificado.
     * en-US: Deletes a certificate model.
     */
    public function destroyModel($id)
    {
        try {
            $model = CertificateModel::find($id);
            if (!$model) {
                return response()->json(['error' => 'Modelo não encontrado'], 404);
            }
            $model->delete();
            return response()->json(['message' => 'Modelo excluído com sucesso']);
        } catch (\Exception $e) {
            Log::error('Erro ao excluir modelo de certificado: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao excluir modelo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * getTemplateForEnrollment
     * pt-BR: Retorna o modelo (config) resolvido para uma matrícula específica,
     *        levando em conta a turma da matrícula.
     * en-US: Returns the resolved template config for a specific enrollment,
     *        taking the enrollment class into account.
     */
    public function getTemplateForEnrollment($enrollmentId)
    {
        $matricula = Matricula::find($enrollmentId);
        if (!$matricula) {
            return response()->json(['error' => 'Matrícula não encontrada'], 404);
        }

        $config = $this->resolveTemplateConfig($matricula);

        $model = null;
        $turmaId = (int) ($matricula->id_turma ?? 0);
        if ($turmaId > 0) {
            $model = CertificateModel::where('id_turma', $turmaId)->where('ativo', 's')->first();
        }
        if (!$model) {
            $model = CertificateModel::whereNull('id_turma')->where('ativo', 's')->first();
        }

        return response()->json([
            'config' => $config,
            'model' => $model ? [
                'id' => $model->id,
                'name' => $model->name,
                'id_turma' => $model->id_turma,
            ] : null,
            'turma_id' => $turmaId,
        ]);
    }

    /**
     * indexBackgrounds
     * pt-BR: Lista todas as imagens de fundo disponíveis na galeria.
     * en-US: Lists all background images available in the gallery.
     */
    public function indexBackgrounds()
    {
        $backgrounds = CertificateBackground::orderBy('id')->get();

        return response()->json(['data' => $backgrounds]);
    }

    /**
     * storeBackground
     * pt-BR: Adiciona uma nova imagem de fundo à galeria.
     * en-US: Adds a new background image to the gallery.
     */
    public function storeBackground(Request $request)
    {
        try {
            $validator = Validator::make($request->all(), [
                'name' => ['nullable', 'string', 'max:200'],
                'url' => ['required', 'string', 'max:2000'],
                'ativo' => ['nullable', 'in:s,n'],
            ]);
            if ($validator->fails()) {
                return response()->json([
                    'message' => 'Erro de validação',
                    'errors' => $validator->errors(),
                ], 422);
            }

            $background = CertificateBackground::create([
                'name' => trim((string) $request->input('name', 'Imagem de Fundo')),
                'url' => trim((string) $request->input('url')),
                'ativo' => $request->input('ativo', 's') === 'n' ? 'n' : 's',
            ]);

            return response()->json([
                'id' => $background->id,
                'name' => $background->name,
                'url' => $background->url,
                'ativo' => $background->ativo,
                'message' => 'Imagem de fundo adicionada com sucesso',
            ], 201);
        } catch (\Exception $e) {
            Log::error('Erro ao adicionar imagem de fundo: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao adicionar imagem de fundo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * destroyBackground
     * pt-BR: Remove uma imagem de fundo da galeria.
     * en-US: Removes a background image from the gallery.
     */
    public function destroyBackground($id)
    {
        try {
            $background = CertificateBackground::find($id);
            if (!$background) {
                return response()->json(['error' => 'Imagem de fundo não encontrada'], 404);
            }
            $background->delete();
            return response()->json(['message' => 'Imagem de fundo removida com sucesso']);
        } catch (\Exception $e) {
            Log::error('Erro ao remover imagem de fundo: ' . $e->getMessage());
            return response()->json(['error' => 'Erro ao remover imagem de fundo: ' . $e->getMessage()], 500);
        }
    }

    /**
     * whitelistTemplateConfig
     * pt-BR: Mantém apenas as chaves conhecidas do template de certificado.
     * en-US: Keeps only the known keys of the certificate template.
     */
    protected function whitelistTemplateConfig(array $config): array
    {
        $keys = [
            'title', 'showTitle', 'body', 'footerLeft', 'footerRight',
            'signatureLeftUrl', 'signatureRightUrl', 'bgUrl',
            'accentColor', 'qrPosition', 'logoPosition',
            'marginTop', 'marginRight', 'marginBottom', 'marginLeft',
        ];
        $data = [];
        foreach ($keys as $key) {
            if (array_key_exists($key, $config)) {
                $data[$key] = $config[$key];
            }
        }
        return $data;
    }

    /**
     * validateCertificate
     * pt-BR: Valida um certificado publicamente através do QR Code.
     *        Verifica se o hash de segurança é autêntico antes de retornar os dados.
     */
    public function validateCertificate($enrollmentId, $hash)
    {
        try {
            // Verifica integridade do link
            $expectedHash = substr(hash_hmac('sha256', $enrollmentId, config('app.key')), 0, 16);
            
            if ($hash !== $expectedHash) {
                return response()->json(['error' => 'Link de validação inválido ou alterado.'], 403);
            }

            $matricula = Matricula::with(['student', 'course'])->find($enrollmentId);

            if (!$matricula) {
                return response()->json(['error' => 'Certificado não encontrado.'], 404);
            }

            // Resolve datas considerando turma e atingimento da porcentagem mínima (fuso America/Sao_Paulo)
            $dates = $this->resolveCertificateDates($matricula, Carbon::now('America/Sao_Paulo')->format('d/m/Y'));

            $completionDateRaw = $matricula->data_conclusao
                ? $matricula->data_conclusao
                : ($dates['endDateRaw'] ?? null);
            $completionDate = $completionDateRaw
                ? Carbon::parse((string) $completionDateRaw, 'UTC')->setTimezone('America/Sao_Paulo')->format('Y-m-d')
                : Carbon::now('America/Sao_Paulo')->format('Y-m-d');

            $hours = ($matricula->course->carga_horaria ?? $matricula->course->duracao) ?: 'N/A';
            if (is_numeric($hours)) $hours .= ' horas';

            // Busca a logo da escola usando o helper Qlib
            $logoUrl = Qlib::get_logo_url();

            // Link seguro para abrir o PDF (Público, usando o hash)
            $pdfUrl = url('/api/v1/certificates/public/view/' . $enrollmentId . '/' . $hash);

            return response()->json([
                'valid' => true,
                'validated_at' => now()->toIso8601String(),
                'logoUrl' => $logoUrl,
                'enrollment' => [
                    'id' => $matricula->id,
                    'student_name' => $matricula->student ? ($matricula->student->name . ' ' . $matricula->student->lastname) : 'N/A',
                    'student_email' => $matricula->student ? $matricula->student->email : '',
                    'course_name' => $matricula->course ? $matricula->course->nome : 'N/A',
                    'hours' => $hours,
                    'completion_date' => substr($completionDate, 0, 10), // Apenas YYYY-MM-DD
                    'status' => 'Concluído/Válido',
                    'situation' => 'Ativa',
                    'preferencias' => [
                        'certificate_url' => $pdfUrl
                    ]
                ]
            ]);

        } catch (\Exception $e) {
            Log::error('Erro ao validar certificado: ' . $e->getMessage());
            return response()->json(['error' => 'Erro interno na validação.'], 500);
        }
    }

    /**
     * publicView
     * pt-BR: Permite visualizar o PDF do certificado publicamente se o hash for válido.
     */
    public function publicView(Request $request, $enrollmentId, $hash)
    {
        try {
            $expectedHash = substr(hash_hmac('sha256', $enrollmentId, config('app.key')), 0, 16);
            if ($hash !== $expectedHash) {
                return response()->json(['error' => 'Acesso não autorizado.'], 403);
            }

            return $this->generatePdf($request, $enrollmentId, [
                'source' => 'public_validation',
                'actor_role' => 'public',
            ]);
        } catch (\Exception $e) {
            return response()->json(['error' => 'Erro ao abrir certificado.'], 500);
        }
    }

    /**
     * trackDownload
     * pt-BR: Registra manualmente um evento de download/impressão (ex.: impressão via
     *        navegador ou fallback jsPDF genérico).
     */
    public function trackDownload(Request $request)
    {
        $validator = Validator::make($request->all(), [
            'matricula_id' => ['required', 'integer', 'exists:matriculas,id'],
            'source' => ['nullable', 'string', 'in:' . implode(',', self::ALLOWED_DOWNLOAD_SOURCES)],
        ]);
        if ($validator->fails()) {
            return response()->json([
                'message' => 'Erro de validação',
                'errors' => $validator->errors(),
            ], 422);
        }

        $matricula = Matricula::with(['student', 'course'])->find($request->input('matricula_id'));
        if (!$matricula) {
            return response()->json(['error' => 'Matrícula não encontrada'], 404);
        }

        $user = $request->user();
        if (!$user) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        // Clientes (permission_id == 7) só podem registrar eventos da própria matrícula
        if ((int) ($user->permission_id ?? 0) === 7 && (string) $user->id !== (string) $matricula->id_cliente) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }

        $templateMeta = $this->resolveTemplateMeta($matricula);
        $record = $this->recordDownload($request, $matricula, [
            'template_meta' => $templateMeta,
            'source' => $request->input('source'),
            'metadata' => [
                'student_name' => $matricula->student ? trim($matricula->student->name . ' ' . ($matricula->student->lastname ?? '')) : null,
                'student_email' => $matricula->student->email ?? null,
                'course_name' => $matricula->course->nome ?? null,
                'model_name' => $templateMeta['model_name'] ?? null,
            ],
        ]);

        return response()->json([
            'recorded' => (bool) $record,
            'id' => $record?->id,
        ], 201);
    }

    /**
     * downloadsReport
     * pt-BR: Relatório paginado de todos os eventos individuais de download de certificados.
     */
    public function downloadsReport(Request $request)
    {
        if ($denied = $this->ensureAdminAccess($request)) {
            return $denied;
        }

        $perPage = max(1, min((int) $request->input('per_page', 20), 100));

        $query = DB::table('certificate_downloads as cd')
            ->leftJoin('matriculas as m', 'cd.matricula_id', '=', 'm.id')
            ->leftJoin('users as students', 'cd.student_id', '=', 'students.id')
            ->leftJoin('users as actors', 'cd.downloaded_by_user_id', '=', 'actors.id')
            ->leftJoin('cursos as c', 'cd.course_id', '=', 'c.id')
            ->leftJoin('turmas as t', 'cd.turma_id', '=', 't.id')
            ->leftJoin('certificate_models as cm', 'cd.certificate_model_id', '=', 'cm.id');

        $courseId = $request->input('course_id', $request->input('id_curso'));
        if (!empty($courseId)) {
            $query->where('cd.course_id', (int) $courseId);
        }

        $turmaId = $request->input('turma_id', $request->input('id_turma'));
        if (!empty($turmaId)) {
            $query->where('cd.turma_id', (int) $turmaId);
        }

        $studentId = $request->input('student_id', $request->input('id_cliente'));
        if (!empty($studentId)) {
            $query->where('cd.student_id', (string) $studentId);
        }

        if ($request->filled('matricula_id')) {
            $query->where('cd.matricula_id', (int) $request->input('matricula_id'));
        }

        if ($request->filled('actor_role') && in_array($request->input('actor_role'), ['student', 'admin', 'public'], true)) {
            $query->where('cd.actor_role', $request->input('actor_role'));
        }

        if ($request->filled('source') && in_array($request->input('source'), self::ALLOWED_DOWNLOAD_SOURCES, true)) {
            $query->where('cd.source', $request->input('source'));
        }

        [$startUtc, $endUtc] = $this->parseDateRangeUtc($request->input('date_from'), $request->input('date_to'));
        if ($startUtc) {
            $query->where('cd.downloaded_at', '>=', $startUtc);
        }
        if ($endUtc) {
            $query->where('cd.downloaded_at', '<=', $endUtc);
        }

        if ($request->filled('search')) {
            $term = trim((string) $request->input('search'));
            if ($term !== '') {
                $cleanId = ltrim($term, '#');
                $query->where(function ($q) use ($term, $cleanId) {
                    $q->where('students.name', 'like', "%{$term}%")
                        ->orWhere('students.email', 'like', "%{$term}%")
                        ->orWhere('students.cpf', 'like', "%{$term}%")
                        ->orWhere('actors.name', 'like', "%{$term}%")
                        ->orWhere('c.nome', 'like', "%{$term}%")
                        ->orWhere('cd.ip_address', 'like', "%{$term}%");
                    if (ctype_digit($cleanId)) {
                        $q->orWhere('cd.matricula_id', (int) $cleanId);
                    }
                });
            }
        }

        $summaryRow = (clone $query)->selectRaw("
            COUNT(*) as total_downloads,
            COUNT(DISTINCT cd.matricula_id) as unique_enrollments,
            COUNT(DISTINCT cd.student_id) as unique_students,
            SUM(CASE WHEN cd.actor_role = 'student' THEN 1 ELSE 0 END) as student_downloads,
            SUM(CASE WHEN cd.actor_role = 'admin' THEN 1 ELSE 0 END) as admin_downloads,
            SUM(CASE WHEN cd.actor_role = 'public' THEN 1 ELSE 0 END) as public_downloads,
            MAX(cd.downloaded_at) as last_download_at
        ")->first();

        $lastFmt = $this->formatTimestampBr($summaryRow->last_download_at ?? null);

        $paginator = $query->select([
            'cd.id',
            'cd.matricula_id',
            'cd.student_id',
            'cd.course_id',
            'cd.turma_id',
            'cd.certificate_model_id',
            'cd.downloaded_by_user_id',
            'cd.actor_role',
            'cd.source',
            'cd.ip_address',
            'cd.user_agent',
            'cd.device_type',
            'cd.metadata',
            'cd.downloaded_at',
            'students.name as student_name',
            'students.email as student_email',
            'students.cpf as student_cpf',
            'actors.name as actor_name',
            'actors.email as actor_email',
            'c.nome as course_name',
            't.nome as turma_nome',
            'cm.name as model_name',
        ])
            ->orderByDesc('cd.downloaded_at')
            ->orderByDesc('cd.id')
            ->paginate($perPage);

        $items = collect($paginator->items())->map(function ($row) {
            $meta = is_string($row->metadata) ? (json_decode($row->metadata, true) ?: []) : ((array) ($row->metadata ?? []));
            $dtFmt = $this->formatTimestampBr($row->downloaded_at ?? null);

            return [
                'id' => (int) $row->id,
                'matricula_id' => (int) $row->matricula_id,
                'student_id' => $row->student_id,
                'student_name' => $row->student_name ?: ($meta['student_name'] ?? 'Aluno'),
                'student_email' => $row->student_email ?: ($meta['student_email'] ?? null),
                'student_cpf' => $row->student_cpf ?? null,
                'course_id' => $row->course_id ? (int) $row->course_id : null,
                'course_name' => $row->course_name ?: ($meta['course_name'] ?? null),
                'turma_id' => $row->turma_id ? (int) $row->turma_id : null,
                'turma_nome' => $row->turma_nome ?? null,
                'certificate_model_id' => $row->certificate_model_id ? (int) $row->certificate_model_id : null,
                'model_name' => $row->model_name ?: ($meta['model_name'] ?? null),
                'downloaded_by_user_id' => $row->downloaded_by_user_id,
                'actor_name' => $row->actor_name ?: ($meta['actor_name'] ?? ($row->actor_role === 'public' ? 'Validação Pública (QR)' : 'Sistema')),
                'actor_email' => $row->actor_email ?? null,
                'actor_role' => $row->actor_role,
                'source' => $row->source,
                'ip_address' => $row->ip_address,
                'user_agent' => $row->user_agent,
                'device_type' => $row->device_type,
                'metadata' => $meta,
                'downloaded_at' => $dtFmt['iso'],
                'downloaded_at_br' => $dtFmt['br'],
            ];
        })->values();

        return response()->json([
            'summary' => [
                'total_downloads' => (int) ($summaryRow->total_downloads ?? 0),
                'unique_enrollments' => (int) ($summaryRow->unique_enrollments ?? 0),
                'unique_students' => (int) ($summaryRow->unique_students ?? 0),
                'student_downloads' => (int) ($summaryRow->student_downloads ?? 0),
                'admin_downloads' => (int) ($summaryRow->admin_downloads ?? 0),
                'public_downloads' => (int) ($summaryRow->public_downloads ?? 0),
                'last_download_at' => $lastFmt['iso'],
                'last_download_at_br' => $lastFmt['br'],
            ],
            'data' => $items,
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
        ]);
    }

    /**
     * enrollmentsAudit
     * pt-BR: Auditoria consolidada por matrícula/cliente mostrando quem já baixou
     *        ou ainda não baixou o certificado, com progresso e contadores.
     */
    public function enrollmentsAudit(Request $request)
    {
        if ($denied = $this->ensureAdminAccess($request)) {
            return $denied;
        }

        $perPage = max(1, min((int) $request->input('per_page', 20), 100));
        $downloadedFilter = strtolower(trim((string) $request->input('downloaded', 'all')));
        $includeInterested = filter_var($request->input('include_interested', false), FILTER_VALIDATE_BOOLEAN);
        $orderBy = (string) $request->input('order_by', 'last_downloaded_at');
        $order = strtolower((string) $request->input('order', 'desc')) === 'asc' ? 'asc' : 'desc';

        [$startUtc, $endUtc] = $this->parseDateRangeUtc($request->input('date_from'), $request->input('date_to'));

        $downloadsSub = DB::table('certificate_downloads')
            ->selectRaw("
                matricula_id,
                COUNT(*) as downloads_count,
                SUM(CASE WHEN actor_role = 'student' THEN 1 ELSE 0 END) as student_downloads_count,
                SUM(CASE WHEN actor_role = 'admin' THEN 1 ELSE 0 END) as admin_downloads_count,
                SUM(CASE WHEN actor_role = 'public' THEN 1 ELSE 0 END) as public_downloads_count,
                MIN(downloaded_at) as first_downloaded_at,
                MAX(downloaded_at) as last_downloaded_at
            ");

        if ($startUtc) {
            $downloadsSub->where('downloaded_at', '>=', $startUtc);
        }
        if ($endUtc) {
            $downloadsSub->where('downloaded_at', '<=', $endUtc);
        }
        $downloadsSub->groupBy('matricula_id');

        $baseQuery = DB::table('matriculas as m')
            ->join('cursos as c', 'm.id_curso', '=', 'c.id')
            ->leftJoin('turmas as t', 'm.id_turma', '=', 't.id')
            ->leftJoin('users as u', 'm.id_cliente', '=', 'u.id')
            ->leftJoin('posts as p', 'm.situacao_id', '=', 'p.ID')
            ->leftJoinSub($downloadsSub, 'cd', function ($join) {
                $join->on('m.id', '=', 'cd.matricula_id');
            })
            ->where(function ($q) {
                $q->whereNull('m.excluido')->orWhere('m.excluido', '!=', 's');
            })
            ->where(function ($q) {
                $q->whereNull('m.deletado')->orWhere('m.deletado', '!=', 's');
            });

        if ($request->filled('situacao_id')) {
            $baseQuery->where('m.situacao_id', (int) $request->input('situacao_id'));
        } elseif (!$includeInterested) {
            $baseQuery->where(function ($q) {
                $q->whereNull('p.post_name')->orWhere('p.post_name', '!=', 'int');
            });
        }

        $courseId = $request->input('course_id', $request->input('id_curso'));
        if (!empty($courseId)) {
            $baseQuery->where('m.id_curso', (int) $courseId);
        }

        $turmaId = $request->input('turma_id', $request->input('id_turma'));
        if (!empty($turmaId)) {
            $baseQuery->where('m.id_turma', (int) $turmaId);
        }

        $studentId = $request->input('student_id', $request->input('id_cliente'));
        if (!empty($studentId)) {
            $baseQuery->where('m.id_cliente', (string) $studentId);
        }

        if ($request->filled('search')) {
            $term = trim((string) $request->input('search'));
            if ($term !== '') {
                $cleanId = ltrim($term, '#');
                $baseQuery->where(function ($q) use ($term, $cleanId) {
                    $q->where('u.name', 'like', "%{$term}%")
                        ->orWhere('u.email', 'like', "%{$term}%")
                        ->orWhere('u.cpf', 'like', "%{$term}%")
                        ->orWhere('c.nome', 'like', "%{$term}%");
                    if (ctype_digit($cleanId)) {
                        $q->orWhere('m.id', (int) $cleanId);
                    }
                });
            }
        }

        $summaryRow = (clone $baseQuery)->selectRaw("
            COUNT(*) as total_enrollments,
            SUM(CASE WHEN COALESCE(cd.downloads_count, 0) > 0 THEN 1 ELSE 0 END) as downloaded_enrollments,
            SUM(CASE WHEN COALESCE(cd.student_downloads_count, 0) > 0 THEN 1 ELSE 0 END) as student_downloaded_enrollments,
            SUM(CASE WHEN COALESCE(cd.downloads_count, 0) = 0 THEN 1 ELSE 0 END) as not_downloaded_enrollments,
            COUNT(DISTINCT CASE WHEN COALESCE(cd.downloads_count, 0) > 0 THEN m.id_cliente END) as unique_clients_downloaded,
            COALESCE(SUM(cd.downloads_count), 0) as total_downloads,
            COALESCE(SUM(cd.student_downloads_count), 0) as student_downloads,
            COALESCE(SUM(cd.admin_downloads_count), 0) as admin_downloads,
            COALESCE(SUM(cd.public_downloads_count), 0) as public_downloads
        ")->first();

        $totalEnrollments = (int) ($summaryRow->total_enrollments ?? 0);
        $downloadedEnrollments = (int) ($summaryRow->downloaded_enrollments ?? 0);

        $listQuery = clone $baseQuery;
        if ($downloadedFilter === 'yes') {
            $listQuery->whereRaw('COALESCE(cd.downloads_count, 0) > 0');
        } elseif ($downloadedFilter === 'no') {
            $listQuery->whereRaw('COALESCE(cd.downloads_count, 0) = 0');
        } elseif ($downloadedFilter === 'student') {
            $listQuery->whereRaw('COALESCE(cd.student_downloads_count, 0) > 0');
        }

        if ($orderBy === 'downloads_count') {
            $listQuery->orderByRaw("COALESCE(cd.downloads_count, 0) {$order}")->orderByDesc('m.id');
        } elseif ($orderBy === 'student_name') {
            $listQuery->orderBy('u.name', $order)->orderByDesc('m.id');
        } elseif ($orderBy === 'id') {
            $listQuery->orderBy('m.id', $order);
        } else {
            // last_downloaded_at (nulos por último)
            $listQuery->orderByRaw('cd.last_downloaded_at IS NULL ASC')
                ->orderBy('cd.last_downloaded_at', $order)
                ->orderByDesc('m.id');
        }

        $paginator = $listQuery->select([
            'm.id as matricula_id',
            'm.id_cliente',
            'm.id_curso',
            'm.id_turma',
            'u.name as student_name',
            'u.email as student_email',
            'u.cpf as student_cpf',
            'u.celular as student_phone',
            'c.nome as course_name',
            'c.modulos as course_modulos',
            't.nome as turma_nome',
            'p.post_title as situacao',
            DB::raw('COALESCE(cd.downloads_count, 0) as downloads_count'),
            DB::raw('COALESCE(cd.student_downloads_count, 0) as student_downloads_count'),
            DB::raw('COALESCE(cd.admin_downloads_count, 0) as admin_downloads_count'),
            DB::raw('COALESCE(cd.public_downloads_count, 0) as public_downloads_count'),
            'cd.first_downloaded_at',
            'cd.last_downloaded_at',
        ])->paginate($perPage);

        $rows = collect($paginator->items());
        $pageMatriculaIds = $rows->pluck('matricula_id')->map(fn ($id) => (int) $id)->all();

        // Carrega todo o progresso concluído da página em uma única consulta (sem N+1)
        $completedMap = [];
        if (!empty($pageMatriculaIds)) {
            $progressRows = DB::table('activity_progress')
                ->whereIn('id_matricula', $pageMatriculaIds)
                ->where('completed', 1)
                ->get(['id_matricula', 'activity_id']);

            foreach ($progressRows as $pr) {
                $completedMap[(int) $pr->id_matricula][(int) $pr->activity_id] = true;
            }
        }

        $items = $rows->map(function ($row) use ($completedMap) {
            $mid = (int) $row->matricula_id;
            $activityIds = $this->extractCourseActivityIds($row->course_modulos);
            $totalActs = count($activityIds);
            $progresso = 0;
            if ($totalActs > 0) {
                $doneCount = 0;
                $matCompleted = $completedMap[$mid] ?? [];
                foreach ($activityIds as $aid) {
                    if (isset($matCompleted[$aid])) {
                        $doneCount++;
                    }
                }
                $progresso = (int) round(($doneCount / $totalActs) * 100);
            }

            $firstFmt = $this->formatTimestampBr($row->first_downloaded_at ?? null);
            $lastFmt = $this->formatTimestampBr($row->last_downloaded_at ?? null);
            $downloadsCount = (int) ($row->downloads_count ?? 0);

            return [
                'matricula_id' => $mid,
                'id_cliente' => $row->id_cliente,
                'student_name' => $row->student_name ?: 'Aluno não identificado',
                'student_email' => $row->student_email ?? null,
                'student_cpf' => $row->student_cpf ?? null,
                'student_phone' => $row->student_phone ?? null,
                'id_curso' => (int) $row->id_curso,
                'course_name' => $row->course_name ?? null,
                'id_turma' => (int) ($row->id_turma ?? 0),
                'turma_nome' => $row->turma_nome ?? null,
                'situacao' => $row->situacao ?? null,
                'progresso' => $progresso,
                'certificate_downloaded' => $downloadsCount > 0,
                'downloads_count' => $downloadsCount,
                'student_downloads_count' => (int) ($row->student_downloads_count ?? 0),
                'admin_downloads_count' => (int) ($row->admin_downloads_count ?? 0),
                'public_downloads_count' => (int) ($row->public_downloads_count ?? 0),
                'first_downloaded_at' => $firstFmt['iso'],
                'first_downloaded_at_br' => $firstFmt['br'],
                'last_downloaded_at' => $lastFmt['iso'],
                'last_downloaded_at_br' => $lastFmt['br'],
            ];
        })->values();

        return response()->json([
            'summary' => [
                'total_enrollments' => $totalEnrollments,
                'downloaded_enrollments' => $downloadedEnrollments,
                'student_downloaded_enrollments' => (int) ($summaryRow->student_downloaded_enrollments ?? 0),
                'not_downloaded_enrollments' => (int) ($summaryRow->not_downloaded_enrollments ?? 0),
                'unique_clients_downloaded' => (int) ($summaryRow->unique_clients_downloaded ?? 0),
                'total_downloads' => (int) ($summaryRow->total_downloads ?? 0),
                'student_downloads' => (int) ($summaryRow->student_downloads ?? 0),
                'admin_downloads' => (int) ($summaryRow->admin_downloads ?? 0),
                'public_downloads' => (int) ($summaryRow->public_downloads ?? 0),
                'download_rate_percent' => $totalEnrollments > 0
                    ? round(($downloadedEnrollments / $totalEnrollments) * 100, 1)
                    : 0.0,
            ],
            'data' => $items,
            'current_page' => $paginator->currentPage(),
            'last_page' => $paginator->lastPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
        ]);
    }

    /**
     * enrollmentDownloads
     * pt-BR: Histórico de downloads (até 100 eventos mais recentes) de uma matrícula.
     */
    public function enrollmentDownloads(Request $request, $enrollmentId)
    {
        if ($denied = $this->ensureAdminAccess($request)) {
            return $denied;
        }

        $mid = (int) $enrollmentId;

        $summaryRow = DB::table('certificate_downloads')
            ->where('matricula_id', $mid)
            ->selectRaw("
                COUNT(*) as total_downloads,
                SUM(CASE WHEN actor_role = 'student' THEN 1 ELSE 0 END) as student_downloads,
                SUM(CASE WHEN actor_role = 'admin' THEN 1 ELSE 0 END) as admin_downloads,
                SUM(CASE WHEN actor_role = 'public' THEN 1 ELSE 0 END) as public_downloads,
                MIN(downloaded_at) as first_downloaded_at,
                MAX(downloaded_at) as last_downloaded_at
            ")->first();

        $firstFmt = $this->formatTimestampBr($summaryRow->first_downloaded_at ?? null);
        $lastFmt = $this->formatTimestampBr($summaryRow->last_downloaded_at ?? null);
        $total = (int) ($summaryRow->total_downloads ?? 0);

        $rows = DB::table('certificate_downloads as cd')
            ->leftJoin('users as actors', 'cd.downloaded_by_user_id', '=', 'actors.id')
            ->leftJoin('certificate_models as cm', 'cd.certificate_model_id', '=', 'cm.id')
            ->where('cd.matricula_id', $mid)
            ->select([
                'cd.id',
                'cd.matricula_id',
                'cd.student_id',
                'cd.course_id',
                'cd.turma_id',
                'cd.certificate_model_id',
                'cd.downloaded_by_user_id',
                'cd.actor_role',
                'cd.source',
                'cd.ip_address',
                'cd.user_agent',
                'cd.device_type',
                'cd.metadata',
                'cd.downloaded_at',
                'actors.name as actor_name',
                'actors.email as actor_email',
                'cm.name as model_name',
            ])
            ->orderByDesc('cd.downloaded_at')
            ->orderByDesc('cd.id')
            ->limit(100)
            ->get();

        $data = $rows->map(function ($row) {
            $meta = is_string($row->metadata) ? (json_decode($row->metadata, true) ?: []) : ((array) ($row->metadata ?? []));
            $dtFmt = $this->formatTimestampBr($row->downloaded_at ?? null);

            return [
                'id' => (int) $row->id,
                'matricula_id' => (int) $row->matricula_id,
                'actor_role' => $row->actor_role,
                'actor_name' => $row->actor_name ?: ($meta['actor_name'] ?? ($row->actor_role === 'public' ? 'Validação Pública (QR)' : 'Sistema')),
                'actor_email' => $row->actor_email ?? null,
                'source' => $row->source,
                'model_name' => $row->model_name ?: ($meta['model_name'] ?? null),
                'ip_address' => $row->ip_address,
                'device_type' => $row->device_type,
                'metadata' => $meta,
                'downloaded_at' => $dtFmt['iso'],
                'downloaded_at_br' => $dtFmt['br'],
            ];
        })->values();

        return response()->json([
            'enrollment_id' => $mid,
            'summary' => [
                'downloaded' => $total > 0,
                'total_downloads' => $total,
                'student_downloads' => (int) ($summaryRow->student_downloads ?? 0),
                'admin_downloads' => (int) ($summaryRow->admin_downloads ?? 0),
                'public_downloads' => (int) ($summaryRow->public_downloads ?? 0),
                'first_downloaded_at' => $firstFmt['iso'],
                'first_downloaded_at_br' => $firstFmt['br'],
                'last_downloaded_at' => $lastFmt['iso'],
                'last_downloaded_at_br' => $lastFmt['br'],
            ],
            'data' => $data,
        ]);
    }

    /**
     * recordDownload
     * pt-BR: Persiste um registro de auditoria em certificate_downloads sem interromper
     *        a resposta principal caso ocorra alguma falha inesperada.
     */
    protected function recordDownload(Request $request, Matricula $matricula, array $context = []): ?CertificateDownload
    {
        try {
            if (!Schema::hasTable('certificate_downloads')) {
                return null;
            }

            $actor = $request->user();
            $explicitRole = $context['actor_role'] ?? null;

            if ($explicitRole === 'public' || !$actor) {
                $actorRole = 'public';
            } elseif ((string) $actor->id === (string) $matricula->id_cliente || (int) ($actor->permission_id ?? 0) === 7) {
                $actorRole = 'student';
            } else {
                $actorRole = 'admin';
            }

            $rawSource = is_string($context['source'] ?? null) ? trim($context['source']) : '';
            if (!in_array($rawSource, self::ALLOWED_DOWNLOAD_SOURCES, true)) {
                $rawSource = match ($actorRole) {
                    'admin' => 'admin_panel',
                    'public' => 'public_validation',
                    default => 'student_portal',
                };
            }

            $ip = $request->header('CF-Connecting-IP');
            if (!$ip) {
                $forwarded = (string) $request->header('X-Forwarded-For', '');
                if ($forwarded !== '') {
                    $ip = trim(explode(',', $forwarded)[0]);
                }
            }
            if (!$ip) {
                $ip = (string) $request->ip();
            }
            $ip = $ip !== '' ? substr($ip, 0, 45) : null;

            $userAgent = substr((string) $request->userAgent(), 0, 1000) ?: null;
            $templateMeta = $context['template_meta'] ?? [];
            $turmaId = (int) ($templateMeta['turma_id'] ?? $matricula->id_turma ?? 0);

            $metadata = array_filter(array_merge(
                (array) ($context['metadata'] ?? []),
                [
                    'actor_name' => $actor ? $actor->name : null,
                ]
            ), fn ($v) => $v !== null && $v !== '');

            return CertificateDownload::create([
                'matricula_id' => (int) $matricula->id,
                'student_id' => $matricula->id_cliente ? (string) $matricula->id_cliente : null,
                'course_id' => $matricula->id_curso ? (int) $matricula->id_curso : null,
                'turma_id' => $turmaId > 0 ? $turmaId : null,
                'certificate_model_id' => $templateMeta['model_id'] ?? null,
                'downloaded_by_user_id' => $actor ? (string) $actor->id : null,
                'actor_role' => $actorRole,
                'source' => $rawSource,
                'ip_address' => $ip,
                'user_agent' => $userAgent,
                'device_type' => $this->detectDeviceType($userAgent),
                'metadata' => !empty($metadata) ? $metadata : null,
                'downloaded_at' => now(),
            ]);
        } catch (\Throwable $e) {
            Log::warning('Falha ao registrar auditoria de download de certificado: ' . $e->getMessage(), [
                'matricula_id' => $matricula->id ?? null,
            ]);
            return null;
        }
    }

    protected function ensureAdminAccess(Request $request)
    {
        $user = $request->user();
        if (!$user || (int) ($user->permission_id ?? 7) >= 7) {
            return response()->json(['error' => 'Acesso negado'], 403);
        }
        return null;
    }

    protected function detectDeviceType(?string $userAgent): ?string
    {
        if (!$userAgent) {
            return null;
        }
        $ua = strtolower($userAgent);
        if (preg_match('/bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|preview|curl|wget/', $ua)) {
            return 'bot';
        }
        if (preg_match('/ipad|tablet|kindle|playbook|silk/', $ua)) {
            return 'tablet';
        }
        if (preg_match('/mobile|android|iphone|ipod|blackberry|opera mini|iemobile/', $ua)) {
            return 'mobile';
        }
        return 'desktop';
    }

    protected function parseDateRangeUtc(?string $dateFrom, ?string $dateTo): array
    {
        $startUtc = null;
        $endUtc = null;
        try {
            if (!empty($dateFrom)) {
                $startUtc = Carbon::parse($dateFrom, 'America/Sao_Paulo')->startOfDay()->setTimezone('UTC')->toDateTimeString();
            }
        } catch (\Throwable $e) {
            $startUtc = null;
        }
        try {
            if (!empty($dateTo)) {
                $endUtc = Carbon::parse($dateTo, 'America/Sao_Paulo')->endOfDay()->setTimezone('UTC')->toDateTimeString();
            }
        } catch (\Throwable $e) {
            $endUtc = null;
        }
        return [$startUtc, $endUtc];
    }

    protected function formatTimestampBr($raw): array
    {
        if (empty($raw)) {
            return ['iso' => null, 'br' => null];
        }
        try {
            $dt = Carbon::parse((string) $raw, 'UTC')->setTimezone('America/Sao_Paulo');
            return [
                'iso' => $dt->toIso8601String(),
                'br' => $dt->format('d/m/Y H:i'),
            ];
        } catch (\Throwable $e) {
            return ['iso' => null, 'br' => null];
        }
    }

    protected function extractCourseActivityIds($rawModules): array
    {
        $mods = is_string($rawModules) ? json_decode($rawModules, true) : $rawModules;
        if (!is_array($mods)) {
            return [];
        }
        $activityIds = [];
        foreach ($mods as $module) {
            if (!is_array($module)) {
                continue;
            }
            if (isset($module['atividades']) && is_array($module['atividades'])) {
                foreach ($module['atividades'] as $act) {
                    $raw = is_array($act) ? ($act['activity_id'] ?? $act['id'] ?? null) : null;
                    if (is_numeric($raw)) {
                        $activityIds[] = (int) $raw;
                    }
                }
            }
            if (isset($module['aviao']) && is_array($module['aviao'])) {
                foreach ($module['aviao'] as $aid) {
                    if (is_numeric($aid)) {
                        $activityIds[] = (int) $aid;
                    }
                }
            }
        }
        return array_values(array_unique($activityIds));
    }
}
