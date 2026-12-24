<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Activity;
use App\Models\CertificateBackground;
use App\Models\CertificateModel;
use App\Models\Matricula;
use App\Models\Option;
use App\Models\Post;
use App\Models\Turma;
use App\Services\Qlib;
use Barryvdh\DomPDF\Facade\Pdf;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Facades\Validator;

class CertificatesController extends Controller
{
    /**
     * generatePdf
     * pt-BR: Gera o PDF do certificado para uma matrícula específica.
     *        Carrega o modelo do banco, resolve placeholders e injeta QR Code.
     * en-US: Generates certificate PDF for a specific enrollment.
     *        Loads template from DB, resolves placeholders and injects QR Code.
     */
    public function generatePdf($matriculaId)
    {
        try {
            $matricula = Matricula::with(['student', 'course'])->find($matriculaId);

            if (!$matricula) {
                return response()->json(['error' => 'Matrícula não encontrada'], 404);
            }

            // Carrega o modelo (global ou da turma da matrícula) definido em Option
            // EN: Loads the model (global or from the enrollment's class) defined in Option
            $config = $this->resolveTemplateConfig($matricula);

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

            return $pdf->stream('certificado_' . $matriculaId . '.pdf');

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
     * resolveTemplateConfig
     * pt-BR: Resolve a configuração do modelo de certificado para uma matrícula.
     *        Prioridade: modelo vinculado ao convite da matrícula > modelo vinculado
     *        à turma da matrícula > modelo global (id_turma NULL) > Option legada.
     * en-US: Resolves certificate template config for an enrollment.
     *        Priority: model bound to the enrollment invite > model bound to the
     *        enrollment class > global model (id_turma NULL) > legacy Option.
     */
    protected function resolveTemplateConfig(Matricula $matricula): array
    {
        // 1. Verifica se a matrícula veio de um convite com modelo de certificado definido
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
                        $certModelId = (int) (($invite->config ?? [])['certificate_model_id'] ?? 0);
                        if ($certModelId > 0) {
                            $inviteModel = CertificateModel::where('id', $certModelId)->where('ativo', 's')->first();
                            if ($inviteModel && !empty($inviteModel->config)) {
                                return (array) $inviteModel->config;
                            }
                        }
                    }
                    break;
                }
            }
        }

        // 2. Modelo vinculado à turma da matrícula
        $turmaId = (int) ($matricula->id_turma ?? 0);

        if ($turmaId > 0) {
            $model = CertificateModel::where('id_turma', $turmaId)->where('ativo', 's')->first();
            if ($model && !empty($model->config)) {
                return (array) $model->config;
            }
        }

        $global = CertificateModel::whereNull('id_turma')->where('ativo', 's')->first();
        if ($global && !empty($global->config)) {
            return (array) $global->config;
        }

        $model = Option::where('name', 'certificateTemplate')->first();
        return $model ? (array) json_decode($model->value, true) : [];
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
    public function publicView($enrollmentId, $hash)
    {
        try {
            $expectedHash = substr(hash_hmac('sha256', $enrollmentId, config('app.key')), 0, 16);
            if ($hash !== $expectedHash) {
                return response()->json(['error' => 'Acesso não autorizado.'], 403);
            }

            return $this->generatePdf($enrollmentId);
        } catch (\Exception $e) {
            return response()->json(['error' => 'Erro ao abrir certificado.'], 500);
        }
    }
}
