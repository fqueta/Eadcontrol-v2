<?php

namespace App\Services\Media\Strategies\Concerns;

use Illuminate\Support\Facades\Log;
use Symfony\Component\Process\Process;

/**
 * Utilitários compartilhados para extração resiliente de duração e thumbnail em streams HLS.
 */
trait ExtractsHlsMetadata
{
    /**
     * Soma as durações de cada segmento (#EXTINF) diretamente da playlist HLS gerada.
     * Resolve o caso de arquivos .webm do MediaRecorder que não gravam Duration no header EBML.
     */
    protected function extractDurationFromPlaylist(string $playlistPath): int
    {
        if (!file_exists($playlistPath)) {
            return 0;
        }

        $content = @file_get_contents($playlistPath);
        if (!is_string($content) || $content === '') {
            return 0;
        }

        if (preg_match_all('/#EXTINF:([0-9]+(?:\.[0-9]+)?)/', $content, $matches)) {
            $total = 0.0;
            foreach ($matches[1] as $seconds) {
                $total += (float) $seconds;
            }
            return (int) round($total);
        }

        return 0;
    }

    /**
     * Obtém a duração preferindo a playlist HLS gerada, com fallback para ffprobe.
     */
    protected function extractDurationWithFallback(string $inputFilePath, string $playlistPath, string $ffmpegBinary): int
    {
        $playlistDuration = $this->extractDurationFromPlaylist($playlistPath);
        if ($playlistDuration > 0) {
            return $playlistDuration;
        }

        $ffprobe = $this->resolveFfprobeBinary($ffmpegBinary);
        if (!$ffprobe) {
            return 0;
        }

        try {
            $proc = new Process([
                $ffprobe,
                '-v', 'error',
                '-show_entries', 'format=duration',
                '-of', 'default=noprint_wrappers=1:nokey=1',
                $inputFilePath,
            ]);
            $proc->setTimeout(15);
            $proc->run();

            if ($proc->isSuccessful()) {
                $val = (float) trim($proc->getOutput());
                if ($val > 0) {
                    return (int) round($val);
                }
            }
        } catch (\Throwable) {}

        return 0;
    }

    /**
     * Extrai thumbnail tentando 00:00:02 e caindo para 00:00:00 em vídeos muito curtos.
     */
    protected function extractThumbnailResilient(string $inputFilePath, string $thumbnailPath, string $ffmpegBinary): void
    {
        foreach (['00:00:02', '00:00:00'] as $seek) {
            try {
                $proc = new Process([
                    $ffmpegBinary,
                    '-y',
                    '-ss', $seek,
                    '-i', $inputFilePath,
                    '-vframes', '1',
                    '-q:v', '2',
                    $thumbnailPath,
                ]);
                $proc->setTimeout(30);
                $proc->run();

                if ($proc->isSuccessful() && file_exists($thumbnailPath) && filesize($thumbnailPath) > 0) {
                    return;
                }
            } catch (\Throwable $e) {
                Log::warning("Falha ao extrair thumbnail em {$seek}: " . $e->getMessage());
            }
        }
    }

    protected function resolveFfprobeBinary(string $ffmpegBinary): ?string
    {
        $candidate = preg_replace('/ffmpeg(\.exe)?$/i', 'ffprobe$1', $ffmpegBinary);
        if ($candidate && $candidate !== $ffmpegBinary && file_exists($candidate)) {
            return $candidate;
        }

        $localBin = function_exists('base_path') ? base_path('bin/ffprobe') : null;
        if ($localBin && file_exists($localBin) && is_executable($localBin)) {
            return $localBin;
        }

        return 'ffprobe';
    }
}
