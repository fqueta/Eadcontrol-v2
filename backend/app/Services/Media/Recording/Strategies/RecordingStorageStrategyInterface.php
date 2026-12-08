<?php

namespace App\Services\Media\Recording\Strategies;

/**
 * Contrato de estratégia de armazenamento multipart para gravações de mídia longas.
 */
interface RecordingStorageStrategyInterface
{
    /**
     * Identificador amigável do driver de armazenamento (ex: 'r2').
     */
    public function getName(): string;

    /**
     * Indica se o driver está devidamente configurado para o tenant atual.
     */
    public function isConfigured(): bool;

    /**
     * Tamanho recomendado em bytes por parte intermediária no upload multipart.
     */
    public function getRecommendedPartSizeBytes(): int;

    /**
     * Inicia uma sessão de upload multipart no armazenamento remoto.
     *
     * @return array{upload_id: string, path: string, public_url: string}
     */
    public function initiateMultipart(string $path, string $mimeType): array;

    /**
     * Gera URL pré-assinada para envio de uma parte específica.
     *
     * @return array{part_number: int, upload_url: string, expires_in_minutes: int}
     */
    public function presignPart(string $path, string $uploadId, int $partNumber, int $expiresMinutes = 60): array;

    /**
     * Finaliza o upload multipart unindo todas as partes confirmadas.
     *
     * @param array<int, array{part_number?: int, PartNumber?: int, etag?: string, ETag?: string}> $parts
     * @return array{path: string, public_url: string, etag: string, size_bytes: int}
     */
    public function completeMultipart(string $path, string $uploadId, array $parts): array;

    /**
     * Aborta e remove partes órfãs de um upload multipart no armazenamento.
     */
    public function abortMultipart(string $path, string $uploadId): bool;

    /**
     * Lista as partes já confirmadas diretamente no armazenamento remoto.
     *
     * @return array<int, array{part_number: int, etag: string, size_bytes: int}>
     */
    public function listParts(string $path, string $uploadId): array;
}
