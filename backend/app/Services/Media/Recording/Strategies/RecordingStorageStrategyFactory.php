<?php

namespace App\Services\Media\Recording\Strategies;

use InvalidArgumentException;

/**
 * Resolve a estratégia de armazenamento multipart conforme o driver configurado.
 */
class RecordingStorageStrategyFactory
{
    public static function make(?string $driver = null): RecordingStorageStrategyInterface
    {
        $resolved = strtolower(trim($driver ?: 'r2'));

        return match ($resolved) {
            'r2', 'cloudflare-r2' => new R2MultipartStorageStrategy(),
            default => throw new InvalidArgumentException("Driver de armazenamento multipart não suportado: {$resolved}"),
        };
    }
}
