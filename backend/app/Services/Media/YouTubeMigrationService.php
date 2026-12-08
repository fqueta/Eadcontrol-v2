<?php

namespace App\Services\Media;

use App\Http\Controllers\api\ApiCredentialController;
use App\Models\Curso;
use App\Services\Media\R2StorageService;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;

class YouTubeMigrationService
{
    protected ?R2StorageService $r2Service = null;

    public function __construct()
    {
        $this->r2Service = new R2StorageService();
    }

    /**
     * Retorna o caminho para o arquivo de cookies do YouTube deste tenant.
     * Se os cookies estiverem configurados na ApiCredential, grava no storage local do tenant.
     */
    public function getCookiesFilePath(): ?string
    {
        $cred = ApiCredentialController::get('youtube');
        if (!$cred || empty($cred->config['cookies'])) {
            return null;
        }

        $tenantId = tenancy()->tenant ? tenancy()->tenant->id : 'default';
        $dir = storage_path("app/tenants/{$tenantId}");
        if (!is_dir($dir)) {
            @mkdir($dir, 0755, true);
        }

        $filePath = "{$dir}/youtube_cookies.txt";
        file_put_contents($filePath, $cred->config['cookies']);
        chmod($filePath, 0600);

        return $filePath;
    }

    /**
     * Verifica se o ambiente está pronto para migração (R2 e Cookies).
     */
    public function getMigrationReadiness(): array
    {
        $hasR2 = $this->r2Service->isConfigured();
        $cred = ApiCredentialController::get('youtube');
        $hasCookies = !empty($cred?->config['cookies']);

        return [
            'ready' => $hasR2 && $hasCookies,
            'has_r2' => $hasR2,
            'has_cookies' => $hasCookies,
            'cookie_updated_at' => $cred?->updated_at?->toIso8601String(),
        ];
    }

    /**
     * Baixa um vídeo do YouTube e faz upload diretamente para o R2.
     * Retorna a URL pública ou caminho no R2.
     */
    public function downloadAndUploadToR2(string $youtubeUrl, ?string $customFileName = null, ?callable $onProgress = null): array
    {
        if (!$this->r2Service->isConfigured()) {
            throw new \RuntimeException('O Cloudflare R2 não está configurado para este tenant.');
        }

        $cookieFile = $this->getCookiesFilePath();
        if (!$cookieFile) {
            throw new \RuntimeException('Os cookies do YouTube não foram configurados nas Integrações do Grupo 1.');
        }

        $binPath = base_path('bin/yt-dlp');
        if (!file_exists($binPath) || !is_executable($binPath)) {
            $binPath = 'yt-dlp';
        }

        $ffmpegPath = base_path('bin/ffmpeg');
        $hasCustomFfmpeg = file_exists($ffmpegPath) && is_executable($ffmpegPath);

        $tempDir = storage_path('app/temp/yt_downloads');
        if (!is_dir($tempDir)) {
            @mkdir($tempDir, 0755, true);
        }

        $uniqueId = Str::uuid()->toString();
        $targetTemplate = "{$tempDir}/{$uniqueId}.%(ext)s";

        // Monta comando yt-dlp para melhor formato mp4 consolidado
        $cmdArgs = [
            escapeshellcmd($binPath),
            '--cookies', escapeshellarg($cookieFile),
            '--format', escapeshellarg('bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best'),
            '--merge-output-format', 'mp4',
            '--no-playlist',
            '--no-warnings',
            '-o', escapeshellarg($targetTemplate),
        ];

        if ($hasCustomFfmpeg) {
            $cmdArgs[] = '--ffmpeg-location';
            $cmdArgs[] = escapeshellarg($ffmpegPath);
        }

        $cmdArgs[] = escapeshellarg($youtubeUrl);
        $fullCmd = implode(' ', $cmdArgs);

        Log::info("[YouTubeMigration] Iniciando download: {$youtubeUrl}");

        $output = [];
        $exitCode = 0;
        exec($fullCmd . ' 2>&1', $output, $exitCode);
        $outputStr = implode("\n", $output);

        if ($exitCode !== 0) {
            Log::error("[YouTubeMigration] Erro no download do YouTube: {$outputStr}");
            throw new \RuntimeException('Falha no download do vídeo do YouTube: ' . (strlen($outputStr) > 250 ? substr($outputStr, 0, 250) . '...' : $outputStr));
        }

        // Localiza o arquivo baixado
        $expectedMp4 = "{$tempDir}/{$uniqueId}.mp4";
        if (!file_exists($expectedMp4)) {
            // Tenta procurar arquivos que comecem com $uniqueId
            $files = glob("{$tempDir}/{$uniqueId}.*");
            if (empty($files)) {
                throw new \RuntimeException('Arquivo final baixado não foi encontrado no disco.');
            }
            $expectedMp4 = $files[0];
        }

        $fileSize = filesize($expectedMp4);
        Log::info("[YouTubeMigration] Download concluído ({$fileSize} bytes). Fazendo upload para o R2...");

        try {
            $tenantId = tenancy()->tenant ? tenancy()->tenant->id : 'default';
            $ext = pathinfo($expectedMp4, PATHINFO_EXTENSION) ?: 'mp4';
            $fileName = $customFileName ?: (Str::uuid()->toString() . '.' . $ext);
            $r2Key = "tenants/{$tenantId}/videos/{$fileName}";

            $uploadResult = $this->r2Service->uploadFile($expectedMp4, $r2Key, 'video/mp4');
            $publicUrl = $this->r2Service->getPublicUrl($r2Key);

            Log::info("[YouTubeMigration] Upload R2 concluído com sucesso: {$publicUrl}");

            return [
                'success' => true,
                'r2_key' => $r2Key,
                'public_url' => $publicUrl,
                'size' => $fileSize,
            ];
        } finally {
            if (file_exists($expectedMp4)) {
                @unlink($expectedMp4);
            }
        }
    }

