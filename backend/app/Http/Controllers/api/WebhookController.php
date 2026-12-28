<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\api\MetricasController;
use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Response;

/**
 * Controller para gerenciar webhooks
 * Processa requisições de webhooks de diferentes serviços
 */
class WebhookController extends Controller
{
    /**
     * Processar webhook com um endpoint
     *
     * @param Request $request
     * @param string $endp1 Primeiro parâmetro do endpoint
     * @return \Illuminate\Http\JsonResponse
     */
    public function handleSingleEndpoint(Request $request, string $endp1)
    {
        try {
            $configuredSecret = (string) config('services.webhook.secret', '');
            if ($configuredSecret !== '' && !$this->verifyIncomingWebhookAuth($request, $configuredSecret)) {
                Log::warning('Webhook rejeitado - autenticação inválida', ['endpoint' => $endp1, 'ip' => $request->ip()]);
                return response()->json(['success' => false, 'message' => 'Assinatura ou token de webhook inválido'], 401);
            }

            // Log da requisição recebida
            Log::info('Webhook recebido - Endpoint único', [
                'endpoint' => $endp1,
                'method' => $request->method(),
                'headers' => $request->headers->all(),
                'payload' => $request->all(),
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent()
            ]);

            // Processar webhook baseado no endpoint
            $result = $this->processWebhook($endp1, null, $request);

            return response()->json([
                'success' => true,
                'message' => 'Webhook processado com sucesso',
                'endpoint' => $endp1,
                'data' => $result
            ], 200);

        } catch (\Exception $e) {
            Log::error('Erro ao processar webhook - Endpoint único', [
                'endpoint' => $endp1,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString()
            ]);

            $payload = [
                'success' => false,
                'message' => 'Erro ao processar webhook',
            ];
            if (config('app.debug')) {
                $payload['error'] = $e->getMessage();
            }

            return response()->json($payload, 500);
        }
    }

    /**
     * Processar webhook com dois endpoints
     *
     * @param Request $request
     * @param string $endp1 Primeiro parâmetro do endpoint
     * @param string $endp2 Segundo parâmetro do endpoint
     * @return \Illuminate\Http\JsonResponse
     */
    public function handleDoubleEndpoint(Request $request, string $endp1, string $endp2)
    {
        try {
            $configuredSecret = (string) config('services.webhook.secret', '');
            if ($configuredSecret !== '' && !$this->verifyIncomingWebhookAuth($request, $configuredSecret)) {
                Log::warning('Webhook rejeitado - autenticação inválida', ['endpoint1' => $endp1, 'endpoint2' => $endp2, 'ip' => $request->ip()]);
                return response()->json(['success' => false, 'message' => 'Assinatura ou token de webhook inválido'], 401);
            }

            // Log da requisição recebida
            Log::info('Webhook recebido - Endpoint duplo', [
                'endpoint1' => $endp1,
                'endpoint2' => $endp2,
                'method' => $request->method(),
                'headers' => $request->headers->all(),
                'payload' => $request->all(),
                'ip' => $request->ip(),
                'user_agent' => $request->userAgent()
            ]);

            // Processar webhook baseado nos endpoints
            $result = $this->processWebhook($endp1, $endp2, $request);

            return response()->json([
                'success' => true,
                'message' => 'Webhook processado com sucesso',
                'endpoint1' => $endp1,
                'endpoint2' => $endp2,
                'data' => $result
            ], 200);

        } catch (\Exception $e) {
            Log::error('Erro ao processar webhook - Endpoint duplo', [
                'endpoint1' => $endp1,
                'endpoint2' => $endp2,
                'error' => $e->getMessage(),
                'trace' => $e->getTraceAsString()
            ]);

            $payload = [
                'success' => false,
                'message' => 'Erro ao processar webhook',
            ];
            if (config('app.debug')) {
                $payload['error'] = $e->getMessage();
            }

            return response()->json($payload, 500);
        }
    }

    /**
     * Valida webhook por assinatura HMAC (X-Webhook-Signature) ou token em tempo constante (X-Webhook-Token).
     */
    private function verifyIncomingWebhookAuth(Request $request, string $secret): bool
    {
        if ($this->validateWebhookSignature($request, $secret)) {
            return true;
        }

        $token = (string) ($request->header('X-Webhook-Token') ?? '');
        if ($token !== '' && hash_equals($secret, $token)) {
            return true;
        }

        return false;
    }

