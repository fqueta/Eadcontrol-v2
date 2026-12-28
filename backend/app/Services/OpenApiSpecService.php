<?php

namespace App\Services;

use Illuminate\Http\Request;

/**
 * Gera dinamicamente a especificação OpenAPI 3.1.0 para o tenant atual.
 */
class OpenApiSpecService
{
    public function build(Request $request): array
    {
        $baseUrl = rtrim($request->getSchemeAndHttpHost(), '/') . '/api/v1';

        $institutionName = 'Ead Control';
        try {
            $opt = Qlib::qoption('app_institution_name');
            if (is_string($opt) && trim($opt) !== '') {
                $institutionName = trim($opt);
            } elseif (function_exists('tenant') && tenant('id')) {
                $institutionName = 'Ead Control (' . tenant('id') . ')';
            }
        } catch (\Throwable $e) {
            $institutionName = 'Ead Control';
        }

        return [
            'openapi' => '3.1.0',
            'info'    => [
                'title'       => "{$institutionName} — API Externa",
                'version'     => '1.0.0',
                'description' => implode("\n\n", [
                    'API REST multi-tenant para integrações externas com o Ead Control.',
                    '### Autenticação',
                    'Envie sua chave de API gerada em **Configurações → Chaves de API** usando um dos headers abaixo:',
                    '- `X-API-Key: ead_live_...` *(recomendado)*',
                    '- `Authorization: Bearer ead_live_...`',
                    'Por segurança, chaves nunca são aceitas na query string.',
                    '### Isolamento Multi-Tenant',
                    'A tenancy é determinada automaticamente pelo subdomínio/domínio da URL base.',
                    '### Rate Limiting',
                    'Cada chave possui limite configurável de requisições por minuto. As respostas retornam `X-RateLimit-Limit` e `X-RateLimit-Remaining`. Ao exceder o limite, a API responde `429 Too Many Requests` com `Retry-After`.',
                    '### Paginação',
                    'Listagens utilizam `page` e `per_page` (máx. 100, padrão 20), retornando `{ data: [...], meta: { current_page, per_page, total, last_page } }`.',
                ]),
            ],
            'servers' => [
                [
                    'url'         => $baseUrl,
                    'description' => 'Servidor da API do tenant atual',
                ],
            ],
            'tags' => [
                ['name' => 'Autenticação', 'description' => 'Validação e metadados da chave de API ativa.'],
                ['name' => 'Escola', 'description' => 'Consulta de cursos e turmas.'],
                ['name' => 'Clientes', 'description' => 'Consulta, criação e atualização de clientes/alunos.'],
                ['name' => 'Matrículas', 'description' => 'Consulta, criação e atualização de matrículas.'],
                ['name' => 'Catálogo', 'description' => 'Consulta de produtos e serviços.'],
                ['name' => 'Agenda', 'description' => 'Consulta e criação de agendamentos.'],
                ['name' => 'Financeiro', 'description' => 'Consulta de contas a receber e a pagar.'],
                ['name' => 'Relatórios', 'description' => 'Indicadores resumidos do tenant.'],
                ['name' => 'Público', 'description' => 'Endpoints públicos somente leitura (sem API key).'],
            ],
            'components' => [
                'securitySchemes' => [
                    'ApiKeyHeader' => [
                        'type'        => 'apiKey',
                        'in'          => 'header',
                        'name'        => 'X-API-Key',
                        'description' => 'Chave de API no formato `ead_live_...`.',
                    ],
                    'ApiKeyBearer' => [
                        'type'         => 'http',
                        'scheme'       => 'bearer',
                        'bearerFormat' => 'ead_live_...',
                        'description'  => 'Chave de API enviada como Bearer token.',
                    ],
                ],
                'schemas' => $this->schemas(),
            ],
            'paths' => $this->paths(),
        ];
    }

