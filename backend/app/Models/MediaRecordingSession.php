<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class MediaRecordingSession extends Model
{
    use HasFactory;

    protected $table = 'media_recording_sessions';

    protected $fillable = [
        'uuid',
        'user_id',
        'upload_id',
        'storage_driver',
        'storage_path',
        'original_name',
        'mime_type',
        'mode',
        'source',
        'activity_id',
        'media_file_id',
        'status',
        'parts',
        'total_bytes',
        'duration_seconds',
        'metadata',
        'expires_at',
        'completed_at',
    ];

    protected $casts = [
        'parts'            => 'array',
        'metadata'         => 'array',
        'total_bytes'      => 'integer',
        'duration_seconds' => 'integer',
        'activity_id'      => 'integer',
        'media_file_id'    => 'integer',
        'expires_at'       => 'datetime',
        'completed_at'     => 'datetime',
    ];

    /**
     * Sessões ativas (ainda em gravação e dentro do prazo de expiração).
     */
    public function scopeActive($query)
    {
        return $query->where('status', 'recording')
            ->where(function ($q) {
                $q->whereNull('expires_at')
                  ->orWhere('expires_at', '>', now());
            });
    }

    /**
     * Filtra sessões pertencentes ao usuário informado.
     */
    public function scopeForUser($query, string $userId)
    {
        return $query->where('user_id', $userId);
    }

    /**
     * Arquivo de mídia gerado ao concluir esta sessão.
     */
    public function mediaFile(): BelongsTo
    {
        return $this->belongsTo(MediaFile::class, 'media_file_id');
    }
}