    /**
     * Processar lógica específica do webhook baseado nos endpoints
     *
     * @param string $endp1
     * @param string|null $endp2
     * @param Request $request
     * @return array
     */
    private function processWebhook(string $endp1, ?string $endp2, Request $request): array
    {
        $payload = $request->all();
        $headers = $request->headers->all();
        // dd($request->all());
        // Lógica específica baseada nos endpoints
        switch ($endp1) {
            case 'payment':
                return $this->processPaymentWebhook($endp2, $payload, $headers);

            case 'notification':
                return $this->processNotificationWebhook($endp2, $payload, $headers);

            case 'integration':
                return $this->processIntegrationWebhook($endp2, $payload, $headers);

            case 'system':
                return $this->processSystemWebhook($endp2, $payload, $headers);

            case 'metrics':
                return $this->processMetricsWebhook($endp2, $payload, $headers);

            default:
                return $this->processGenericWebhook($endp1, $endp2, $payload, $headers);
        }
    }

    /**
     * Processar webhooks de pagamento
     *
     * @param string|null $endp2
     * @param array $payload
     * @param array $headers
     * @return array
     */
    private function processPaymentWebhook(?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook de pagamento', [
            'sub_endpoint' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);

        // Implementar lógica específica de pagamento
        return [
            'type' => 'payment',
            'sub_type' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload)
        ];
    }
    private function processMetricsWebhook(?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook de métricas', [
            'sub_endpoint' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);
        $proccess = (new MetricasController())->processWebhook($endp2, $payload, $headers);
        // Implementar lógica específica de métricas
        return [
            'type' => 'metrics',
            'sub_type' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload),
            'data' => $proccess
        ];
    }

    /**
     * Processar webhooks de notificação
     *
     * @param string|null $endp2
     * @param array $payload
     * @param array $headers
     * @return array
     */
    private function processNotificationWebhook(?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook de notificação', [
            'sub_endpoint' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);

        // Implementar lógica específica de notificação
        return [
            'type' => 'notification',
            'sub_type' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload)
        ];
    }

    /**
     * Processar webhooks de integração
     *
     * @param string|null $endp2
     * @param array $payload
     * @param array $headers
     * @return array
     */
    private function processIntegrationWebhook(?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook de integração', [
            'sub_endpoint' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);

        // Implementar lógica específica de integração
        return [
            'type' => 'integration',
            'sub_type' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload)
        ];
    }

    /**
     * Processar webhooks de sistema
     *
     * @param string|null $endp2
     * @param array $payload
     * @param array $headers
     * @return array
     */
    private function processSystemWebhook(?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook de sistema', [
            'sub_endpoint' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);

        // Implementar lógica específica de sistema
        return [
            'type' => 'system',
            'sub_type' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload)
        ];
    }

    /**
     * Processar webhooks genéricos
     *
     * @param string $endp1
     * @param string|null $endp2
     * @param array $payload
     * @param array $headers
     * @return array
     */
    private function processGenericWebhook(string $endp1, ?string $endp2, array $payload, array $headers): array
    {
        Log::info('Processando webhook genérico', [
            'endpoint1' => $endp1,
            'endpoint2' => $endp2,
            'payload_keys' => array_keys($payload)
        ]);

        // Lógica genérica para webhooks não específicos
        return [
            'type' => 'generic',
            'endpoint1' => $endp1,
            'endpoint2' => $endp2,
            'processed_at' => now()->toISOString(),
            'payload_received' => !empty($payload)
        ];
    }

    /**
     * Validar assinatura do webhook (se necessário)
     *
     * @param Request $request
     * @param string $secret
     * @return bool
     */
    private function validateWebhookSignature(Request $request, string $secret): bool
    {
        $signature = $request->header('X-Webhook-Signature');

        if (!$signature) {
            return false;
        }

        $payload = $request->getContent();
        $expectedSignature = hash_hmac('sha256', $payload, $secret);

        return hash_equals($expectedSignature, $signature);
    }

    /**
     * Verificar se o webhook está autorizado
     *
     * @param Request $request
     * @return bool
     */
    private function isAuthorized(Request $request): bool
    {
        // Implementar lógica de autorização se necessário
        // Por exemplo, verificar IP whitelist, tokens, etc.

        $authToken = $request->header('Authorization');
        $webhookToken = $request->header('X-Webhook-Token');

        // Exemplo básico de verificação
        return !empty($authToken) || !empty($webhookToken);
    }
}
