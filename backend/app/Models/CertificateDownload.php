<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class CertificateDownload extends Model
{
    use HasFactory;

    protected $table = 'certificate_downloads';

    protected $fillable = [
        'matricula_id',
        'student_id',
        'course_id',
        'turma_id',
        'certificate_model_id',
        'downloaded_by_user_id',
        'actor_role',
        'source',
        'ip_address',
        'user_agent',
        'device_type',
        'metadata',
        'downloaded_at',
    ];

    protected $casts = [
        'metadata' => 'array',
        'downloaded_at' => 'datetime',
    ];

    public function matricula()
    {
        return $this->belongsTo(Matricula::class, 'matricula_id');
    }

    public function student()
    {
        return $this->belongsTo(User::class, 'student_id', 'id');
    }

    public function downloadedBy()
    {
        return $this->belongsTo(User::class, 'downloaded_by_user_id', 'id');
    }

    public function course()
    {
        return $this->belongsTo(Curso::class, 'course_id');
    }

    public function turma()
    {
        return $this->belongsTo(Turma::class, 'turma_id');
    }

    public function certificateModel()
    {
        return $this->belongsTo(CertificateModel::class, 'certificate_model_id');
    }
}
