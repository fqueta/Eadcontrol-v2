<?php

use App\Services\Media\Strategies\ScreenRecordingTranscodeStrategy;
use App\Services\Media\Strategies\TranscoderStrategyFactory;
use Illuminate\Support\Facades\File;
use Symfony\Component\Process\Process;

uses(Tests\TestCase::class);

test('ScreenRecordingTranscodeStrategy transcodifica webm 1440x900 para HLS 720p com dimensões pares e duração real', function () {
    $ffmpeg = base_path('bin/ffmpeg');
    $ffprobe = base_path('bin/ffprobe');

    if (!file_exists($ffmpeg) || !is_executable($ffmpeg)) {
        $this->markTestSkipped('Binário backend/bin/ffmpeg não disponível.');
    }

    $tmpDir = storage_path('app/temp/test_screen_rec_' . uniqid());
    $inputWebm = "{$tmpDir}/capture.webm";
    $outputHls = "{$tmpDir}/hls";
    mkdir($outputHls, 0775, true);

    try {
        // Gera um WebM sintético de 2s em 1440x900 (VP8 + Opus)
        $gen = new Process([
            $ffmpeg,
            '-y',
            '-f', 'lavfi', '-i', 'testsrc=duration=2:size=1440x900:rate=30',
            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2',
            '-c:v', 'libvpx',
            '-b:v', '500k',
            '-c:a', 'libopus',
            $inputWebm,
        ]);
        $gen->setTimeout(60);
        $gen->run();

        expect($gen->isSuccessful())->toBeTrue('Falha ao gerar webm sintético: ' . $gen->getErrorOutput());
        expect(file_exists($inputWebm))->toBeTrue();

        $selectedStrategy = TranscoderStrategyFactory::createForFile($inputWebm, ['source' => 'screen_recorder']);
        expect($selectedStrategy)->toBeInstanceOf(ScreenRecordingTranscodeStrategy::class);

        // Verifica cálculo exato da escala 1440x900 -> 1152x720 (pares dentro da caixa 1280x720)
        if (file_exists($ffprobe) && is_executable($ffprobe)) {
            $scaleMethod = new ReflectionMethod(ScreenRecordingTranscodeStrategy::class, 'buildScaleFilter');
            $scaleMethod->setAccessible(true);
            expect($scaleMethod->invoke($selectedStrategy, $inputWebm, 1280, 720))->toBe('scale=1152:720');
        }

        $result = $selectedStrategy->transcode($inputWebm, $outputHls, ['segment_time' => 2]);

        expect($result->success)->toBeTrue($result->error ?? 'Transcode falhou');
        expect(file_exists("{$outputHls}/master.m3u8"))->toBeTrue();
        $playlist = file_get_contents("{$outputHls}/master.m3u8");
        expect($playlist)->toContain('#EXTM3U')->toContain('#EXTINF:');

        expect(count($result->segmentFiles))->toBeGreaterThan(0);
        $firstSegmentHeader = file_get_contents($result->segmentFiles[0], false, null, 0, 4);
        expect(strlen($firstSegmentHeader))->toBe(4);
        expect(ord($firstSegmentHeader[0]))->toBe(0x47); // MPEG-TS sync byte

        expect($result->thumbnail)->not->toBeNull();
        expect(file_exists($result->thumbnail))->toBeTrue();
        $imgInfo = @getimagesize($result->thumbnail);
        expect($imgInfo)->toBeArray();
        expect($imgInfo[0])->toBeGreaterThan(0);

        expect($result->durationSeconds)->toBeGreaterThanOrEqual(2);
    } finally {
        if (is_dir($tmpDir)) {
            File::deleteDirectory($tmpDir);
        }
    }
});
