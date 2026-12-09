<?php

namespace App\Services\Media;

use App\Http\Controllers\api\ApiCredentialController;
use Aws\S3\S3Client;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Str;

class R2StorageService
{
    protected ?S3Client $client = null;
    protected string $bucket = '';
    protected string $publicUrl = '';
    protected string $accountId = '';

    public function __construct()
    {
        $this->bootstrap();
    }

    /**
     * Inicializa o cliente S3 apontando para o Cloudflare R2 com base nas credenciais do tenant ou .env.
     */
    protected function bootstrap(): void
    {
        $cred = ApiCredentialController::get('cloudflare-r2')
             ?? ApiCredentialController::get('r2');

        $config = $cred ? ($cred->config ?? []) : [];

        $this->accountId = trim($config['account_id'] ?? env('R2_ACCOUNT_ID', ''));
        $accessKey = trim($config['access_key_id'] ?? env('R2_ACCESS_KEY_ID', ''));
        $secretKey = trim($config['secret_access_key'] ?? ($config['pass'] ?? env('R2_SECRET_ACCESS_KEY', '')));
        $this->bucket = trim($config['bucket'] ?? env('R2_BUCKET', ''));
        $this->publicUrl = rtrim($config['public_url'] ?? env('R2_PUBLIC_URL', ''), '/');

        if ($this->accountId && $accessKey && $secretKey && $this->bucket) {
            $endpoint = "https://{$this->accountId}.r2.cloudflarestorage.com";
            $this->client = new S3Client([
                'version' => 'latest',
                'region' => 'auto',
                'endpoint' => $endpoint,
                'credentials' => [
                    'key' => $accessKey,
                    'secret' => $secretKey,
                ],
                'use_path_style_endpoint' => true,
            ]);
        }
    }

    /**
     * Verifica se o R2 está devidamente configurado e pronto para uso.
     */
    public function isConfigured(): bool
    {
        return $this->client !== null && !empty($this->bucket);
    }

    /**
     * Configura automaticamente as regras de CORS no bucket do R2 para permitir upload direto via navegador.
     */
    public function ensureCors(): bool
    {
        if (!$this->isConfigured()) {
            return false;
        }

        try {
            $this->client->putBucketCors([
                'Bucket' => $this->bucket,
                'CORSConfiguration' => [
                    'CORSRules' => [
                        [
                            'AllowedHeaders' => ['*'],
                            'AllowedMethods' => ['GET', 'PUT', 'POST', 'HEAD', 'DELETE'],
                            'AllowedOrigins' => ['*'],
                            'ExposeHeaders'  => ['ETag'],
                            'MaxAgeSeconds'  => 3600,
                        ],
                    ],
                ],
            ]);
            return true;
        } catch (\Throwable $e) {
            \Log::warning("R2StorageService: erro ao configurar CORS no bucket {$this->bucket}: " . $e->getMessage());
            return false;
        }
    }

    /**
     * Garante CORS com cache para evitar chamadas repetidas ao iniciar sessões multipart.
     * Falha silenciosamente caso a credencial não tenha permissão de PutBucketCors.
     */
    public function ensureCorsCached(): void
    {
        if (!$this->isConfigured()) {
            return;
        }

        $tenantId = tenancy()->tenant?->id ?? 'default';
        $cacheKey = "r2_cors_multipart_ensured:{$tenantId}:{$this->bucket}";

        try {
            Cache::remember($cacheKey, 21600, fn () => $this->ensureCors());
        } catch (\Throwable $e) {
            \Log::debug("R2StorageService: falha ao garantir CORS em cache: " . $e->getMessage());
        }
    }

    /**
     * Inicia um upload multipart no Cloudflare R2.
     *
     * @return array{upload_id: string, path: string, public_url: string}
     */
    public function createMultipartUpload(string $path, string $mimeType = 'video/webm'): array
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $cleanPath = ltrim($path, '/');
        $result = $this->client->createMultipartUpload([
            'Bucket'      => $this->bucket,
            'Key'         => $cleanPath,
            'ContentType' => $mimeType,
        ]);

        $uploadId = (string) ($result['UploadId'] ?? '');
        if ($uploadId === '') {
            throw new \RuntimeException("Cloudflare R2 não retornou UploadId para o upload multipart.");
        }

