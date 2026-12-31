<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Comment;
use App\Models\Curso;
use App\Models\Activity;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Validator;
use App\Models\Option;
use App\Models\User;
use App\Jobs\ModerateCommentJob;
use App\Notifications\NewCommentNotification;
use App\Services\Ai\CommentAiModerationService;
use App\Services\Ai\LlmProviderFactory;
use App\Services\Qlib;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Log;
// Removido import duplicado de Curso para evitar FatalError

class CommentController extends Controller
{
    /**
     * isCommentEmailNotificationEnabled
     * pt-BR: Avalia se o envio de e-mail de novos comentários está explicitamente habilitado ('s').
     * en-US: Evaluates whether email notifications for new comments are explicitly enabled ('s').
     */
    public static function isCommentEmailNotificationEnabled(mixed $optionValue): bool
    {
        return strtolower(trim((string) ($optionValue ?? 'n'))) === 's';
    }

    /**
     * shouldNotifyAdminsByEmail
     * pt-BR: Lê a opção do tenant para decidir se notifica administradores por e-mail sobre comentários.
     *        Padrão desativado para evitar esgotamento da cota diária do Brevo.
     * en-US: Reads the tenant option to decide whether to email admins about new comments.
     *        Disabled by default to prevent exhausting Brevo's daily quota.
     */
    protected function shouldNotifyAdminsByEmail(): bool
    {
        return self::isCommentEmailNotificationEnabled(Qlib::qoption('notify_comment_email'));
    }

    /**
     * getGlobalMaxDepth
     * pt-BR: Retorna profundidade máxima global configurada em options (url='comments.max_depth'),
     *        com fallback para 3 quando inválida ou ausente.
     * en-US: Returns global max depth configured in options (url='comments.max_depth'),
     *        falling back to 3 when invalid or missing.
     */
    protected function getGlobalMaxDepth(): int
    {
        $raw = Option::where('url', 'comments.max_depth')->value('value');
        if (is_string($raw)) {
            $raw = trim($raw);
        }
        $n = is_numeric($raw) ? (int) $raw : 4;
        return $n > 0 ? $n : 4;
    }

    /**
     * getMaxDepthForTarget
     * pt-BR: Retorna profundidade máxima permitida de respostas para um alvo específico.
     *        Cursos podem definir em config['comments_max_depth']; caso contrário usa opção global.
     * en-US: Returns max allowed reply depth for a specific target.
     *        Courses may define config['comments_max_depth']; otherwise use global option.
     */
    protected function getMaxDepthForTarget(string $typeClass, int $targetId): int
    {
        if ($typeClass === Curso::class) {
            $curso = Curso::find($targetId);
            if ($curso && is_array($curso->config ?? null)) {
                $val = $curso->config['comments_max_depth'] ?? null;
                if (is_numeric($val)) {
                    $n = (int) $val;
                    if ($n > 0) return $n;
                }
            }
        }
        return $this->getGlobalMaxDepth();
    }

    /**
     * computeDepth
     * pt-BR: Calcula a profundidade atual de um comentário percorrendo a cadeia de pais.
     *        Comentário raiz possui profundidade 0; cada nível de resposta incrementa +1.
     * en-US: Computes current comment depth by walking up the parent chain.
     *        Root comment has depth 0; each reply level increments by +1.
     */
    protected function computeDepth(Comment $comment): int
    {
        $depth = 0;
        $seen = 0;
        $current = $comment;
        while ($current && $current->parent_id) {
            $seen++;
            if ($seen > 50) break; // safety against pathological cycles
            $parent = Comment::find($current->parent_id);
            if (!$parent) break;
            $depth++;
            $current = $parent;
        }
        return $depth;
    }
    /**
     * indexForCourse
     * PT: Lista comentários aprovados para um curso.
     * EN: List approved comments for a course.
     */
    /**
     * buildTree
     * PT: Constrói uma árvore hierárquica a partir de uma lista plana de comentários.
     * EN: Builds a hierarchical tree from a flat list of comments.
     */
    protected function buildTree($comments, $parentId = null)
    {
        $branch = [];
        foreach ($comments as $comment) {
            if ($comment->parent_id == $parentId) {
                $children = $this->buildTree($comments, $comment->id);
                $branch[] = [
                    'id' => $comment->id,
                    'parent_id' => $comment->parent_id,
                    'user_id' => $comment->user_id,
                    'user_name' => (!empty($comment->meta['ai_generated'])) ? 'Assistente IA' : optional($comment->user)->name,
                    'body' => $comment->body,
                    'rating' => $comment->rating,
                    'created_at' => optional($comment->created_at)->toISOString(),
                    'replies' => $children,
                ];
            }
        }
        return $branch;
    }

