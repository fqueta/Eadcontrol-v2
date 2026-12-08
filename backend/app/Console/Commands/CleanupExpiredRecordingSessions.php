<?php

namespace App\Console\Commands;

use App\Models\MediaRecordingSession;
use App\Models\Tenant;
use App\Services\Media\Recording\Strategies\RecordingStorageStrategyFactory;
use Illuminate\Console\Command;

class CleanupExpiredRecordingSessions extends Command
{
    protected $signature = 'recordings:cleanup-expired {--hours=24 : Idade máxima em horas quando expires_at estiver nulo} {--dry-run : Apenas lista as sessões que seriam expiradas}';

    protected $description = 'Aborta uploads multipart expirados no R2 e marca as sessões de gravação correspondentes como expired.';

    public function handle(): int
    {
        $hours = max(1, (int) $this->option('hours'));
        $dryRun = (bool) $this->option('dry-run');
        $cutoff = now()->subHours($hours);

        $totalCleaned = 0;

        foreach (Tenant::all() as $tenant) {
            tenancy()->initialize($tenant);

            try {
                $expiredSessions = MediaRecordingSession::where('status', 'recording')
                    ->where(function ($q) use ($cutoff) {
                        $q->where('expires_at', '<', now())
                          ->orWhere(function ($q2) use ($cutoff) {
                              $q2->whereNull('expires_at')
                                 ->where('updated_at', '<', $cutoff);
                          });
                    })
                    ->get();

                if ($expiredSessions->isEmpty()) {
                    continue;
                }

                $this->info("[{$tenant->id}] Encontradas {$expiredSessions->count()} sessão(ões) expirada(s).");

                foreach ($expiredSessions as $session) {
                    if ($dryRun) {
                        $this->line("  [DRY] {$session->uuid} ({$session->storage_path})");
                        $totalCleaned++;
                        continue;
                    }

                    try {
                        $strategy = RecordingStorageStrategyFactory::make($session->storage_driver);
                        $strategy->abortMultipart($session->storage_path, $session->upload_id);
                    } catch (\Throwable $e) {
                        $this->warn("  Falha ao abortar no storage para {$session->uuid}: " . $e->getMessage());
                    }

                    $session->status = 'expired';
                    $session->save();
                    $totalCleaned++;
                }
            } finally {
                tenancy()->end();
            }
        }

        $this->info("Concluído. Total processado: {$totalCleaned}.");

        return self::SUCCESS;
    }
}
