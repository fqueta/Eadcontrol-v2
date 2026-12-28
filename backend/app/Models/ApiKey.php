<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Symfony\Component\HttpFoundation\IpUtils;

class ApiKey extends Model
{
    use HasFactory;

    public const KEY_PREFIX = 'ead_live_';

    /**
     * Escopos disponíveis para chaves da API externa.
     */
    public const AVAILABLE_SCOPES = [
        'courses:read' => [
            'label'       => 'Cursos (Leitura)',
            'description' => 'Listar e consultar detalhes de cursos.',
            'group'       => 'Escola',
        ],
        'classes:read' => [
            'label'       => 'Turmas (Leitura)',
            'description' => 'Listar turmas e seus horários/capacidades.',
            'group'       => 'Escola',
        ],
        'clients:read' => [
            'label'       => 'Clientes / Alunos (Leitura)',
            'description' => 'Listar e consultar clientes/alunos.',
            'group'       => 'Clientes / Alunos',
        ],
        'clients:write' => [
            'label'       => 'Clientes / Alunos (Escrita)',
            'description' => 'Criar e atualizar clientes/alunos.',
            'group'       => 'Clientes / Alunos',
        ],
        'enrollments:read' => [
            'label'       => 'Matrículas (Leitura)',
            'description' => 'Listar e consultar matrículas.',
            'group'       => 'Matrículas',
        ],
        'enrollments:write' => [
            'label'       => 'Matrículas (Escrita)',
            'description' => 'Criar e atualizar matrículas.',
            'group'       => 'Matrículas',
        ],
        'products:read' => [
            'label'       => 'Produtos (Leitura)',
            'description' => 'Listar produtos do catálogo.',
            'group'       => 'Catálogo',
        ],
        'services:read' => [
            'label'       => 'Serviços (Leitura)',
            'description' => 'Listar serviços do catálogo.',
            'group'       => 'Catálogo',
        ],
        'appointments:read' => [
            'label'       => 'Agendamentos (Leitura)',
            'description' => 'Listar agendamentos e horários.',
            'group'       => 'Agenda / Salão',
        ],
        'appointments:write' => [
            'label'       => 'Agendamentos (Escrita)',
            'description' => 'Criar novos agendamentos.',
            'group'       => 'Agenda / Salão',
        ],
        'financial:read' => [
            'label'       => 'Financeiro (Leitura)',
            'description' => 'Consultar contas a receber e a pagar.',
            'group'       => 'Financeiro',
        ],
        'reports:read' => [
            'label'       => 'Relatórios (Leitura)',
            'description' => 'Consultar indicadores resumidos do tenant.',
            'group'       => 'Relatórios',
        ],
    ];

    protected $table = 'api_keys';

    protected $fillable = [
        'name',
        'description',
        'key_prefix',
        'key_hash',
        'scopes',
        'rate_limit_per_minute',
        'allowed_ips',
        'active',
        'expires_at',
        'last_used_at',
        'last_used_ip',
        'usage_count',
        'revoked_at',
        'created_by',
        'revoked_by',
    ];

    protected $hidden = [
        'key_hash',
    ];

    protected $casts = [
        'scopes'                => 'array',
        'allowed_ips'           => 'array',
        'active'                => 'boolean',
        'rate_limit_per_minute' => 'integer',
        'usage_count'           => 'integer',
        'expires_at'            => 'datetime',
        'last_used_at'          => 'datetime',
        'revoked_at'            => 'datetime',
    ];

    /**
     * Gera uma nova chave aleatória com prefixo identificável e hash SHA-256.
     *
     * @return array{plain: string, prefix: string, hash: string}
     */
    public static function generatePlainKey(): array
    {
        $plain = self::KEY_PREFIX . bin2hex(random_bytes(24));

        return [
            'plain'  => $plain,
            'prefix' => substr($plain, 0, 17),
            'hash'   => hash('sha256', $plain),
        ];
    }

    /**
     * Retorna apenas os códigos de escopos válidos.
     *
     * @return list<string>
     */
    public static function validScopeCodes(): array
    {
        return array_keys(self::AVAILABLE_SCOPES);
    }

    public function isRevoked(): bool
    {
        return $this->revoked_at !== null;
    }

    public function isExpired(): bool
    {
        return $this->expires_at !== null && $this->expires_at->isPast();
    }

    public function isUsable(): bool
    {
        return (bool) $this->active && !$this->isRevoked() && !$this->isExpired();
    }

    public function computedStatus(): string
    {
        if ($this->isRevoked()) {
            return 'revoked';
        }
        if ($this->isExpired()) {
            return 'expired';
        }
        if (!$this->active) {
            return 'inactive';
        }

        return 'active';
    }

    public function hasScope(string $scope): bool
    {
        $scopes = is_array($this->scopes) ? $this->scopes : [];

        return in_array('*', $scopes, true) || in_array($scope, $scopes, true);
    }

    public function isIpAllowed(?string $ip): bool
    {
        $allowedIps = is_array($this->allowed_ips)
            ? array_values(array_filter(array_map('trim', $this->allowed_ips)))
            : [];

        if (empty($allowedIps)) {
            return true;
        }

        if ($ip === null || trim($ip) === '') {
            return false;
        }

        try {
            return IpUtils::checkIp(trim($ip), $allowedIps);
        } catch (\Throwable $e) {
            return false;
        }
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