        return [
            'upload_id'  => $uploadId,
            'path'       => $cleanPath,
            'public_url' => $this->getPublicUrl($cleanPath),
        ];
    }

    /**
     * Gera uma URL pré-assinada para envio de uma parte individual (UploadPart).
     * Não inclui ContentType no comando assinado para compatibilidade com PUT direto do navegador.
     *
     * @return array{part_number: int, upload_url: string, expires_in_minutes: int}
     */
    public function createPresignedPartUrl(string $path, string $uploadId, int $partNumber, int $expiresMinutes = 60): array
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $cleanPath = ltrim($path, '/');
        $cmd = $this->client->getCommand('UploadPart', [
            'Bucket'     => $this->bucket,
            'Key'        => $cleanPath,
            'UploadId'   => $uploadId,
            'PartNumber' => $partNumber,
        ]);

        $request = $this->client->createPresignedRequest($cmd, "+{$expiresMinutes} minutes");

        return [
            'part_number'        => $partNumber,
            'upload_url'         => (string) $request->getUri(),
            'expires_in_minutes' => $expiresMinutes,
        ];
    }

    /**
     * Conclui um upload multipart no Cloudflare R2 juntando todas as partes confirmadas.
     *
     * @param array<int, array{part_number?: int, PartNumber?: int, etag?: string, ETag?: string}> $parts
     * @return array{path: string, public_url: string, etag: string, size_bytes: int}
     */
    public function completeMultipartUpload(string $path, string $uploadId, array $parts): array
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $cleanPath = ltrim($path, '/');
        $normalizedParts = [];

        foreach ($parts as $part) {
            $partNumber = (int) ($part['PartNumber'] ?? $part['part_number'] ?? 0);
            $rawEtag = trim((string) ($part['ETag'] ?? $part['etag'] ?? ''));
            if ($partNumber <= 0 || $rawEtag === '') {
                continue;
            }

            $normalizedParts[$partNumber] = [
                'PartNumber' => $partNumber,
                'ETag'       => '"' . trim($rawEtag, '"') . '"',
            ];
        }

        if (empty($normalizedParts)) {
            throw new \InvalidArgumentException("Nenhuma parte válida informada para concluir o upload multipart.");
        }

        ksort($normalizedParts);

        $result = $this->client->completeMultipartUpload([
            'Bucket'          => $this->bucket,
            'Key'             => $cleanPath,
            'UploadId'        => $uploadId,
            'MultipartUpload' => [
                'Parts' => array_values($normalizedParts),
            ],
        ]);

        $head = $this->headObject($cleanPath);

        return [
            'path'       => $cleanPath,
            'public_url' => $this->getPublicUrl($cleanPath),
            'etag'       => trim((string) ($result['ETag'] ?? ($head['etag'] ?? '')), '"'),
            'size_bytes' => (int) ($head['size_bytes'] ?? 0),
        ];
    }

    /**
     * Aborta um upload multipart em andamento no Cloudflare R2.
     */
    public function abortMultipartUpload(string $path, string $uploadId): bool
    {
        if (!$this->isConfigured()) {
            return false;
        }

        $cleanPath = ltrim($path, '/');
        try {
            $this->client->abortMultipartUpload([
                'Bucket'   => $this->bucket,
                'Key'      => $cleanPath,
                'UploadId' => $uploadId,
            ]);
            return true;
        } catch (\Throwable $e) {
            \Log::warning("R2StorageService: erro ao abortar multipart {$cleanPath} ({$uploadId}): " . $e->getMessage());
            return false;
        }
    }

    /**
     * Lista partes já enviadas para um upload multipart no Cloudflare R2.
     *
     * @return array<int, array{part_number: int, etag: string, size_bytes: int}>
     */
    public function listUploadedParts(string $path, string $uploadId): array
    {
        if (!$this->isConfigured()) {
            return [];
        }

        $cleanPath = ltrim($path, '/');
        $collected = [];
        $partMarker = 0;

        try {
            do {
                $params = [
                    'Bucket'   => $this->bucket,
                    'Key'      => $cleanPath,
                    'UploadId' => $uploadId,
                ];
                if ($partMarker > 0) {
                    $params['PartNumberMarker'] = $partMarker;
                }

                $response = $this->client->listParts($params);
                foreach ($response['Parts'] ?? [] as $part) {
                    $collected[] = [
                        'part_number' => (int) ($part['PartNumber'] ?? 0),
                        'etag'        => trim((string) ($part['ETag'] ?? ''), '"'),
                        'size_bytes'  => (int) ($part['Size'] ?? 0),
                    ];
                }

                $isTruncated = (bool) ($response['IsTruncated'] ?? false);
                $partMarker = (int) ($response['NextPartNumberMarker'] ?? 0);
            } while ($isTruncated && $partMarker > 0);
        } catch (\Throwable $e) {
            \Log::warning("R2StorageService: erro ao listar partes multipart {$cleanPath}: " . $e->getMessage());
        }

        return $collected;
    }

    /**
     * Consulta metadados (tamanho, tipo, etag) de um objeto no Cloudflare R2 via HEAD.
     *
     * @return array{size_bytes: int, content_type: string, etag: string}|null
     */
    public function headObject(string $pathOrUrl): ?array
    {
        if (!$this->isConfigured()) {
            return null;
        }

        $key = $this->extractObjectKey($pathOrUrl);
        if (empty($key)) {
            return null;
        }

        try {
            $res = $this->client->headObject([
                'Bucket' => $this->bucket,
                'Key'    => $key,
            ]);

            return [
                'size_bytes'   => (int) ($res['ContentLength'] ?? 0),
                'content_type' => (string) ($res['ContentType'] ?? ''),
                'etag'         => trim((string) ($res['ETag'] ?? ''), '"'),
            ];
        } catch (\Throwable $e) {
            \Log::debug("R2StorageService: headObject falhou para {$key}: " . $e->getMessage());
            return null;
        }
    }

    /**
     * Gera uma URL pré-assinada (Presigned URL) para o navegador fazer upload direto para o R2.
     *
     * @param string $path Caminho relativo no bucket (ex: "tenant-hair/videos/uuid.mp4")
     * @param string $mimeType Ex: "video/mp4"
     * @param int $expiresMinutes Tempo de expiração da assinatura em minutos
     * @return array ['upload_url' => string, 'public_url' => string, 'path' => string]
     */
    public function createPresignedUploadUrl(string $path, string $mimeType = 'video/mp4', int $expiresMinutes = 30): array
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $cmd = $this->client->getCommand('PutObject', [
            'Bucket' => $this->bucket,
            'Key' => $path,
            'ContentType' => $mimeType,
        ]);

        $request = $this->client->createPresignedRequest($cmd, "+{$expiresMinutes} minutes");
        $uploadUrl = (string) $request->getUri();

        $publicUrl = $this->getPublicUrl($path);

        return [
            'upload_url' => $uploadUrl,
            'public_url' => $publicUrl,
            'path' => $path,
            'expires_in_minutes' => $expiresMinutes,
        ];
    }

    /**
     * Retorna o cliente S3 configurado.
     */
    public function getClient(): ?S3Client
    {
        return $this->client;
    }

    /**
     * Retorna o bucket configurado.
     */
    public function getBucket(): string
    {
        return $this->bucket;
    }

    /**
     * Retorna a URL pública configurada.
     */
    public function getPublicUrlConfig(): string
    {
        return $this->publicUrl;
    }

    /**
     * Extrai a chave relativa do objeto (Key no bucket) a partir de uma URL completa ou caminho.
     * Suporta URLs de streaming, URLs S3 diretas ou caminhos parciais.
     */
    public function extractObjectKey(string $pathOrUrl): string
    {
        $decoded = urldecode(trim($pathOrUrl));
        if (str_contains($decoded, 'path=')) {
            $parts = parse_url($decoded);
            parse_str($parts['query'] ?? '', $query);
            if (!empty($query['path'])) {
                $decoded = $query['path'];
            }
        }
        if (str_contains($decoded, '://')) {
            $parsed = parse_url($decoded);
            $decoded = ltrim($parsed['path'] ?? '', '/');
        }
        $decoded = ltrim($decoded, '/');
        // Se começar com o nome do bucket no caminho, remove
        if (!empty($this->bucket) && str_starts_with($decoded, "{$this->bucket}/")) {
            $decoded = substr($decoded, strlen("{$this->bucket}/"));
        }
        return ltrim($decoded, '/');
    }

    /**
     * Gera uma URL pré-assinada (Presigned URL) para download/streaming direto do R2.
     * Usada para redirecionar o navegador quando o arquivo é grande demais para ser
     * proxyado pelo PHP (evita estouro de memória no Octane/RoadRunner).
     *
     * @param string $pathOrUrl Caminho relativo no bucket ou URL completa
     * @param int $expiresMinutes Tempo de expiração da assinatura em minutos
     * @param string|null $contentType Content-Type de resposta (ex: "video/mp4")
     */
    public function createPresignedDownloadUrl(string $pathOrUrl, int $expiresMinutes = 60, ?string $contentType = null): string
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $key = $this->extractObjectKey($pathOrUrl);
        if (empty($key)) {
            throw new \RuntimeException("Caminho do arquivo inválido para download.");
        }

        $params = [
            'Bucket' => $this->bucket,
            'Key' => $key,
        ];
        if ($contentType) {
            $params['ResponseContentType'] = $contentType;
        }

        $cmd = $this->client->getCommand('GetObject', $params);
        $request = $this->client->createPresignedRequest($cmd, "+{$expiresMinutes} minutes");

        return (string) $request->getUri();
    }

    /**
     * Retorna a URL de streaming/CDN do vídeo.
     * Se houver um domínio CDN público real configurado (ex: media.site.com ou pub-xxx.r2.dev), usa-o diretamente.
     * Se for o endpoint S3 (*.r2.cloudflarestorage.com) ou não houver domínio CDN, usa a rota de streaming da API
     * com suporte a HTTP 206 Partial Content (Range), permitindo que o navegador toque o vídeo imediatamente.
     */
    public function getPublicUrl(string $path): string
    {
        $cleanPath = ltrim($path, '/');
        if (!empty($this->publicUrl) && !str_contains($this->publicUrl, 'r2.cloudflarestorage.com')) {
            return rtrim($this->publicUrl, '/') . "/{$cleanPath}";
        }

        // Rota de streaming otimizada da API (em jobs/CLI, usa o domínio API do tenant atual em vez do APP_URL)
        $baseUrl = null;
        if (app()->runningInConsole() && function_exists('tenant') && tenant()) {
            try {
                $domains = tenant()->domains()->pluck('domain')->all();
                $apiDomain = collect($domains)->first(fn ($d) => str_starts_with($d, 'api-') || str_starts_with($d, 'api.'))
                    ?? ($domains[0] ?? null);
                if ($apiDomain) {
                    $baseUrl = 'https://' . ltrim($apiDomain, '/');
                }
            } catch (\Throwable) {
                // fallback para url()
            }
        }

        $streamUrl = $baseUrl
            ? "{$baseUrl}/api/v1/integrations/media/stream?path=" . urlencode($cleanPath)
            : url("/api/v1/integrations/media/stream?path=" . urlencode($cleanPath));

        // Garante https em produção: URLs http quebram o player (mixed content) nas páginas https
        // e podem ser geradas quando o request chega ao Octane sem o proto original (jobs, proxy, etc.)
        if (str_starts_with($streamUrl, 'http://')) {
            try {
                $parts = parse_url($streamUrl);
                $host = strtolower($parts['host'] ?? '');
                if ($host !== '' && !in_array($host, ['localhost', '127.0.0.1'], true)) {
                    $streamUrl = 'https://' . substr($streamUrl, strlen('http://'));
                }
            } catch (\Throwable) {
                // mantém a URL original em caso de falha no parse
            }
        }

        return $streamUrl;
    }

    /**
     * Faz upload direto de um arquivo local para o Cloudflare R2.
     *
     * @param string $localFilePath Caminho do arquivo no disco
     * @param string $remotePath Caminho de destino no bucket
     * @param string $contentType MIME type do arquivo
     */
    public function uploadFile(string $localFilePath, string $remotePath, string $contentType = 'video/mp4'): bool
    {
        if (!$this->isConfigured()) {
            throw new \RuntimeException("Cloudflare R2 não está configurado neste tenant.");
        }

        $key = $this->extractObjectKey($remotePath);

        $this->client->putObject([
            'Bucket' => $this->bucket,
            'Key' => $key,
            'SourceFile' => $localFilePath,
            'ContentType' => $contentType,
        ]);

        return true;
    }

    /**
     * Deleta um arquivo no Cloudflare R2.
     */
    public function deleteObject(string $pathOrUrl): bool
    {
        if (!$this->isConfigured()) {
            return false;
        }

        $key = $this->extractObjectKey($pathOrUrl);
        if (empty($key)) {
            return false;
        }

        try {
            $this->client->deleteObject([
                'Bucket' => $this->bucket,
                'Key' => $key,
            ]);
            return true;
        } catch (\Throwable $e) {
            \Log::error("R2StorageService: erro ao deletar {$key}: " . $e->getMessage());
            return false;
        }
    }

    /**
     * Verifica se um objeto existe no bucket do R2.
     */
    public function hasObject(string $pathOrUrl): bool
    {
        if (!$this->isConfigured()) {
            return false;
        }

        $key = $this->extractObjectKey($pathOrUrl);
        if (empty($key)) {
            return false;
        }

        try {
            return $this->client->doesObjectExist($this->bucket, $key);
        } catch (\Throwable $e) {
            return false;
        }
    }
}