    public function indexForCourse(int $courseId)
    {
        $comments = Comment::where('commentable_type', Curso::class)
            ->where('commentable_id', $courseId)
            ->where('status', 'approved')
            ->orderBy('created_at', 'asc')
            ->get();

        $data = $this->buildTree($comments);

        return response()->json(['data' => $data], 200);
    }

    /**
     * indexForActivity
     * PT: Lista comentários aprovados para uma atividade.
     * EN: List approved comments for an activity.
     */
    public function indexForActivity(int $activityId)
    {
        $comments = Comment::where('commentable_type', Activity::class)
            ->where('commentable_id', $activityId)
            ->where('status', 'approved')
            ->orderBy('created_at', 'asc')
            ->get();

        $data = $this->buildTree($comments);

        return response()->json(['data' => $data], 200);
    }

    /**
     * store
     * PT: Cria um novo comentário (status pendente) para curso ou atividade.
     * EN: Create a new comment (pending status) for course or activity.
     */
    public function store(Request $request)
    {
        $user = Auth::user();
        if (!$user) {
            return response()->json(['error' => 'Não autenticado'], 401);
        }

        $validator = Validator::make($request->all(), [
            'target_type' => 'required|string|in:course,activity',
            'target_id' => 'required|integer',
            'body' => 'required|string|min:2',
            /**
             * rating
             * PT: Avaliação obrigatória entre 1 e 5 (estrelas) apenas para comentários raiz.
             *     Para respostas (quando `parent_id` é informado), a avaliação não é exigida.
             * EN: Required rating between 1 and 5 (stars) only for root comments.
             *     For replies (when `parent_id` is provided), rating is not required.
             */
            // PT: Permite `null` quando presente (respostas podem enviar `rating: null`).
            // EN: Allows `null` when present (replies may send `rating: null`).
            'rating' => 'nullable|integer|min:1|max:5|required_without:parent_id',
            /**
             * parent_id
             * PT: ID do comentário pai para respostas; opcional e deve existir.
             * EN: Parent comment ID for replies; optional and must exist.
             */
            'parent_id' => 'nullable|integer|exists:comments,id',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        $data = $validator->validated();
        $typeClass = $data['target_type'] === 'course' ? Curso::class : Activity::class;

        // pt-BR: Se houver parent_id, validar limite de profundidade configurado.
        // en-US: If parent_id is provided, validate configured max depth limit.
        $parentId = $data['parent_id'] ?? null;
        if ($parentId) {
            $parent = Comment::findOrFail((int) $parentId);
            $maxDepth = $this->getMaxDepthForTarget($typeClass, (int) $data['target_id']);
            $parentDepth = $this->computeDepth($parent);
            if (($parentDepth + 1) > $maxDepth) {
                return response()->json([
                    'errors' => [
                        'parent_id' => ["Limite de profundidade de respostas atingido (máx: {$maxDepth})."],
                    ],
                ], 422);
            }
        }

        $comment = Comment::create([
            'commentable_type' => $typeClass,
            'commentable_id' => (int) $data['target_id'],
            // PT: Salva como string para suportar UUID.
            // EN: Save as string to support UUID.
            'user_id' => (string) $user->id,
            'body' => (string) $data['body'],
            'rating' => $data['rating'] ?? null,
            'status' => 'pending',
            // PT/EN: Se houver parent_id, persistir como resposta.
            'parent_id' => $parentId ?? null,
        ]);

        if ($this->shouldNotifyAdminsByEmail()) {
            try {
                // Notificar administradores ativos (permission_id < 3)
                $admins = User::where('permission_id', '<', 3)
                    ->where('ativo', 's')
                    ->where('excluido', 'n')
                    ->get();
                Log::info('Tentando notificar administradores de novo comentário.', [
                    'count' => $admins->count(),
                    'emails' => $admins->pluck('email')->toArray(),
                    'comment_id' => $comment->id
                ]);
                if ($admins->isNotEmpty()) {
                    Notification::send($admins, new NewCommentNotification($comment));
                    Log::info('Notificações de novo comentário enviadas para a fila.');
                }
            } catch (\Exception $e) {
                Log::error('Erro ao enviar notificações de novo comentário: ' . $e->getMessage());
            }
        }

        // pt-BR: Alerta opcional por WhatsApp para os administradores.
        // en-US: Optional WhatsApp alert for administrators.
        try {
            app(\App\Services\Whatsapp\WhatsappAdminNotifier::class)->notifyComment($comment);
        } catch (\Throwable $e) {
            Log::error('Erro ao enfileirar notificação de comentário via WhatsApp: ' . $e->getMessage());
        }

        // pt-BR: Dispara moderação automática (IA / heurística) em fila se estiver habilitada.
        // en-US: Dispatch automatic moderation (AI / heuristic) job when enabled.
        try {
            $aiModeration = app(CommentAiModerationService::class);
            if (!empty($aiModeration->getSettings()['enabled'])) {
                ModerateCommentJob::dispatch($comment->id);
            }
        } catch (\Throwable $e) {
            Log::error('Erro ao enfileirar moderação automática de comentário: ' . $e->getMessage());
        }

        return response()->json([
            'message' => 'Comentário enviado para moderação',
            'data' => [
                'id' => $comment->id,
                'status' => $comment->status,
                'parent_id' => $comment->parent_id,
            ],
        ], 201);
    }

    /**
     * reply
     * PT: Cria uma resposta de moderador para um comentário existente. A resposta é aprovada automaticamente.
     * EN: Creates a moderator reply to an existing comment. The reply is automatically approved.
     */
    public function reply(Request $request, int $id)
    {
        $user = Auth::user();
        if (!$user) {
            return response()->json(['error' => 'Não autenticado'], 401);
        }

        // PT: Validação básica do corpo da resposta.
        // EN: Basic validation for reply body.
        $validator = Validator::make($request->all(), [
            'body' => 'required|string|min:2|max:500',
        ]);
        if ($validator->fails()) {
            return response()->json(['errors' => $validator->errors()], 422);
        }

        // PT: Carrega comentário pai e replica alvo.
        // EN: Load parent comment and replicate target.
        $parent = Comment::findOrFail($id);

        // pt-BR: Validar profundidade máxima antes de publicar resposta.
        // en-US: Validate max depth before publishing reply.
        $maxDepth = $this->getMaxDepthForTarget($parent->commentable_type, (int) $parent->commentable_id);
        $parentDepth = $this->computeDepth($parent);
        if (($parentDepth + 1) > $maxDepth) {
            return response()->json([
                'errors' => [
                    'parent_id' => ["Limite de profundidade de respostas atingido (máx: {$maxDepth})."],
                ],
            ], 422);
        }

        $reply = Comment::create([
            'commentable_type' => $parent->commentable_type,
            'commentable_id' => $parent->commentable_id,
            'user_id' => (string) $user->id,
            'body' => (string) $validator->validated()['body'],
            'rating' => null,
            'status' => 'approved',
            'parent_id' => $parent->id,
        ]);

        return response()->json([
            'message' => 'Resposta publicada',
            'data' => [
                'id' => $reply->id,
                'parent_id' => $parent->id,
                'status' => $reply->status,
            ],
        ], 201);
    }

    /**
     * adminIndex
     * PT: Lista comentários para moderação, com filtro opcional de status.
     * EN: List comments for moderation with optional status filter.
     */
    public function adminIndex(Request $request)
    {
        $status = $request->query('status');
        $userId = $request->query('user_id');
        $cType = $request->query('commentable_type');
        $cId = $request->query('commentable_id');

        $q = Comment::query()->with(['user:id,name', 'commentable']);
        if ($status) {
            $q->where('status', $status);
        }
        if ($userId) {
            $q->where('user_id', $userId);
        }
        if ($cType) {
            $q->where('commentable_type', $cType);
        }
        if ($cId) {
            $q->where('commentable_id', $cId);
        }

        $perPage = max(5, min((int) $request->query('per_page', 20), 50));
        $comments = $q->orderByDesc('created_at')->orderByDesc('id')->paginate($perPage);

        /**
         * Mapear itens para incluir campos amigáveis ao frontend.
         * PT: Adiciona `user_name` (nome completo do autor) e normaliza os campos retornados.
         * EN: Add `user_name` (author full name) and normalize returned fields for the frontend.
         */
        $comments->getCollection()->transform(function (Comment $c) {
            $commentable = $c->commentable;
            $title = null;
            if ($commentable) {
                // Activity model uses post_title, Curso model uses titulo/nome.
                $title = $commentable->post_title ?? $commentable->titulo ?? $commentable->nome ?? null;
            }

            return [
                'id' => $c->id,
                'parent_id' => $c->parent_id,
                'commentable_type' => $c->commentable_type,
                'commentable_id' => $c->commentable_id,
                'commentable_title' => $title,
                'user_id' => $c->user_id,
                // PT: Nome do usuário; `name` é o campo principal no modelo User.
                // EN: User display name; `name` is primary field in User model.
                'user_name' => (!empty($c->meta['ai_generated'])) ? 'Assistente IA' : optional($c->user)->name,
                'body' => $c->body,
                'rating' => $c->rating,
                'status' => $c->status,
                'meta' => $c->meta,
                'ai_moderation' => is_array($c->meta) ? ($c->meta['ai_moderation'] ?? null) : null,
                'created_at' => optional($c->created_at)->toISOString(),
            ];
        });

        return response()->json($comments, 200);
    }

    /**
     * repliesByParent
     * PT: Lista respostas de um comentário pai específico, com filtros opcionais.
     *     Aceita `status` (approved|pending|rejected|all) e paginação (`perPage`).
     * EN: List replies of a specific parent comment, with optional filters.
     *     Accepts `status` (approved|pending|rejected|all) and pagination (`perPage`).
     */
    public function repliesByParent(Request $request, int $id)
    {
        // Carrega o comentário pai; 404 caso inexistente.
        $parent = Comment::findOrFail($id);

        // Filtro de status: default 'approved'; 'all' retorna todos.
        $status = $request->query('status', 'approved');
        $perPage = max(1, (int) $request->query('perPage', 20));

        $q = $parent->replies()->with(['user:id,name'])->orderBy('created_at', 'asc');
        if ($status !== 'all') {
            $q->where('status', $status);
        }

        $replies = $q->paginate($perPage);

        // Normaliza saída com campos amigáveis ao frontend.
        $replies->getCollection()->transform(function (Comment $r) use ($parent) {
            return [
                'id' => $r->id,
                'parent_id' => $parent->id,
                'user_id' => $r->user_id,
                'user_name' => (!empty($r->meta['ai_generated'])) ? 'Assistente IA' : optional($r->user)->name,
                'body' => $r->body,
                'status' => $r->status,
                'created_at' => optional($r->created_at)->toISOString(),
            ];
        });

        return response()->json($replies, 200);
    }

    /**
     * approve
     * PT: Aprova um comentário.
     * EN: Approve a comment.
     */
    public function approve(int $id)
    {
        $comment = Comment::findOrFail($id);
        $comment->status = 'approved';
        $comment->save();
        return response()->json(['message' => 'Comentário aprovado'], 200);
    }

    /**
     * reject
     * PT: Rejeita um comentário.
     * EN: Reject a comment.
     */
    public function reject(int $id)
    {
        $comment = Comment::findOrFail($id);
        $comment->status = 'rejected';
        $comment->save();
        return response()->json(['message' => 'Comentário rejeitado'], 200);
    }

    /**
     * destroy
     * PT: Remove um comentário.
     * EN: Delete a comment.
     */
    public function destroy(int $id)
    {
        $comment = Comment::findOrFail($id);
        $comment->delete();
        return response()->json(['message' => 'Comentário removido'], 200);
    }

    /**
     * moderationSettings
     * pt-BR: Retorna configurações de moderação automática/IA, provedores disponíveis e total de pendentes.
     */
    public function moderationSettings(CommentAiModerationService $service)
    {
        return response()->json([
            'settings' => $service->getSettings(),
            'available_providers' => LlmProviderFactory::availableProviders(),
            'pending_count' => Comment::where('status', 'pending')->count(),
        ], 200);
    }

    /**
     * saveModerationSettings
     * pt-BR: Salva as configurações de moderação automática/IA.
     */
    public function saveModerationSettings(Request $request, CommentAiModerationService $service)
    {
        $validated = $request->validate([
            'enabled' => 'required|boolean',
            'mode' => 'required|string|in:auto_approve_safe,auto_approve_and_reply,auto_approve_all',
            'provider' => 'nullable|string|max:50',
            'model' => 'nullable|string|max:120',
            'auto_reply_praise' => 'nullable|boolean',
            'auto_reply_questions' => 'nullable|boolean',
            'custom_instructions' => 'nullable|string|max:2000',
            'responder_user_id' => 'nullable|string|max:100',
        ]);

        $saved = $service->saveSettings($validated);

        return response()->json([
            'message' => 'Configurações de moderação salvas com sucesso',
            'settings' => $saved,
        ], 200);
    }

    /**
     * aiTriagePending
     * pt-BR: Executa triagem automática (IA ou heurística) nos comentários pendentes existentes.
     */
    public function aiTriagePending(Request $request, CommentAiModerationService $service)
    {
        $limit = max(1, min((int) $request->input('limit', 15), 30));
        $pending = Comment::where('status', 'pending')
            ->whereNull('parent_id')
            ->orderBy('created_at', 'desc')
            ->limit($limit)
            ->get();

        $summary = [
            'processed' => 0,
            'approved' => 0,
            'rejected' => 0,
            'kept_pending' => 0,
            'replied' => 0,
            'errors' => 0,
        ];

        $settings = $service->getSettings();

        // Se o modo exige IA mas nenhum provedor está configurado, retorna aviso claro imediatamente
        if (($settings['mode'] ?? 'auto_approve_and_reply') !== 'auto_approve_all') {
            $hasProvider = collect(LlmProviderFactory::availableProviders())->contains(fn ($p) => !empty($p['configured']));
            if (!$hasProvider) {
                return response()->json([
                    'message' => 'Nenhum provedor de IA configurado. Cadastre Google Gemini, DeepSeek ou OpenAI em Configurações → Integrações, ou altere o modo para "Sem IA".',
                    'warning' => 'unconfigured_ai',
                    'summary' => $summary,
                    'remaining_pending' => Comment::where('status', 'pending')->count(),
                ], 422);
            }
        }

        try {
            $summary = $service->moderateBatch($pending, $settings);
        } catch (\Throwable $e) {
            Log::error('Erro na triagem em lote de comentários: ' . $e->getMessage());
            return response()->json([
                'message' => $e->getMessage(),
                'summary' => $summary,
                'remaining_pending' => Comment::where('status', 'pending')->count(),
            ], 422);
        }

        return response()->json([
            'message' => 'Triagem concluída',
            'summary' => $summary,
            'remaining_pending' => Comment::where('status', 'pending')->count(),
        ], 200);
    }

    /**
     * bulkApprovePending
     * pt-BR: Aprova em lote todos os comentários pendentes (ou apenas os IDs informados).
     */
    public function bulkApprovePending(Request $request)
    {
        $ids = $request->input('ids');
        $query = Comment::where('status', 'pending');
        if (is_array($ids) && count($ids) > 0) {
            $query->whereIn('id', $ids);
        }

        $approvedCount = $query->update(['status' => 'approved']);

        return response()->json([
            'message' => "{$approvedCount} comentário(s) aprovado(s) com sucesso",
            'approved_count' => $approvedCount,
            'remaining_pending' => Comment::where('status', 'pending')->count(),
        ], 200);
    }
}
