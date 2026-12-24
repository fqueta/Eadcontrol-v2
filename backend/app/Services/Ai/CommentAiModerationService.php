<?php

namespace App\Services\Ai;

use App\Models\Activity;
use App\Models\Comment;
use App\Models\Curso;
use App\Models\Option;
use App\Models\User;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

/**
 * CommentAiModerationService
 * pt-BR: Serviço de moderação automática e resposta inteligente de comentários via IA (ou heurística).
 * en-US: Automatic comment moderation and AI reply service (or heuristic auto-approval).
 */
class CommentAiModerationService
{
    public const OPTION_URL = 'comments.ai_moderation';

    public const DEFAULT_SETTINGS = [
        'enabled' => false,
        'mode' => 'auto_approve_and_reply', // auto_approve_safe | auto_approve_and_reply | auto_approve_all
        'provider' => '',
        'model' => '',
        'auto_reply_praise' => false,
        'auto_reply_questions' => true,
        'custom_instructions' => '',
        'responder_user_id' => null,
    ];

    public function getSettings(): array
    {
        $raw = Option::where('url', self::OPTION_URL)->value('value');
        $decoded = is_string($raw) ? json_decode($raw, true) : (is_array($raw) ? $raw : []);
        if (!is_array($decoded)) {
            $decoded = [];
        }

        return array_merge(self::DEFAULT_SETTINGS, $decoded);
    }

    public function saveSettings(array $input): array
    {
        $current = $this->getSettings();
        $merged = array_merge($current, [
            'enabled' => (bool) ($input['enabled'] ?? $current['enabled']),
            'mode' => in_array($input['mode'] ?? '', ['auto_approve_safe', 'auto_approve_and_reply', 'auto_approve_all'], true)
                ? (string) $input['mode']
                : $current['mode'],
            'provider' => trim((string) ($input['provider'] ?? $current['provider'])),
            'model' => trim((string) ($input['model'] ?? $current['model'])),
            'auto_reply_praise' => (bool) ($input['auto_reply_praise'] ?? $current['auto_reply_praise']),
            'auto_reply_questions' => (bool) ($input['auto_reply_questions'] ?? $current['auto_reply_questions']),
            'custom_instructions' => trim((string) ($input['custom_instructions'] ?? $current['custom_instructions'])),
            'responder_user_id' => isset($input['responder_user_id']) && $input['responder_user_id'] !== ''
                ? (string) $input['responder_user_id']
                : null,
        ]);

        Option::updateOrCreate(
            ['url' => self::OPTION_URL],
            [
                'name' => 'Moderação Automática de Comentários (IA)',
                'value' => json_encode($merged, JSON_UNESCAPED_UNICODE),
                'ativo' => 's',
            ]
        );

        return $merged;
    }

    /**
     * Executa a moderação (heurística ou via LLM) sobre um comentário pendente.
     */
    public function moderateComment(Comment $comment, ?array $settingsOverride = null): array
    {
        $settings = $settingsOverride ? array_merge($this->getSettings(), $settingsOverride) : $this->getSettings();
        $mode = $settings['mode'] ?? 'auto_approve_and_reply';

        // Modo simples sem IA: aprova automaticamente se não parecer spam/ofensivo
        if ($mode === 'auto_approve_all') {
            $heuristic = $this->evaluateHeuristic((string) $comment->body);
            return $this->applyDecision($comment, $heuristic, $settings);
        }

        // Modos com IA (auto_approve_safe ou auto_approve_and_reply)
        $providerName = $this->resolveProviderName($settings['provider'] ?? '');
        if (!$providerName) {
            return [
                'status' => $comment->status,
                'category' => 'unconfigured',
                'action' => 'review',
                'replied' => false,
                'reason' => 'Nenhum provedor de IA configurado em Integrações.',
            ];
        }

        $overrides = [];
        if (!empty($settings['model'])) {
            $overrides['default_model'] = $settings['model'];
            $overrides['model'] = $settings['model'];
        }

        $provider = LlmProviderFactory::create($providerName, $overrides);
        $context = $this->buildTargetContext($comment);

        $systemPrompt = $this->buildSystemPrompt($settings, $context);
        $userPrompt = "Comentário do aluno (avaliação: " . ($comment->rating ? "{$comment->rating}/5" : "sem nota") . "):\n" . trim((string) $comment->body);

        $llmResponse = $provider->chat([
            ['role' => 'system', 'content' => $systemPrompt],
            ['role' => 'user', 'content' => $userPrompt],
        ], [
            'temperature' => 0.2,
            'max_tokens' => 800,
            'response_mime_type' => 'application/json',
            'thinking_level' => 'minimal',
        ]);

        $decision = $this->parseAiDecision($llmResponse->content);
        return $this->applyDecision($comment, $decision, $settings);
    }