    private function schemas(): array
    {
        return [
            'PaginationMeta' => [
                'type'       => 'object',
                'properties' => [
                    'current_page' => ['type' => 'integer', 'example' => 1],
                    'per_page'     => ['type' => 'integer', 'example' => 20],
                    'total'        => ['type' => 'integer', 'example' => 42],
                    'last_page'    => ['type' => 'integer', 'example' => 3],
                ],
            ],
            'ErrorResponse' => [
                'type'       => 'object',
                'properties' => [
                    'error'          => ['type' => 'string', 'example' => 'API key inválida.'],
                    'code'           => ['type' => 'string', 'example' => 'api_key_invalid'],
                    'required_scope' => ['type' => ['string', 'null'], 'example' => 'clients:read'],
                    'errors'         => ['type' => 'object'],
                ],
            ],
            'ApiKeyInfo' => [
                'type'       => 'object',
                'properties' => [
                    'api_key' => [
                        'type'       => 'object',
                        'properties' => [
                            'id'                    => ['type' => 'integer', 'example' => 1],
                            'name'                  => ['type' => 'string', 'example' => 'Integração ERP'],
                            'key_prefix'            => ['type' => 'string', 'example' => 'ead_live_a1b2c3d4'],
                            'scopes'                => ['type' => 'array', 'items' => ['type' => 'string']],
                            'rate_limit_per_minute' => ['type' => 'integer', 'example' => 60],
                            'expires_at'            => ['type' => ['string', 'null'], 'format' => 'date-time'],
                            'last_used_at'          => ['type' => ['string', 'null'], 'format' => 'date-time'],
                            'usage_count'           => ['type' => 'integer', 'example' => 128],
                        ],
                    ],
                    'tenant' => [
                        'type'       => 'object',
                        'properties' => [
                            'id'   => ['type' => ['string', 'null'], 'example' => 'api-hair'],
                            'name' => ['type' => ['string', 'null'], 'example' => 'Hair Academy'],
                        ],
                    ],
                ],
            ],
            'Course' => [
                'type'       => 'object',
                'properties' => [
                    'id'             => ['type' => 'integer', 'example' => 10],
                    'name'           => ['type' => 'string', 'example' => 'Colorimetria Avançada'],
                    'title'          => ['type' => 'string', 'example' => 'Curso de Colorimetria Avançada'],
                    'slug'           => ['type' => 'string', 'example' => 'colorimetria-avancada'],
                    'type'           => ['type' => ['string', 'null'], 'example' => 'ead'],
                    'category'       => ['type' => ['string', 'null']],
                    'category_id'    => ['type' => ['integer', 'null']],
                    'active'         => ['type' => 'boolean', 'example' => true],
                    'published'      => ['type' => 'boolean', 'example' => true],
                    'featured'       => ['type' => 'boolean', 'example' => false],
                    'price'          => ['type' => 'number', 'format' => 'float', 'example' => 497.00],
                    'enrollment_fee' => ['type' => 'number', 'format' => 'float', 'example' => 50.00],
                    'installments'   => ['type' => 'integer', 'example' => 12],
                    'duration'       => ['type' => ['string', 'integer', 'null']],
                    'duration_unit'  => ['type' => ['string', 'null']],
                    'cover_url'      => ['type' => ['string', 'null']],
                    'banner_url'     => ['type' => ['string', 'null']],
                    'description'    => ['type' => ['string', 'null']],
                    'created_at'     => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'     => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'ClassRoom' => [
                'type'       => 'object',
                'properties' => [
                    'id'            => ['type' => 'integer', 'example' => 4],
                    'course_id'     => ['type' => ['integer', 'null'], 'example' => 10],
                    'name'          => ['type' => 'string', 'example' => 'Turma 2026.1'],
                    'active'        => ['type' => 'boolean', 'example' => true],
                    'starts_on'     => ['type' => ['string', 'null'], 'format' => 'date'],
                    'ends_on'       => ['type' => ['string', 'null'], 'format' => 'date'],
                    'start_time'    => ['type' => ['string', 'null'], 'example' => '19:00:00'],
                    'end_time'      => ['type' => ['string', 'null'], 'example' => '22:00:00'],
                    'max_students'  => ['type' => ['integer', 'null'], 'example' => 30],
                    'min_students'  => ['type' => ['integer', 'null'], 'example' => 5],
                    'city'          => ['type' => ['string', 'null']],
                    'created_at'    => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'    => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'Client' => [
                'type'       => 'object',
                'properties' => [
                    'id'          => ['type' => 'string', 'format' => 'uuid'],
                    'name'        => ['type' => 'string', 'example' => 'Maria Silva'],
                    'email'       => ['type' => 'string', 'format' => 'email', 'example' => 'maria@exemplo.com'],
                    'cpf'         => ['type' => ['string', 'null'], 'example' => '12345678901'],
                    'cnpj'        => ['type' => ['string', 'null']],
                    'phone'       => ['type' => ['string', 'null'], 'example' => '11999998888'],
                    'person_type' => ['type' => ['string', 'null'], 'example' => 'pf'],
                    'gender'      => ['type' => ['string', 'null']],
                    'active'      => ['type' => 'boolean', 'example' => true],
                    'status'      => ['type' => ['string', 'null'], 'example' => 'actived'],
                    'created_at'  => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'  => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'ClientCreateInput' => [
                'type'     => 'object',
                'required' => ['name', 'email'],
                'properties' => [
                    'name'        => ['type' => 'string'],
                    'email'       => ['type' => 'string', 'format' => 'email'],
                    'cpf'         => ['type' => 'string'],
                    'cnpj'        => ['type' => 'string'],
                    'phone'       => ['type' => 'string'],
                    'person_type' => ['type' => 'string', 'enum' => ['pf', 'pj']],
                    'gender'      => ['type' => 'string'],
                    'active'      => ['type' => 'string', 'enum' => ['s', 'n']],
                ],
            ],
            'ClientUpdateInput' => [
                'type'       => 'object',
                'properties' => [
                    'name'   => ['type' => 'string'],
                    'email'  => ['type' => 'string', 'format' => 'email'],
                    'cpf'    => ['type' => 'string'],
                    'cnpj'   => ['type' => 'string'],
                    'phone'  => ['type' => 'string'],
                    'gender' => ['type' => 'string'],
                    'active' => ['type' => 'string', 'enum' => ['s', 'n']],
                ],
            ],
            'Enrollment' => [
                'type'       => 'object',
                'properties' => [
                    'id'           => ['type' => 'integer', 'example' => 105],
                    'client_id'    => ['type' => 'string', 'format' => 'uuid'],
                    'client_name'  => ['type' => ['string', 'null']],
                    'client_email' => ['type' => ['string', 'null']],
                    'course_id'    => ['type' => ['integer', 'null']],
                    'course_title' => ['type' => ['string', 'null']],
                    'course_slug'  => ['type' => ['string', 'null']],
                    'class_id'     => ['type' => ['integer', 'null']],
                    'status'       => ['type' => 'string', 'example' => 'a'],
                    'active'       => ['type' => 'boolean'],
                    'subtotal'     => ['type' => 'number', 'format' => 'float'],
                    'discount'     => ['type' => 'number', 'format' => 'float'],
                    'total'        => ['type' => 'number', 'format' => 'float'],
                    'valid_until'  => ['type' => ['string', 'null'], 'format' => 'date'],
                    'notes'        => ['type' => ['string', 'null']],
                    'created_at'   => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'   => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'EnrollmentCreateInput' => [
                'type'     => 'object',
                'required' => ['client_id', 'course_id'],
                'properties' => [
                    'client_id'   => ['type' => 'string', 'format' => 'uuid'],
                    'course_id'   => ['type' => 'integer'],
                    'class_id'    => ['type' => 'integer'],
                    'status'      => ['type' => 'string'],
                    'subtotal'    => ['type' => 'number'],
                    'discount'    => ['type' => 'number'],
                    'total'       => ['type' => 'number'],
                    'valid_until' => ['type' => 'string', 'format' => 'date'],
                    'notes'       => ['type' => 'string'],
                ],
            ],
            'EnrollmentUpdateInput' => [
                'type'       => 'object',
                'properties' => [
                    'status'      => ['type' => 'string'],
                    'class_id'    => ['type' => 'integer'],
                    'valid_until' => ['type' => 'string', 'format' => 'date'],
                    'notes'       => ['type' => 'string'],
                ],
            ],
            'Product' => [
                'type'       => 'object',
                'properties' => [
                    'id'          => ['type' => 'integer'],
                    'name'        => ['type' => 'string'],
                    'slug'        => ['type' => ['string', 'null']],
                    'description' => ['type' => ['string', 'null']],
                    'category'    => ['type' => ['string', 'null']],
                    'active'      => ['type' => 'boolean'],
                    'cost_price'  => ['type' => 'number'],
                    'sale_price'  => ['type' => 'number'],
                    'stock'       => ['type' => 'integer'],
                    'image_url'   => ['type' => ['string', 'null']],
                    'created_at'  => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'  => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'Service' => [
                'type'       => 'object',
                'properties' => [
                    'id'               => ['type' => 'integer'],
                    'name'             => ['type' => 'string'],
                    'slug'             => ['type' => ['string', 'null']],
                    'description'      => ['type' => ['string', 'null']],
                    'active'           => ['type' => 'boolean'],
                    'price'            => ['type' => 'number'],
                    'duration_minutes' => ['type' => ['integer', 'null']],
                    'created_at'       => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'updated_at'       => ['type' => ['string', 'null'], 'format' => 'date-time'],
                ],
            ],
            'Appointment' => [
                'type'       => 'object',
                'properties' => [
                    'id'                => ['type' => 'integer'],
                    'service_id'        => ['type' => ['integer', 'null']],
                    'service_name'      => ['type' => ['string', 'null']],
                    'client_id'         => ['type' => ['string', 'null']],
                    'client_name'       => ['type' => ['string', 'null']],
                    'client_phone'      => ['type' => ['string', 'null']],
                    'client_email'      => ['type' => ['string', 'null']],
                    'assigned_to'       => ['type' => ['string', 'null']],
                    'professional_name' => ['type' => ['string', 'null']],
                    'title'             => ['type' => ['string', 'null']],
                    'start_at'          => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'end_at'            => ['type' => ['string', 'null'], 'format' => 'date-time'],
                    'duration_minutes'  => ['type' => ['integer', 'null']],
                    'status'            => ['type' => 'string', 'example' => 'agendado'],
                    'source'            => ['type' => ['string', 'null'], 'example' => 'api'],
                    'notes'             => ['type' => ['string', 'null']],
                ],
            ],
            'AppointmentCreateInput' => [
                'type'     => 'object',
                'required' => ['service_id', 'start_at'],
                'properties' => [
                    'service_id'       => ['type' => 'integer'],
                    'start_at'         => ['type' => 'string', 'format' => 'date-time'],
                    'duration_minutes' => ['type' => 'integer', 'minimum' => 5, 'maximum' => 480],
                    'client_name'      => ['type' => 'string'],
                    'client_phone'     => ['type' => 'string'],
                    'client_email'     => ['type' => 'string', 'format' => 'email'],
                    'client_id'        => ['type' => 'string', 'format' => 'uuid'],
                    'assigned_to'      => ['type' => 'string', 'format' => 'uuid'],
                    'notes'            => ['type' => 'string'],
                ],
            ],
            'FinancialAccount' => [
                'type'       => 'object',
                'properties' => [
                    'id'              => ['type' => 'integer'],
                    'type'            => ['type' => 'string', 'enum' => ['receivable', 'payable']],
                    'status'          => ['type' => 'string'],
                    'description'     => ['type' => ['string', 'null']],
                    'amount'          => ['type' => 'number'],
                    'discount_amount' => ['type' => 'number'],
                    'interest_amount' => ['type' => 'number'],
                    'paid_amount'     => ['type' => 'number'],
                    'due_date'        => ['type' => ['string', 'null'], 'format' => 'date'],
                    'payment_date'    => ['type' => ['string', 'null'], 'format' => 'date'],
                    'payment_method'  => ['type' => ['string', 'null']],
                    'client_id'       => ['type' => ['string', 'null']],
                    'customer_name'   => ['type' => ['string', 'null']],
                    'supplier_name'   => ['type' => ['string', 'null']],
                    'invoice_number'  => ['type' => ['string', 'null']],
                    'installments'    => ['type' => 'integer'],
                    'category_id'     => ['type' => ['integer', 'null']],
                ],
            ],
            'SummaryReport' => [
                'type'       => 'object',
                'properties' => [
                    'clients_total'                => ['type' => 'integer', 'example' => 937],
                    'courses_total'                => ['type' => 'integer', 'example' => 22],
                    'enrollments_total'            => ['type' => 'integer', 'example' => 1120],
                    'appointments_total'           => ['type' => 'integer', 'example' => 45],
                    'financial_receivable_pending' => ['type' => 'number', 'example' => 12450.00],
                    'financial_payable_pending'    => ['type' => 'number', 'example' => 3200.00],
                    'generated_at'                 => ['type' => 'string', 'format' => 'date-time'],
                ],
            ],
        ];
    }

    private function authSecurity(): array
    {
        return [
            ['ApiKeyHeader' => []],
            ['ApiKeyBearer' => []],
        ];
    }

    private function paginationParams(): array
    {
        return [
            [
                'name'        => 'page',
                'in'          => 'query',
                'schema'      => ['type' => 'integer', 'default' => 1],
                'description' => 'Número da página.',
            ],
            [
                'name'        => 'per_page',
                'in'          => 'query',
                'schema'      => ['type' => 'integer', 'default' => 20, 'maximum' => 100],
                'description' => 'Itens por página (1 a 100).',
            ],
        ];
    }

    private function errorResponses(bool $includeValidation = false, bool $includeNotFound = false): array
    {
        $responses = [
            '401' => [
                'description' => 'API key ausente, inválida, revogada ou expirada.',
                'content'     => [
                    'application/json' => [
                        'schema'  => ['$ref' => '#/components/schemas/ErrorResponse'],
                        'example' => ['error' => 'API key ausente. Envie no header X-API-Key ou Authorization: Bearer.', 'code' => 'api_key_missing'],
                    ],
                ],
            ],
            '403' => [
                'description' => 'Escopo insuficiente ou IP não autorizado.',
                'content'     => [
                    'application/json' => [
                        'schema'  => ['$ref' => '#/components/schemas/ErrorResponse'],
                        'example' => ['error' => 'Escopo insuficiente para acessar este recurso.', 'code' => 'insufficient_scope', 'required_scope' => 'courses:read'],
                    ],
                ],
            ],
            '429' => [
                'description' => 'Limite de requisições por minuto excedido.',
                'content'     => [
                    'application/json' => [
                        'schema'  => ['$ref' => '#/components/schemas/ErrorResponse'],
                        'example' => ['error' => 'Limite de requisições excedido para esta API key.', 'code' => 'rate_limit_exceeded'],
                    ],
                ],
            ],
        ];

        if ($includeNotFound) {
            $responses['404'] = [
                'description' => 'Recurso não encontrado.',
                'content'     => [
                    'application/json' => [
                        'schema'  => ['$ref' => '#/components/schemas/ErrorResponse'],
                        'example' => ['error' => 'Recurso não encontrado.'],
                    ],
                ],
            ];
        }

        if ($includeValidation) {
            $responses['422'] = [
                'description' => 'Erro de validação nos dados enviados.',
                'content'     => [
                    'application/json' => [
                        'schema'  => ['$ref' => '#/components/schemas/ErrorResponse'],
                        'example' => ['error' => 'Erro de validação.', 'errors' => ['email' => ['O campo email já está em uso.']]],
                    ],
                ],
            ];
        }

        return $responses;
    }

    private function paginatedResponse(string $schemaRef, string $description): array
    {
        return [
            '200' => [
                'description' => $description,
                'content'     => [
                    'application/json' => [
                        'schema' => [
                            'type'       => 'object',
                            'properties' => [
                                'data' => ['type' => 'array', 'items' => ['$ref' => $schemaRef]],
                                'meta' => ['$ref' => '#/components/schemas/PaginationMeta'],
                            ],
                        ],
                    ],
                ],
            ],
        ];
    }

    private function paths(): array
    {
        return [
            '/external/me' => [
                'get' => [
                    'tags'        => ['Autenticação'],
                    'summary'     => 'Validar chave e consultar tenant',
                    'description' => 'Retorna os metadados da chave autenticada e o tenant vinculado.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'autenticado',
                    'responses'   => [
                        '200' => [
                            'description' => 'Chave válida.',
                            'content'     => [
                                'application/json' => [
                                    'schema' => [
                                        'type'       => 'object',
                                        'properties' => ['data' => ['$ref' => '#/components/schemas/ApiKeyInfo']],
                                    ],
                                ],
                            ],
                        ],
                    ] + $this->errorResponses(),
                ],
            ],
            '/external/courses' => [
                'get' => [
                    'tags'        => ['Escola'],
                    'summary'     => 'Listar cursos',
                    'description' => 'Retorna a lista paginada de cursos com filtros opcionais.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'courses:read',
                    'parameters'  => array_merge([
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string'], 'description' => 'Busca por nome, título ou slug.'],
                        ['name' => 'active', 'in' => 'query', 'schema' => ['type' => 'string', 'enum' => ['s', 'n']], 'description' => 'Filtra por cursos ativos.'],
                        ['name' => 'published', 'in' => 'query', 'schema' => ['type' => 'string', 'enum' => ['s', 'n']], 'description' => 'Filtra por cursos publicados.'],
                        ['name' => 'category_id', 'in' => 'query', 'schema' => ['type' => 'integer'], 'description' => 'ID da categoria.'],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Course', 'Lista paginada de cursos.') + $this->errorResponses(),
                ],
            ],
            '/external/courses/{id}' => [
                'get' => [
                    'tags'        => ['Escola'],
                    'summary'     => 'Consultar curso por ID ou slug',
                    'description' => 'Retorna os detalhes sanitizados de um curso.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'courses:read',
                    'parameters'  => [
                        ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'string'], 'description' => 'ID numérico ou slug do curso.'],
                    ],
                    'responses'   => [
                        '200' => [
                            'description' => 'Detalhes do curso.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['data' => ['$ref' => '#/components/schemas/Course']]]]],
                        ],
                    ] + $this->errorResponses(false, true),
                ],
            ],
            '/external/classes' => [
                'get' => [
                    'tags'        => ['Escola'],
                    'summary'     => 'Listar turmas',
                    'description' => 'Retorna as turmas cadastradas com filtros opcionais.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'classes:read',
                    'parameters'  => array_merge([
                        ['name' => 'course_id', 'in' => 'query', 'schema' => ['type' => 'integer'], 'description' => 'Filtra por ID do curso.'],
                        ['name' => 'active', 'in' => 'query', 'schema' => ['type' => 'string', 'enum' => ['s', 'n']]],
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/ClassRoom', 'Lista paginada de turmas.') + $this->errorResponses(),
                ],
            ],
            '/external/clients' => [
                'get' => [
                    'tags'        => ['Clientes'],
                    'summary'     => 'Listar clientes/alunos',
                    'description' => 'Retorna clientes/alunos com dados sanitizados (sem senha ou tokens).',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'clients:read',
                    'parameters'  => array_merge([
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'email', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'cpf', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'active', 'in' => 'query', 'schema' => ['type' => 'string', 'enum' => ['s', 'n']]],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Client', 'Lista paginada de clientes.') + $this->errorResponses(),
                ],
                'post' => [
                    'tags'        => ['Clientes'],
                    'summary'     => 'Criar cliente/aluno',
                    'description' => 'Cadastra um novo cliente/aluno com permissão padrão de cliente e senha aleatória forte.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'clients:write',
                    'requestBody' => [
                        'required' => true,
                        'content'  => [
                            'application/json' => [
                                'schema'  => ['$ref' => '#/components/schemas/ClientCreateInput'],
                                'example' => [
                                    'name'        => 'Maria Silva',
                                    'email'       => 'maria.silva@exemplo.com',
                                    'cpf'         => '12345678901',
                                    'phone'       => '11999998888',
                                    'person_type' => 'pf',
                                    'active'      => 's',
                                ],
                            ],
                        ],
                    ],
                    'responses'   => [
                        '201' => [
                            'description' => 'Cliente criado.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['message' => ['type' => 'string'], 'data' => ['$ref' => '#/components/schemas/Client']]]]],
                        ],
                    ] + $this->errorResponses(true),
                ],
            ],
            '/external/clients/{id}' => [
                'get' => [
                    'tags'        => ['Clientes'],
                    'summary'     => 'Consultar cliente por ID',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'clients:read',
                    'parameters'  => [
                        ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'string', 'format' => 'uuid']],
                    ],
                    'responses'   => [
                        '200' => [
                            'description' => 'Detalhes do cliente.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['data' => ['$ref' => '#/components/schemas/Client']]]]],
                        ],
                    ] + $this->errorResponses(false, true),
                ],
                'put' => [
                    'tags'        => ['Clientes'],
                    'summary'     => 'Atualizar cliente/aluno',
                    'description' => 'Atualiza apenas campos cadastrais seguros. Nunca altera permissões ou senha.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'clients:write',
                    'parameters'  => [
                        ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'string', 'format' => 'uuid']],
                    ],
                    'requestBody' => [
                        'required' => true,
                        'content'  => [
                            'application/json' => [
                                'schema'  => ['$ref' => '#/components/schemas/ClientUpdateInput'],
                                'example' => ['name' => 'Maria Oliveira', 'phone' => '11988887777'],
                            ],
                        ],
                    ],
                    'responses'   => [
                        '200' => [
                            'description' => 'Cliente atualizado.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['message' => ['type' => 'string'], 'data' => ['$ref' => '#/components/schemas/Client']]]]],
                        ],
                    ] + $this->errorResponses(true, true),
                ],
            ],
            '/external/enrollments' => [
                'get' => [
                    'tags'        => ['Matrículas'],
                    'summary'     => 'Listar matrículas',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'enrollments:read',
                    'parameters'  => array_merge([
                        ['name' => 'client_id', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'uuid']],
                        ['name' => 'course_id', 'in' => 'query', 'schema' => ['type' => 'integer']],
                        ['name' => 'class_id', 'in' => 'query', 'schema' => ['type' => 'integer']],
                        ['name' => 'status', 'in' => 'query', 'schema' => ['type' => 'string']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Enrollment', 'Lista paginada de matrículas.') + $this->errorResponses(),
                ],
                'post' => [
                    'tags'        => ['Matrículas'],
                    'summary'     => 'Criar matrícula',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'enrollments:write',
                    'requestBody' => [
                        'required' => true,
                        'content'  => [
                            'application/json' => [
                                'schema'  => ['$ref' => '#/components/schemas/EnrollmentCreateInput'],
                                'example' => [
                                    'client_id'   => '00000000-0000-0000-0000-000000000000',
                                    'course_id'   => 10,
                                    'class_id'    => 0,
                                    'status'      => 'a',
                                    'discount'    => 0,
                                    'notes'       => 'Matrícula criada via integração externa',
                                ],
                            ],
                        ],
                    ],
                    'responses'   => [
                        '201' => [
                            'description' => 'Matrícula criada.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['message' => ['type' => 'string'], 'data' => ['$ref' => '#/components/schemas/Enrollment']]]]],
                        ],
                    ] + $this->errorResponses(true),
                ],
            ],
            '/external/enrollments/{id}' => [
                'get' => [
                    'tags'        => ['Matrículas'],
                    'summary'     => 'Consultar matrícula por ID',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'enrollments:read',
                    'parameters'  => [
                        ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'integer']],
                    ],
                    'responses'   => [
                        '200' => [
                            'description' => 'Detalhes da matrícula.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['data' => ['$ref' => '#/components/schemas/Enrollment']]]]],
                        ],
                    ] + $this->errorResponses(false, true),
                ],
                'patch' => [
                    'tags'        => ['Matrículas'],
                    'summary'     => 'Atualizar matrícula',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'enrollments:write',
                    'parameters'  => [
                        ['name' => 'id', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'integer']],
                    ],
                    'requestBody' => [
                        'required' => true,
                        'content'  => [
                            'application/json' => [
                                'schema'  => ['$ref' => '#/components/schemas/EnrollmentUpdateInput'],
                                'example' => ['status' => 'a', 'valid_until' => '2027-12-31', 'notes' => 'Acesso estendido'],
                            ],
                        ],
                    ],
                    'responses'   => [
                        '200' => [
                            'description' => 'Matrícula atualizada.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['message' => ['type' => 'string'], 'data' => ['$ref' => '#/components/schemas/Enrollment']]]]],
                        ],
                    ] + $this->errorResponses(true, true),
                ],
            ],
            '/external/products' => [
                'get' => [
                    'tags'        => ['Catálogo'],
                    'summary'     => 'Listar produtos',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'products:read',
                    'parameters'  => array_merge([
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'category', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'status', 'in' => 'query', 'schema' => ['type' => 'string']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Product', 'Lista paginada de produtos.') + $this->errorResponses(),
                ],
            ],
            '/external/services' => [
                'get' => [
                    'tags'        => ['Catálogo'],
                    'summary'     => 'Listar serviços',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'services:read',
                    'parameters'  => array_merge([
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'status', 'in' => 'query', 'schema' => ['type' => 'string']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Service', 'Lista paginada de serviços.') + $this->errorResponses(),
                ],
            ],
            '/external/appointments' => [
                'get' => [
                    'tags'        => ['Agenda'],
                    'summary'     => 'Listar agendamentos',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'appointments:read',
                    'parameters'  => array_merge([
                        ['name' => 'status', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'service_id', 'in' => 'query', 'schema' => ['type' => 'integer']],
                        ['name' => 'date_from', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'date']],
                        ['name' => 'date_to', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'date']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/Appointment', 'Lista paginada de agendamentos.') + $this->errorResponses(),
                ],
                'post' => [
                    'tags'        => ['Agenda'],
                    'summary'     => 'Criar agendamento',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'appointments:write',
                    'requestBody' => [
                        'required' => true,
                        'content'  => [
                            'application/json' => [
                                'schema'  => ['$ref' => '#/components/schemas/AppointmentCreateInput'],
                                'example' => [
                                    'service_id'       => 1,
                                    'start_at'         => '2027-01-15T14:00:00-03:00',
                                    'duration_minutes' => 60,
                                    'client_name'      => 'Ana Souza',
                                    'client_phone'     => '11999990000',
                                    'client_email'     => 'ana@exemplo.com',
                                    'notes'            => 'Agendado via API externa',
                                ],
                            ],
                        ],
                    ],
                    'responses'   => [
                        '201' => [
                            'description' => 'Agendamento criado.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['message' => ['type' => 'string'], 'data' => ['$ref' => '#/components/schemas/Appointment']]]]],
                        ],
                    ] + $this->errorResponses(true),
                ],
            ],
            '/external/financial/accounts' => [
                'get' => [
                    'tags'        => ['Financeiro'],
                    'summary'     => 'Listar contas financeiras',
                    'description' => 'Consulta contas a receber e a pagar com filtros de tipo, status e vencimento.',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'financial:read',
                    'parameters'  => array_merge([
                        ['name' => 'type', 'in' => 'query', 'schema' => ['type' => 'string', 'enum' => ['receivable', 'payable']]],
                        ['name' => 'status', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'due_from', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'date']],
                        ['name' => 'due_to', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'date']],
                        ['name' => 'client_id', 'in' => 'query', 'schema' => ['type' => 'string', 'format' => 'uuid']],
                    ], $this->paginationParams()),
                    'responses'   => $this->paginatedResponse('#/components/schemas/FinancialAccount', 'Lista paginada de lançamentos financeiros.') + $this->errorResponses(),
                ],
            ],
            '/external/reports/summary' => [
                'get' => [
                    'tags'        => ['Relatórios'],
                    'summary'     => 'Resumo de indicadores do tenant',
                    'security'    => $this->authSecurity(),
                    'x-scope'     => 'reports:read',
                    'responses'   => [
                        '200' => [
                            'description' => 'KPIs consolidados.',
                            'content'     => ['application/json' => ['schema' => ['type' => 'object', 'properties' => ['data' => ['$ref' => '#/components/schemas/SummaryReport']]]]],
                        ],
                    ] + $this->errorResponses(),
                ],
            ],
            // Endpoints públicos somente leitura
            '/public/courses' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Listar cursos públicos',
                    'description' => 'Endpoint público sem autenticação para catálogos e sites institucionais.',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'responses'   => [
                        '200' => ['description' => 'Lista de cursos publicados.'],
                    ],
                ],
            ],
            '/public/courses/by-slug/{slug}' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Consultar curso público por slug',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'parameters'  => [
                        ['name' => 'slug', 'in' => 'path', 'required' => true, 'schema' => ['type' => 'string']],
                    ],
                    'responses'   => [
                        '200' => ['description' => 'Detalhes públicos do curso.'],
                        '404' => ['description' => 'Curso não encontrado.'],
                    ],
                ],
            ],
            '/public/products' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Listar produtos públicos',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'parameters'  => [
                        ['name' => 'category', 'in' => 'query', 'schema' => ['type' => 'string']],
                        ['name' => 'search', 'in' => 'query', 'schema' => ['type' => 'string']],
                    ],
                    'responses'   => [
                        '200' => ['description' => 'Catálogo público de produtos.'],
                    ],
                ],
            ],
            '/public/booking/services' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Listar serviços disponíveis para agendamento público',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'responses'   => [
                        '200' => ['description' => 'Serviços públicos para agendamento.'],
                    ],
                ],
            ],
            '/public/booking/slots' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Consultar horários livres para agendamento',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'parameters'  => [
                        ['name' => 'service_id', 'in' => 'query', 'required' => true, 'schema' => ['type' => 'integer']],
                        ['name' => 'date', 'in' => 'query', 'required' => true, 'schema' => ['type' => 'string', 'format' => 'date']],
                    ],
                    'responses'   => [
                        '200' => ['description' => 'Horários disponíveis.'],
                    ],
                ],
            ],
            '/public/options/branding' => [
                'get' => [
                    'tags'        => ['Público'],
                    'summary'     => 'Consultar identidade visual do tenant',
                    'security'    => [],
                    'x-scope'     => 'público',
                    'responses'   => [
                        '200' => ['description' => 'Configurações públicas de branding.'],
                    ],
                ],
            ],
        ];
    }
}
