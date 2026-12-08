<?php

use App\Jobs\TranscodeVideoHlsJob;
use App\Models\MediaFile;
use App\Models\MediaRecordingSession;
use App\Services\Media\Recording\RecordingSessionService;
use App\Services\Media\Recording\Strategies\RecordingStorageStrategyInterface;
use Illuminate\Support\Facades\Bus;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

uses(Tests\TestCase::class);

class FakeMultipartStorageStrategy implements RecordingStorageStrategyInterface
{
    public array $abortedUploads = [];
    public array $completedCalls = [];
    public array $remoteParts = [];

    public function getName(): string
    {
        return 'r2';
    }

    public function isConfigured(): bool
    {
        return true;
    }

    public function getRecommendedPartSizeBytes(): int
    {
        return 8 * 1024 * 1024;
    }

    public function initiateMultipart(string $path, string $mimeType): array
    {
        return [
            'upload_id'  => 'fake-upload-id-123',
            'path'       => $path,
            'public_url' => "https://cdn.test/{$path}",
        ];
    }

    public function presignPart(string $path, string $uploadId, int $partNumber, int $expiresMinutes = 60): array
    {
        return [
            'part_number'        => $partNumber,
            'upload_url'         => "https://r2.test/{$path}?partNumber={$partNumber}&uploadId={$uploadId}",
            'expires_in_minutes' => $expiresMinutes,
        ];
    }

    public function completeMultipart(string $path, string $uploadId, array $parts): array
    {
        $this->completedCalls[] = compact('path', 'uploadId', 'parts');

        return [
            'path'       => $path,
            'public_url' => "https://cdn.test/{$path}",
            'etag'       => 'final-merged-etag',
            'size_bytes' => 12_500_000,
        ];
    }

    public function abortMultipart(string $path, string $uploadId): bool
    {
        $this->abortedUploads[] = compact('path', 'uploadId');
        return true;
    }

    public function listParts(string $path, string $uploadId): array
    {
        return $this->remoteParts;
    }
}

beforeEach(function () {
    if (!Schema::hasTable('media_files')) {
        (require database_path('migrations/tenant/2026_09_19_000001_create_media_files_table.php'))->up();
    }
    if (!Schema::hasTable('media_recording_sessions')) {
        (require database_path('migrations/tenant/2026_12_08_000001_create_media_recording_sessions_table.php'))->up();
    }

    DB::beginTransaction();
});

afterEach(function () {
    try {
        DB::rollBack();
    } catch (\Throwable) {}
});

test('RecordingSessionService gerencia ciclo completo com idempotência e enfileiramento HLS', function () {
    Bus::fake();

    $fakeStorage = new FakeMultipartStorageStrategy();
    $service = new RecordingSessionService($fakeStorage);

    $user = (object) [
        'id'    => 'user-uuid-1',
        'name'  => 'Prof. Teste',
        'email' => 'prof@escola.test',
    ];

    // 1. Contexto
    $ctx = $service->getContext($user);
    expect($ctx['r2_configured'])->toBeTrue();
    expect($ctx['limits']['part_size_bytes'])->toBe(8 * 1024 * 1024);
    expect($ctx['limits']['max_hls_height'])->toBe(720);

    // 2. Initiate
    $session = $service->initiate($user, [
        'title'     => 'Aula de Física 01',
        'mime_type' => 'video/webm',
        'mode'      => 'screen_camera',
        'source'    => 'web',
        'quality'   => '720p',
    ]);

    expect($session)->toBeInstanceOf(MediaRecordingSession::class);
    expect($session->status)->toBe('recording');
    expect($session->original_name)->toBe('Aula de Física 01.webm');
    expect($session->storage_path)->toEndWith('.webm');

    // 3. Presign parts
    $presigned = $service->presignParts($session, [2, 1, 2]);
    expect(count($presigned))->toBe(2);
    expect($presigned[0]['part_number'])->toBe(1);
    expect($presigned[1]['part_number'])->toBe(2);

    // 4. Ack part com deduplicação
    $service->ackPart($session, 1, '"etag-1-old"', 8_388_608, 45);
    $service->ackPart($session, 1, '"etag-1-new"', 8_388_608, 60);
    $updated = $service->ackPart($session, 2, 'etag-2', 4_111_392, 95);

    expect(count($updated->parts))->toBe(2);
    expect($updated->parts[0]['etag'])->toBe('etag-1-new');
    expect($updated->total_bytes)->toBe(8_388_608 + 4_111_392);
    expect($updated->duration_seconds)->toBe(95);

    // 5. Complete cria MediaFile, dispara TranscodeVideoHlsJob na fila videos
    $res1 = $service->complete($updated, ['duration_seconds' => 98]);
    expect($res1['already_completed'])->toBeFalse();
    expect($res1['media_file'])->toBeInstanceOf(MediaFile::class);
    expect($res1['media_file']->status)->toBe('processing');
    expect($res1['media_file']->duration_seconds)->toBe(98);
    expect($res1['media_file']->size_bytes)->toBe(12_500_000);
    expect($res1['session']->status)->toBe('completed');

    Bus::assertDispatched(TranscodeVideoHlsJob::class, function (TranscodeVideoHlsJob $job) use ($res1) {
        return $job->queue === 'videos'
            && $job->mediaFileId === $res1['media_file']->id
            && ($job->options['source'] ?? null) === 'screen_recorder';
    });

    // 6. Segunda chamada ao complete é idempotente (não cria novo MediaFile nem completa de novo)
    $res2 = $service->complete($res1['session']->fresh());
    expect($res2['already_completed'])->toBeTrue();
    expect($res2['media_file']->id)->toBe($res1['media_file']->id);
    expect(count($fakeStorage->completedCalls))->toBe(1);
});

test('RecordingSessionService rejeita complete sem partes e aborta corretamente', function () {
    $fakeStorage = new FakeMultipartStorageStrategy();
    $service = new RecordingSessionService($fakeStorage);

    $user = (object) ['id' => 'user-uuid-2', 'name' => 'Prof 2'];
    $session = $service->initiate($user, ['title' => 'Sem partes', 'mime_type' => 'video/mp4']);

    expect(fn () => $service->complete($session))
        ->toThrow(InvalidArgumentException::class);

    $aborted = $service->abort($session->fresh());
    expect($aborted)->toBeTrue();
    expect($session->fresh()->status)->toBe('aborted');
    expect(count($fakeStorage->abortedUploads))->toBe(1);
});
