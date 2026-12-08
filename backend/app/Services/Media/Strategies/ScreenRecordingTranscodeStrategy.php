<?php

namespace App\Services\Media\Strategies;

use App\Services\Media\Strategies\Concerns\ExtractsHlsMetadata;
use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;

/**
 * Estratégia otimizada para gravações de tela/câmera do navegador (WebM/MP4 VFR longos).
 * Normaliza taxa de quadros para CFR, alinha keyframes aos cortes HLS e limita o teto em 720p
 * por padrão (parametrizável via options para futura expansão).
 */
class ScreenRecordingTranscodeStrategy implements TranscoderStrategyInterface
{
    use ExtractsHlsMetadata;

    public const DEFAULT_MAX_WIDTH = 1280;
    public const DEFAULT_MAX_HEIGHT = 720;
    public const DEFAULT_SEGMENT_TIME = 6;
    public const DEFAULT_FPS = 30;

    protected string $ffmpegBinary;

    public function __construct(?string $ffmpegBinary = null)
    {
        $this->ffmpegBinary = $ffmpegBinary ?: $this->resolveFfmpegPath();
    }

    public function getName(): string
    {
        return 'screen_recording_720p_hls';
    }

    public function transcode(string $inputFilePath, string $outputDir, array $options = []): TranscodeResult
    {
        if (!file_exists($inputFilePath)) {
            return TranscodeResult::failure("Arquivo de entrada não encontrado: {$inputFilePath}");
        }

        if (!is_dir($outputDir)) {
            mkdir($outputDir, 0775, true);
        }

        $maxWidth = max(320, (int) ($options['max_width'] ?? self::DEFAULT_MAX_WIDTH));
        $maxHeight = max(240, (int) ($options['max_height'] ?? self::DEFAULT_MAX_HEIGHT));
        $segmentTime = max(2, (int) ($options['segment_time'] ?? self::DEFAULT_SEGMENT_TIME));
        $fps = max(15, min(60, (int) ($options['fps'] ?? self::DEFAULT_FPS)));
        $gop = $fps * $segmentTime;

        $scaleFilter = $this->buildScaleFilter($inputFilePath, $maxWidth, $maxHeight);

        $playlistPath = rtrim($outputDir, '/') . '/master.m3u8';
        $segmentPattern = rtrim($outputDir, '/') . '/segment_%03d.ts';
        $thumbnailPath = rtrim($outputDir, '/') . '/thumbnail.jpg';

        Log::info("ScreenRecordingTranscodeStrategy: transcodificando com filtro [{$scaleFilter}], {$fps}fps, segment={$segmentTime}s.");

        $cmd = [
            $this->ffmpegBinary,
            '-y',
            '-i', $inputFilePath,
            '-map', '0:v:0',
            '-map', '0:a:0?',
            '-vf', $scaleFilter,
            '-c:v', 'libx264',
            '-preset', 'veryfast',
            '-crf', '23',
            '-pix_fmt', 'yuv420p',
            '-fps_mode', 'cfr',
            '-r', (string) $fps,
            '-g', (string) $gop,
            '-keyint_min', (string) $gop,
            '-sc_threshold', '0',
            '-max_muxing_queue_size', '2048',
            '-c:a', 'aac',
            '-b:a', '128k',
            '-ac', '2',
            '-ar', '48000',
            '-start_number', '0',
            '-hls_time', (string) $segmentTime,
            '-hls_list_size', '0',
            '-hls_playlist_type', 'vod',
            '-hls_segment_filename', $segmentPattern,
            $playlistPath,
        ];

        $process = new Process($cmd);
        $process->setTimeout(3600); // 60 minutos para suportar aulas longas
        $process->run();

        if (!$process->isSuccessful() || !file_exists($playlistPath)) {
            Log::error("ScreenRecordingTranscodeStrategy falhou: " . $process->getErrorOutput());
            return TranscodeResult::failure("Falha na transcodificação da gravação: " . $process->getErrorOutput());
        }

        $this->extractThumbnailResilient($inputFilePath, $thumbnailPath, $this->ffmpegBinary);
        $segments = glob(rtrim($outputDir, '/') . '/segment_*.ts') ?: [];
        $duration = $this->extractDurationWithFallback($inputFilePath, $playlistPath, $this->ffmpegBinary);

        return TranscodeResult::success(
            outputDir: $outputDir,
            masterPlaylist: $playlistPath,
            thumbnail: file_exists($thumbnailPath) ? $thumbnailPath : null,
            segmentFiles: $segments,
            durationSeconds: $duration
        );
    }

    /**
     * Resolve dimensões pares preservando proporção dentro da caixa máxima, com fallback dinâmico.
     */
    protected function buildScaleFilter(string $inputFilePath, int $maxWidth, int $maxHeight): string
    {
        [$w, $h] = $this->probeDimensions($inputFilePath);

        if ($w > 0 && $h > 0) {
            if ($w <= $maxWidth && $h <= $maxHeight) {
                $tw = max(2, $w - ($w % 2));
                $th = max(2, $h - ($h % 2));
                return "scale={$tw}:{$th}";
            }

            $scale = min($maxWidth / $w, $maxHeight / $h);
            $tw = max(2, ((int) round($w * $scale)) & ~1);
            $th = max(2, ((int) round($h * $scale)) & ~1);

            return "scale={$tw}:{$th}";
        }

        return "scale='min({$maxWidth},iw)':'min({$maxHeight},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2";
    }

    /**
     * @return array{0: int, 1: int}
     */
    protected function probeDimensions(string $inputFilePath): array
    {
        $ffprobe = $this->resolveFfprobeBinary($this->ffmpegBinary);
        if (!$ffprobe) {
            return [0, 0];
        }

        try {
            $proc = new Process([
                $ffprobe,
                '-v', 'error',
                '-select_streams', 'v:0',
                '-show_entries', 'stream=width,height',
                '-of', 'csv=p=0',
                $inputFilePath,
            ]);
            $proc->setTimeout(15);
            $proc->run();
            if ($proc->isSuccessful()) {
                $parts = explode(',', trim($proc->getOutput()));
                return [(int) ($parts[0] ?? 0), (int) ($parts[1] ?? 0)];
            }
        } catch (\Throwable) {}

        return [0, 0];
    }

    protected function resolveFfmpegPath(): string
    {
        $localBin = base_path('bin/ffmpeg');
        if (file_exists($localBin) && is_executable($localBin)) {
            return $localBin;
        }

        return env('FFMPEG_PATH', 'ffmpeg');
    }
}