    /**
     * Migra uma atividade específica de um curso do YouTube para o R2.
     */
    public function migrateCourseActivity(Curso $curso, int $moduleIndex, int $activityIndex): array
    {
        $modulos = $curso->modulos;
        if (!is_array($modulos) || !isset($modulos[$moduleIndex])) {
            throw new \InvalidArgumentException('Módulo não encontrado no curso.');
        }

        $module = $modulos[$moduleIndex];
        $atividades = $module['atividades'] ?? [];
        if (!isset($atividades[$activityIndex])) {
            throw new \InvalidArgumentException('Atividade não encontrada no módulo.');
        }

        $activity = $atividades[$activityIndex];
        $content = $activity['content'] ?? $activity['video_url'] ?? '';

        if (!str_contains($content, 'youtube.com') && !str_contains($content, 'youtu.be')) {
            throw new \InvalidArgumentException('Esta atividade não possui um vídeo do YouTube.');
        }

        $actId = $activity['id'] ?? $activity['activity_id'] ?? Str::uuid()->toString();
        $customName = "act_{$actId}_" . time() . ".mp4";

        $res = $this->downloadAndUploadToR2($content, $customName);
        $newUrl = $res['public_url'];

        // Atualiza a atividade no array
        $atividades[$activityIndex]['content'] = $newUrl;
        $atividades[$activityIndex]['video_url'] = $newUrl;
        $atividades[$activityIndex]['video_source'] = 'eadcontrol';
        $atividades[$activityIndex]['provider'] = 'r2';
        $atividades[$activityIndex]['config']['origem_youtube'] = [
            'url_original' => $content,
            'migrado_em' => now()->toIso8601String(),
        ];
        $atividades[$activityIndex]['config']['url'] = $newUrl;

        $modulos[$moduleIndex]['atividades'] = $atividades;
        $curso->modulos = $modulos;
        $curso->save();

        return [
            'success' => true,
            'new_url' => $newUrl,
            'activity_id' => $actId,
            'title' => $activity['title'] ?? $activity['name'] ?? '',
        ];
    }
}
