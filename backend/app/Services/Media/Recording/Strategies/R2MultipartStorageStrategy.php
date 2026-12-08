<?php

namespace App\Services\Media\Recording\Strategies;

use App\Services\Media\R2StorageService;

/**
 * Estratégia de armazenamento multipart utilizando Cloudflare R2 (API compatível com S3).
 */
class R2MultipartStorageStrategy implements RecordingStorageStrategyInterface
{
    public const RECOMMENDED_PART_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB (acima do mínimo S3 de 5 MB)

    protected ?R2StorageService $r2 = null;

    public function __construct(?R2StorageService $r2 = null)
    {
        $this->r2 = $r2;
    }

    protected function r2(): R2StorageService
    {
        return $this->r2 ?? new R2StorageService();
    }

    public function getName(): string
    {
        return 'r2';
    }

    public function isConfigured(): bool
    {
        return $this->r2()->isConfigured();
    }

    public function getRecommendedPartSizeBytes(): int
    {
        return self::RECOMMENDED_PART_SIZE_BYTES;
    }

    public function initiateMultipart(string $path, string $mimeType): array
    {
        $r2 = $this->r2();
        $r2->ensureCorsCached();

        return $r2->createMultipartUpload($path, $mimeType);
    }

    public function presignPart(string $path, string $uploadId, int $partNumber, int $expiresMinutes = 60): array
    {
        return $this->r2()->createPresignedPartUrl($path, $uploadId, $partNumber, $expiresMinutes);
    }

    public function completeMultipart(string $path, string $uploadId, array $parts): array
    {
        return $this->r2()->completeMultipartUpload($path, $uploadId, $parts);
    }

    public function abortMultipart(string $path, string $uploadId): bool
    {
        return $this->r2()->abortMultipartUpload($path, $uploadId);
    }

    public function listParts(string $path, string $uploadId): array
    {
        return $this->r2()->listUploadedParts($path, $uploadId);
    }
}