    /**
     * Modera um lote de comentários em uma ÚNICA chamada à IA (evita timeout e limite de requisições/minuto).
     */
    public function moderateBatch($comments, ?array $settingsOverride = null): array
    {
        $settings = $settingsOverride ? array_merge($this->getSettings(), $settingsOverride) : $this->getSettings();
        $mode = $settings['mode'] ?? 'auto_approve_and_reply';

        $summary = [
            'processed' => 0,
            'approved' => 0,
            'rejected' => 0,
            'kept_pending' => 0,
            'replied' => 0,
            'errors' => 0,
        ];

        if ($comments->isEmpty()) {
            return $summary;
        }

        // Modo heurístico (sem IA)
        if ($mode === 'auto_approve_all') {
            foreach ($comments as $comment) {
                $heuristic = $this->evaluateHeuristic((string) $comment->body);
                $res = $this->applyDecision($comment, $heuristic, $settings);
                $this->accumulateSummary($summary, $res);
            }
            return $summary;
        }

        $providerName = $this->resolveProviderName($settings['provider'] ?? '');
        if (!$providerName) {
            throw new \RuntimeException('Nenhum provedor de IA configurado em Integrações.');
        }

        $overrides = [];
        if (!empty($settings['model'])) {
            $overrides['default_model'] = $settings['model'];
            $overrides['model'] = $settings['model'];
        }

        $provider = LlmProviderFactory::create($providerName, $overrides);

        $items = [];
        foreach ($comments as $comment) {
            $items[] = [
                'id' => (int) $comment->id,
                'rating' => $comment->rating,
                'body' => Str::limit(trim((string) $comment->body), 500),
            ];
        }

        $extra = trim((string) ($settings['custom_instructions'] ?? ''));
        $extraBlock = $extra !== '' ? "\nInstruções adicionais da escola:\n{$extra}\n" : '';

        $systemPrompt = <<<PROMPT
Você é o assistente de moderação de comentários de uma plataforma de cursos online (EAD).
Analise a lista de comentários enviada em JSON e responda EXCLUSIVAMENTE com um JSON válido no formato de array:
[
  {
    "id": 123,
    "category": "praise" | "question" | "support" | "spam" | "offensive",
    "action": "approve" | "reject" | "review",
    "reply": "resposta curta em português do Brasil (máx. 280 caracteres) ou null",
    "reason": "motivo curto em português (máx. 100 caracteres)"
  }
]

Regras:
1. "praise" (elogios, agradecimentos, comentários positivos ou neutros sobre a aula): action = "approve", reply = null (ou agradecimento curto).
2. "question" (dúvida simples sobre o curso/aula): action = "approve" e escreva resposta clara em "reply". Se exigir verificação humana específica, action = "review" com rascunho em "reply".
3. "support" (problema técnico, acesso, pagamento, certificado, reclamação): action = "review" com rascunho de resposta em "reply".
4. "spam" ou "offensive": action = "reject", reply = null.
Retorne EXATAMENTE um item para cada "id" recebido.
{$extraBlock}
PROMPT;

        $llmResponse = $provider->chat([
            ['role' => 'system', 'content' => $systemPrompt],
            ['role' => 'user', 'content' => json_encode($items, JSON_UNESCAPED_UNICODE)],
        ], [
            'temperature' => 0.2,
            'max_tokens' => 2500,
            'response_mime_type' => 'application/json',
            'thinking_level' => 'minimal',
        ]);

        $raw = trim($llmResponse->content);
        if (preg_match('/\[[\s\S]*\]/', $raw, $m)) {
            $raw = $m[0];
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            throw new \RuntimeException('Não foi possível interpretar a resposta em lote da IA.');
        }

        $decisionsById = [];
        foreach ($decoded as $row) {
            if (is_array($row) && isset($row['id'])) {
                $decisionsById[(int) $row['id']] = [
                    'category' => in_array($row['category'] ?? '', ['praise', 'question', 'support', 'spam', 'offensive'], true) ? $row['category'] : 'question',
                    'action' => in_array($row['action'] ?? '', ['approve', 'reject', 'review'], true) ? $row['action'] : 'review',
                    'reply' => isset($row['reply']) && is_string($row['reply']) && trim($row['reply']) !== '' ? Str::limit(trim($row['reply']), 480, '') : null,
                    'reason' => isset($row['reason']) && is_string($row['reason']) ? Str::limit(trim($row['reason']), 150, '') : 'Triagem automática por IA',
                ];
            }
        }

        foreach ($comments as $comment) {
            $decision = $decisionsById[(int) $comment->id] ?? [
                'category' => 'review',
                'action' => 'review',
                'reply' => null,
                'reason' => 'Item não retornado pela IA; mantido para revisão.',
            ];
            $res = $this->applyDecision($comment, $decision, $settings);
            $this->accumulateSummary($summary, $res);
        }

        return $summary;
    }

