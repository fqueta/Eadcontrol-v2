<?php

namespace App\Services\Integrations\Providers;

use App\Services\Integrations\IntegrationProviderInterface;
use Illuminate\Support\Facades\Process;

class YouTubeProvider implements IntegrationProviderInterface
{
    public function getSlug(): string
    {
        return 'youtube';
    }

    public function getName(): string
    {
        return 'YouTube (Sessão & Cookies para Migração)';
    }

    public function validateConfig(array $config): array
    {
        $errors = [];
        $cookies = trim($config['cookies'] ?? '');
        if (empty($cookies)) {
            $errors['cookies'] = 'O conteúdo do arquivo de cookies (formato Netscape) é obrigatório.';
        }
        return $errors;
    }

    public function testConnection(array $config): array
    {
        $cookies = trim($config['cookies'] ?? '');
        if (empty($cookies)) {
            return [
                'success' => false,
                'message' => 'Nenhum cookie fornecido para teste.',
            ];
        }

        // Caminho do executável yt-dlp
        $binPath = base_path('bin/yt-dlp');
        if (!file_exists($binPath) || !is_executable($binPath)) {
            $binPath = 'yt-dlp';
        }

        // Cria arquivo temporário de cookies para teste
        $tempCookieFile = tempnam(sys_get_temp_dir(), 'yt_test_cookie_');
        file_put_contents($tempCookieFile, $cookies);

        try {
            // Testa com um vídeo padrão público ou status de extração
            $testUrl = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
            $cmd = escapeshellcmd($binPath) . ' --cookies ' . escapeshellarg($tempCookieFile) . ' --dump-json --no-warnings --no-playlist ' . escapeshellarg($testUrl);

            $output = [];
            $exitCode = 0;
            exec($cmd . ' 2>&1', $output, $exitCode);
            $outputStr = implode("\n", $output);

            if ($exitCode === 0) {
                // Tenta decodificar o JSON retornado
                $json = json_decode($outputStr, true);
                $title = $json['title'] ?? 'Vídeo do YouTube';
                return [
                    'success' => true,
                    'message' => "Autenticação com o YouTube bem-sucedida! Sessão válida (Teste: {$title}).",
                    'details' => [
                        'title' => $title,
                        'uploader' => $json['uploader'] ?? null,
                    ],
                ];
            }

            // Verifica mensagem de erro
            if (str_contains($outputStr, 'Sign in to confirm')) {
                return [
                    'success' => false,
                    'message' => 'Cookies rejeitados pelo YouTube. A sessão pode ter expirado ou precisa ser exportada novamente.',
                    'raw' => $outputStr,
                ];
            }

            return [
                'success' => false,
                'message' => 'Falha ao validar cookies no YouTube: ' . (strlen($outputStr) > 200 ? substr($outputStr, 0, 200) . '...' : $outputStr),
                'raw' => $outputStr,
            ];
        } catch (\Throwable $e) {
            return [
                'success' => false,
                'message' => 'Erro ao testar cookies do YouTube: ' . $e->getMessage(),
            ];
        } finally {
            if (file_exists($tempCookieFile)) {
                @unlink($tempCookieFile);
            }
        }
    }
}
