<?php

namespace App\Services\Media\Recording;

use App\Jobs\TranscodeVideoHlsJob;
use App\Models\MediaFile;
use App\Models\MediaRecordingSession;
use App\Services\Media\Recording\Strategies\RecordingStorageStrategyFactory;
use App\Services\Media\Recording\Strategies\RecordingStorageStrategyInterface;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class RecordingSessionService
{
    public const MAX_PARTS = 10000;
    public const MAX_DURATION_SECONDS = 10800; // 3 horas por aula
    public const MAX_HLS_HEIGHT = 720;

    protected ?RecordingStorageStrategyInterface $storage = null;

    public function __construct(?RecordingStorageStrategyInterface $storage = null)
    {
        $this->storage = $storage;
    }

    protected function storage(): RecordingStorageStrategyInterface
    {
        return $this->storage ?? RecordingStorageStrategyFactory::make();
    }

    /**
     * Retorna contexto e limites do gravador para o usuário e tenant atual.
     */
    public function getContext($user): array
    {
        $storage = $this->storage();

        return [
            'r2_configured'  => $storage->isConfigured(),
            'storage_driver' => $storage->getName(),
            'tenant_id'      => tenancy()->tenant?->id ?? 'default',
            'user'           => [
                'id'    => (string) ($user->id ?? ''),
                'name'  => (string) ($user->name ?? ''),
                'email' => (string) ($user->email ?? ''),
            ],
            'limits' => [
                'part_size_bytes'      => $storage->getRecommendedPartSizeBytes(),
                'max_parts'            => self::MAX_PARTS,
                'max_duration_seconds' => self::MAX_DURATION_SECONDS,
                'max_hls_height'       => self::MAX_HLS_HEIGHT,
            ],
        ];
    }

    /**
     * Inicia uma sessão de gravação e o respectivo Multipart Upload no armazenamento.
     */
    public function initiate($user, array $payload): MediaRecordingSession
    {
        $storage = $this->storage();
        if (!$storage->isConfigured()) {
            throw new \RuntimeException('O armazenamento Cloudflare R2 não está configurado neste tenant.');
        }

        $mimeType = trim((string) ($payload['mime_type'] ?? 'video/webm')) ?: 'video/webm';
        $ext = $this->resolveExtension($mimeType, (string) ($payload['filename'] ?? ''));

        $rawName = trim((string) ($payload['filename'] ?? $payload['title'] ?? ''));
        $originalName = $this->sanitizeFilename($rawName, $ext);

        $tenantId = tenancy()->tenant?->id ?? 'default';
        $uuid = Str::uuid()->toString();
        $path = "{$tenantId}/videos/{$uuid}.{$ext}";

        $initiated = $storage->initiateMultipart($path, $mimeType);

        return MediaRecordingSession::create([
            'uuid'             => $uuid,
            'user_id'          => (string) ($user->id ?? ''),
            'upload_id'        => $initiated['upload_id'],
            'storage_driver'   => $storage->getName(),
            'storage_path'     => $initiated['path'],
            'original_name'    => $originalName,
            'mime_type'        => $mimeType,
            'mode'             => (string) ($payload['mode'] ?? 'screen_camera'),
            'source'           => (string) ($payload['source'] ?? 'web'),
            'activity_id'      => !empty($payload['activity_id']) ? (int) $payload['activity_id'] : null,
            'status'           => 'recording',
            'parts'            => [],
            'total_bytes'      => 0,
            'duration_seconds' => 0,
            'metadata'         => array_filter([
                'title'      => $payload['title'] ?? null,
                'quality'    => $payload['quality'] ?? '720p',
                'public_url' => $initiated['public_url'] ?? null,
                'user_name'  => $user->name ?? null,
            ], fn ($v) => $v !== null && $v !== ''),
            'expires_at'       => now()->addHours(24),
        ]);
    }

    /**
     * Gera URLs pré-assinadas para uma ou várias partes da gravação.
     *
     * @param array<int, int> $partNumbers
     * @return array<int, array{part_number: int, upload_url: string, expires_in_minutes: int}>
     */
    public function presignParts(MediaRecordingSession $session, array $partNumbers): array
    {
        if ($session->status !== 'recording') {
            throw new \InvalidArgumentException('Esta sessão de gravação não está mais ativa para envio de partes.');
        }

        $uniqueParts = array_values(array_unique(array_map('intval', $partNumbers)));
        sort($uniqueParts);

        $storage = $this->storage();
        $urls = [];
        foreach ($uniqueParts as $partNumber) {
            if ($partNumber < 1 || $partNumber > self::MAX_PARTS) {
                throw new \InvalidArgumentException("Número de parte inválido: {$partNumber}.");
            }
            $urls[] = $storage->presignPart($session->storage_path, $session->upload_id, $partNumber, 60);
        }

        return $urls;
    }

    /**
     * Confirma o recebimento de uma parte enviada diretamente ao storage.
     */
    public function ackPart(
        MediaRecordingSession $session,
        int $partNumber,
        string $etag,
        int $sizeBytes,
        ?int $durationSeconds = null
    ): MediaRecordingSession {
        if ($session->status !== 'recording') {
            throw new \InvalidArgumentException('Sessão de gravação não está ativa.');
        }

        if ($partNumber < 1 || $partNumber > self::MAX_PARTS) {
            throw new \InvalidArgumentException("Número de parte inválido: {$partNumber}.");
        }

        return DB::transaction(function () use ($session, $partNumber, $etag, $sizeBytes, $durationSeconds) {
            $locked = MediaRecordingSession::where('id', $session->id)->lockForUpdate()->first() ?? $session;

            $partsMap = [];
            foreach ($locked->parts ?? [] as $existing) {
                $pn = (int) ($existing['part_number'] ?? 0);
                if ($pn > 0) {
                    $partsMap[$pn] = $existing;
                }
            }

            $partsMap[$partNumber] = [
                'part_number' => $partNumber,
                'etag'        => trim($etag, '"'),
                'size_bytes'  => max(0, $sizeBytes),
            ];
            ksort($partsMap);

            $totalBytes = array_sum(array_map(fn ($p) => (int) ($p['size_bytes'] ?? 0), $partsMap));

            $locked->parts = array_values($partsMap);
            $locked->total_bytes = $totalBytes;
            if ($durationSeconds !== null && $durationSeconds > $locked->duration_seconds) {
                $locked->duration_seconds = $durationSeconds;
            }
            $locked->expires_at = now()->addHours(12);
            $locked->save();

            return $locked;
        });
    }

    /**
     * Finaliza o Multipart Upload, cria o registro na Mediateca e dispara transcodificação HLS.
     *
     * @return array{session: MediaRecordingSession, media_file: MediaFile, already_completed: bool}
     */
    public function complete(MediaRecordingSession $session, array $payload = []): array
    {
        if ($session->status === 'completed' && $session->mediaFile) {
            return [
                'session'           => $session,
                'media_file'        => $session->mediaFile,
                'already_completed' => true,
            ];
        }

        if (!in_array($session->status, ['recording', 'completing'], true)) {
            throw new \InvalidArgumentException("Sessão não pode ser finalizada no status '{$session->status}'.");
        }

        $storage = $this->storage();
        $mergedParts = $this->mergeParts($session->parts ?? [], $payload['parts'] ?? []);

        if (empty($mergedParts)) {
            $remoteParts = $storage->listParts($session->storage_path, $session->upload_id);
            $mergedParts = $this->mergeParts([], $remoteParts);
        }

        if (empty($mergedParts)) {
            throw new \InvalidArgumentException('Nenhuma parte enviada foi confirmada para finalizar a gravação.');
        }

        $session->status = 'completing';
        $session->save();

        try {
            $completed = $storage->completeMultipart(
                $session->storage_path,
                $session->upload_id,
                array_values($mergedParts)
            );
        } catch (\Throwable $e) {
            $session->status = 'recording';
            $session->save();
            throw $e;
        }

        $computedBytes = array_sum(array_map(fn ($p) => (int) ($p['size_bytes'] ?? 0), $mergedParts));
        $finalBytes = (int) (($completed['size_bytes'] ?? 0) > 0 ? $completed['size_bytes'] : ($computedBytes ?: $session->total_bytes));
        $durationSeconds = max(
            (int) ($payload['duration_seconds'] ?? 0),
            (int) $session->duration_seconds
        );
        $activityId = isset($payload['activity_id']) && $payload['activity_id'] !== null
            ? (int) $payload['activity_id']
            : $session->activity_id;

        $ext = $this->resolveExtension($session->mime_type, $session->storage_path);
        $rawTitle = trim((string) ($payload['title'] ?? ''));
        $finalName = $rawTitle !== '' ? $this->sanitizeFilename($rawTitle, $ext) : $session->original_name;

        $mediaFile = MediaFile::create([
            'user_id'            => $session->user_id,
            'original_name'      => $finalName,
            'storage_path'       => $completed['path'],
            'public_url'         => $completed['public_url'],
            'mime_type'          => $session->mime_type,
            'size_bytes'         => $finalBytes,
            'duration_seconds'   => $durationSeconds > 0 ? $durationSeconds : null,
            'status'             => 'processing',
            'linked_activity_id' => $activityId,
            'config'             => [
                'source'                 => 'screen_recorder',
                'recording_mode'         => $session->mode,
                'recording_source'       => $session->source,
                'recording_session_uuid' => $session->uuid,
                'uploaded_by'            => $session->metadata['user_name'] ?? null,
            ],
        ]);

        $session->status = 'completed';
        $session->media_file_id = $mediaFile->id;
        $session->activity_id = $activityId;
        $session->original_name = $finalName;
        $session->parts = array_values($mergedParts);
        $session->total_bytes = $finalBytes;
        $session->duration_seconds = $durationSeconds;
        $session->completed_at = now();
        $session->save();

        try {
            $tenantId = tenancy()->tenant?->id;
            TranscodeVideoHlsJob::dispatch(
                $completed['path'],
                $tenantId,
                $activityId,
                [
                    'source'        => 'screen_recorder',
                    'duration_hint' => $durationSeconds,
                    'segment_time'  => 6,
                ],
                $mediaFile->id
            );
        } catch (\Throwable $e) {
            Log::error("RecordingSessionService: falha ao enfileirar TranscodeVideoHlsJob para MediaFile #{$mediaFile->id}: " . $e->getMessage());
        }

        return [
            'session'           => $session,
            'media_file'        => $mediaFile,
            'already_completed' => false,
        ];
    }

    /**
     * Aborta uma sessão em andamento e limpa partes pendentes no storage.
     */
    public function abort(MediaRecordingSession $session): bool
    {
        if ($session->status === 'completed') {
            return false;
        }

        $this->storage()->abortMultipart($session->storage_path, $session->upload_id);

        $session->status = 'aborted';
        $session->save();

        return true;
    }

    /**
     * Lista sessões pendentes ativas do usuário para recuperação pós-queda.
     */
    public function listPending($user): Collection
    {
        return MediaRecordingSession::forUser((string) ($user->id ?? ''))
            ->active()
            ->orderByDesc('updated_at')
            ->get();
    }

    /**
     * Mescla listas de partes preservando unicidade e ordenação por part_number.
     *
     * @return array<int, array{part_number: int, etag: string, size_bytes: int}>
     */
    protected function mergeParts(array $existing, array $incoming): array
    {
        $map = [];
        foreach (array_merge($existing, $incoming) as $part) {
            $pn = (int) ($part['part_number'] ?? $part['PartNumber'] ?? 0);
            $etag = trim((string) ($part['etag'] ?? $part['ETag'] ?? ''), '"');
            if ($pn <= 0 || $etag === '') {
                continue;
            }
            $prevSize = (int) ($map[$pn]['size_bytes'] ?? 0);
            $size = (int) ($part['size_bytes'] ?? $prevSize);
            $map[$pn] = [
                'part_number' => $pn,
                'etag'        => $etag,
                'size_bytes'  => max(0, $size),
            ];
        }

        ksort($map);
        return $map;
    }

    protected function resolveExtension(string $mimeType, string $filenameOrPath = ''): string
    {
        $lowerMime = strtolower($mimeType);
        if (str_contains($lowerMime, 'mp4')) {
            return 'mp4';
        }
        if (str_contains($lowerMime, 'quicktime')) {
            return 'mov';
        }
        if (str_contains($lowerMime, 'webm')) {
            return 'webm';
        }

        $ext = strtolower(pathinfo($filenameOrPath, PATHINFO_EXTENSION));
        return in_array($ext, ['mp4', 'webm', 'mov'], true) ? $ext : 'webm';
    }

    protected function sanitizeFilename(string $rawName, string $ext): string
    {
        $clean = trim(str_replace(["\0", '/', '\\'], '-', $rawName));
        if ($clean === '') {
            $clean = 'Gravacao-' . now()->format('Y-m-d-His');
        }

        if (!preg_match('/\.(mp4|webm|mov)$/i', $clean)) {
            $clean .= ".{$ext}";
        }

        return Str::limit($clean, 240, '');
    }
}