    protected function accumulateSummary(array &$summary, array $res): void
    {
        $summary['processed']++;
        if (($res['status'] ?? '') === 'approved') {
            $summary['approved']++;
        } elseif (($res['status'] ?? '') === 'rejected') {
            $summary['rejected']++;
        } else {
            $summary['kept_pending']++;
        }
        if (!empty($res['replied'])) {
            $summary['replied']++;
        }
    }

    protected function resolveProviderName(string $preferred): ?string
    {
        $available = LlmProviderFactory::availableProviders();
        if ($preferred !== '') {
            foreach ($available as $p) {
                if ($p['name'] === $preferred && !empty($p['configured'])) {
                    return $p['name'];
                }
            }
        }

        $default = strtolower((string) config('ai.default_provider', 'openai'));
        foreach ($available as $p) {
            if ($p['name'] === $default && !empty($p['configured'])) {
                return $p['name'];
            }
        }

        foreach ($available as $p) {
            if (!empty($p['configured'])) {
                return $p['name'];
            }
        }

        return null;
    }

    protected function evaluateHeuristic(string $body): array
    {
        $lower = mb_strtolower(trim($body));
        $hasSuspiciousLink = (bool) preg_match('/(https?:\/\/|www\.|bit\.ly|t\.me\/|wa\.me\/)/i', $lower);
        $offensiveWords = ['porra', 'caralho', 'puta', 'filho da puta', 'vai se foder', 'merda', 'lixo de curso', 'golpe', 'fraude'];
        foreach ($offensiveWords as $word) {
            if (str_contains($lower, $word)) {
                return [
                    'category' => 'offensive',
                    'action' => 'review',
                    'reply' => null,
                    'reason' => 'Retido pelo filtro de palavras para revisão manual.',
                ];
            }
        }

        if ($hasSuspiciousLink) {
            return [
                'category' => 'spam',
                'action' => 'review',
                'reply' => null,
                'reason' => 'Comentário contém link externo; retido para revisão manual.',
            ];
        }

        return [
            'category' => 'praise',
            'action' => 'approve',
            'reply' => null,
            'reason' => 'Aprovado automaticamente pelo filtro heurístico.',
        ];
    }

    protected function buildTargetContext(Comment $comment): string
    {
        try {
            if ($comment->commentable_type === Activity::class) {
                $act = Activity::find($comment->commentable_id);
                if ($act) {
                    $title = $act->post_title ?? 'Atividade';
                    $desc = Str::limit(strip_tags((string) ($act->post_content ?? '')), 500);
                    return "Tipo: Aula/Atividade\nTítulo: {$title}\nDescrição: {$desc}";
                }
            } elseif ($comment->commentable_type === Curso::class) {
                $curso = Curso::find($comment->commentable_id);
                if ($curso) {
                    $title = $curso->titulo ?? $curso->nome ?? 'Curso';
                    $desc = Str::limit(strip_tags((string) ($curso->descricao ?? '')), 500);
                    return "Tipo: Curso\nTítulo: {$title}\nDescrição: {$desc}";
                }
            }
        } catch (\Throwable $e) {
            Log::warning('CommentAiModerationService context load failed: ' . $e->getMessage());
        }

        return 'Contexto: Plataforma EAD';
    }

    protected function buildSystemPrompt(array $settings, string $context): string
    {
        $extra = trim((string) ($settings['custom_instructions'] ?? ''));
        $extraBlock = $extra !== '' ? "\nInstruções adicionais da escola:\n{$extra}\n" : '';

        return <<<PROMPT
Você é o assistente de moderação de comentários de uma plataforma de cursos online (EAD).
Analise o comentário do aluno abaixo considerando o contexto da aula/curso e responda EXCLUSIVAMENTE com um JSON válido (sem markdown, sem texto fora do JSON) no formato:
{
  "category": "praise" | "question" | "support" | "spam" | "offensive",
  "action": "approve" | "reject" | "review",
  "reply": "resposta curta e acolhedora em português do Brasil (máx. 350 caracteres) ou null",
  "reason": "motivo curto em português (máx. 120 caracteres)"
}

Regras:
1. "praise" (elogios, agradecimentos, comentários positivos ou neutros sobre a aula): action = "approve". Se útil, sugira um agradecimento breve em "reply".
2. "question" (dúvida simples sobre o conteúdo da aula que você consegue responder com segurança pelo contexto): action = "approve" e escreva uma resposta clara e educada em "reply". Se exigir verificação humana específica, use action = "review" e deixe uma sugestão em "reply".
3. "support" (problema técnico, acesso, pagamento, certificado, reclamação): action = "review" (para o administrador analisar) e sugira um rascunho de resposta em "reply".
4. "spam" ou "offensive" (propaganda, links suspeitos, ofensas): action = "reject", reply = null.
{$extraBlock}
Contexto do alvo:
{$context}
PROMPT;
    }

    protected function parseAiDecision(string $rawContent): array
    {
        $trimmed = trim($rawContent);
        if (preg_match('/\{[\s\S]*\}/', $trimmed, $m)) {
            $trimmed = $m[0];
        }
        $decoded = json_decode($trimmed, true);
        if (!is_array($decoded)) {
            return [
                'category' => 'review',
                'action' => 'review',
                'reply' => null,
                'reason' => 'Não foi possível interpretar a resposta da IA; mantido para revisão.',
            ];
        }

        $category = in_array($decoded['category'] ?? '', ['praise', 'question', 'support', 'spam', 'offensive'], true)
            ? $decoded['category']
            : 'question';
        $action = in_array($decoded['action'] ?? '', ['approve', 'reject', 'review'], true)
            ? $decoded['action']
            : 'review';
        $reply = isset($decoded['reply']) && is_string($decoded['reply']) && trim($decoded['reply']) !== ''
            ? Str::limit(trim($decoded['reply']), 480, '')
            : null;
        $reason = isset($decoded['reason']) && is_string($decoded['reason'])
            ? Str::limit(trim($decoded['reason']), 150, '')
            : 'Triagem automática por IA';

        return [
            'category' => $category,
            'action' => $action,
            'reply' => $reply,
            'reason' => $reason,
        ];
    }

    protected function applyDecision(Comment $comment, array $decision, array $settings): array
    {
        $mode = $settings['mode'] ?? 'auto_approve_and_reply';
        $category = $decision['category'] ?? 'question';
        $action = $decision['action'] ?? 'review';
        $replyText = $decision['reply'] ?? null;
        $reason = $decision['reason'] ?? '';

        $replied = false;

        if ($action === 'approve') {
            $comment->status = 'approved';
        } elseif ($action === 'reject') {
            $comment->status = 'rejected';
        }

        // Verifica se deve publicar resposta automática
        $shouldReply = $action === 'approve'
            && $mode === 'auto_approve_and_reply'
            && !empty($replyText)
            && (
                ($category === 'praise' && !empty($settings['auto_reply_praise'])) ||
                ($category === 'question' && !empty($settings['auto_reply_questions']))
            );

        if ($shouldReply) {
            $responderId = $settings['responder_user_id'] ?? null;
            if (!$responderId) {
                $responderId = (string) (User::where('permission_id', '<', 3)->orderBy('permission_id')->value('id') ?? '');
            }
            if ($responderId !== '') {
                Comment::create([
                    'commentable_type' => $comment->commentable_type,
                    'commentable_id' => $comment->commentable_id,
                    'user_id' => (string) $responderId,
                    'body' => $replyText,
                    'rating' => null,
                    'status' => 'approved',
                    'parent_id' => $comment->id,
                    'meta' => [
                        'ai_generated' => true,
                        'generated_at' => now()->toIso8601String(),
                    ],
                ]);
                $replied = true;
            }
        }

        $meta = is_array($comment->meta) ? $comment->meta : [];
        $meta['ai_moderation'] = [
            'category' => $category,
            'action' => $action,
            'reason' => $reason,
            'auto_replied' => $replied,
            'draft_reply' => !$replied ? $replyText : null,
            'moderated_at' => now()->toIso8601String(),
        ];
        $comment->meta = $meta;
        $comment->save();

        return [
            'status' => $comment->status,
            'category' => $category,
            'action' => $action,
            'replied' => $replied,
            'reason' => $reason,
        ];
    }
}
