<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Activity;
use App\Models\Curso;
use App\Models\DashboardMetric;
use App\Models\TrackingEvent;
use Carbon\Carbon;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TrackingEventController extends Controller
{
    /**
     * Padrões de User-Agent de bots, crawlers e ferramentas de auditoria (Lighthouse/PageSpeed).
     */
    public const BOT_UA_KEYWORDS = [
        'bot',
        'crawl',
        'spider',
        'slurp',
        'lighthouse',
        'pagespeed',
        'headlesschrome',
        'nexus 5x build/mmb29p',
        'moto g power (2022)',
        'facebookexternalhit',
        'whatsapp',
        'telegrambot',
        'twitterbot',
        'linkedinbot',
        'discordbot',
        'bingpreview',
        'googleother',
        'google-inspectiontool',
        'curl/',
        'wget/',
        'python-requests',
        'go-http-client',
        'axios/',
    ];

    /**
     * Retorna uma lista paginada de eventos de tracking
     */
    public function index(Request $request): JsonResponse
    {
        $query = TrackingEvent::query();

        if ($request->filled('event_type')) {
            $eventType = $request->input('event_type');
            if (in_array($eventType, ['view', 'whatsapp_contact', 'engagement', 'conversion'], true)) {
                $query->byEventType($eventType);
            }
        }

        if ($request->filled('user_id')) {
            $query->where('user_id', $request->input('user_id'));
        }

        if ($request->filled('resource_type')) {
            $query->where('resource_type', 'like', '%' . $request->input('resource_type'));
        }

        $query->latest();

        $perPage = max(1, min((int) $request->input('per_page', 15), 100));
        $trackingEvents = $query->with('resource')->paginate($perPage);

        $formattedData = $trackingEvents->map(function ($event) {
            return [
                'id' => $event->id,
                'event_type' => $event->event_type,
                'event_name' => $event->event_name,
                'phone' => $event->phone,
                'url' => $event->url,
                'page_path' => $event->page_path,
                'page_title' => $event->page_title,
                'referrer' => $event->referrer,
                'visitor_id' => $event->visitor_id,
                'session_id' => $event->session_id,
                'utm_source' => $event->utm_source,
                'utm_medium' => $event->utm_medium,
                'utm_campaign' => $event->utm_campaign,
                'device_type' => $event->device_type,
                'is_bot' => (bool) $event->is_bot,
                'ip_address' => $event->ip_address,
                'user_id' => $event->user_id,
                'resource_type' => $event->resource_type,
                'resource_id' => $event->resource_id,
                'metadata' => $event->metadata,
                'created_at' => optional($event->created_at)->format('Y-m-d H:i:s'),
                'resource' => $event->resource ? [
                    'id' => $event->resource->getKey(),
                    'title' => $event->resource->titulo ?? $event->resource->nome ?? $event->resource->post_title ?? 'Recurso #' . $event->resource->getKey(),
                ] : null,
            ];
        });

        return response()->json([
            'data' => $formattedData,
            'meta' => [
                'total' => $trackingEvents->total(),
                'per_page' => $trackingEvents->perPage(),
                'current_page' => $trackingEvents->currentPage(),
                'last_page' => $trackingEvents->lastPage(),
                'from' => $trackingEvents->firstItem(),
                'to' => $trackingEvents->lastItem(),
            ],
        ]);
    }

    /**
     * Armazena um novo evento de tracking (inclui marcação automática de dispositivo e bot).
     */
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'event_type' => 'required|in:view,whatsapp_contact,engagement,conversion',
            'event_name' => 'nullable|string|max:80',
            'phone' => 'nullable|string|max:20',
            'url' => 'nullable|string|max:500',
            'page_path' => 'nullable|string|max:500',
            'page_title' => 'nullable|string|max:255',
            'referrer' => 'nullable|string|max:500',
            'visitor_id' => 'nullable|string|max:100',
            'session_id' => 'nullable|string|max:100',
            'utm_source' => 'nullable|string|max:255',
            'utm_medium' => 'nullable|string|max:255',
            'utm_campaign' => 'nullable|string|max:255',
            'utm_term' => 'nullable|string|max:255',
            'utm_content' => 'nullable|string|max:255',
            'ip_address' => 'nullable|ip',
            'user_id' => 'nullable|string',
            'resource_type' => 'nullable|string',
            'resource_id' => 'nullable|numeric',
            'metadata' => 'nullable|array',
        ]);

        $userAgent = Str::limit((string) $request->userAgent(), 1000, '');
        $forwardedFor = $request->header('X-Forwarded-For');
        $ipAddress = $request->header('X-Real-IP')
            ?: ($forwardedFor ? trim(explode(',', $forwardedFor)[0]) : $request->ip());

        $validated['ip_address'] = $ipAddress;
        $validated['user_agent'] = $userAgent !== '' ? $userAgent : null;
        $validated['device_type'] = $this->classifyDevice($userAgent);
        $validated['is_bot'] = $this->isBotUserAgent($userAgent);
        $validated['page_path'] = $validated['page_path'] ?? $this->extractPathFromUrl($validated['url'] ?? null);
        $validated['referrer'] = $validated['referrer'] ?? $request->headers->get('referer');
        $validated['event_name'] = $validated['event_name'] ?? ($validated['event_type'] === 'view' ? 'page_view' : $validated['event_type']);
        $validated['user_id'] = $validated['user_id'] ?? ($request->user() ? (string) $request->user()->id : null);

        if (!empty($validated['referrer'])) {
            $validated['referrer'] = Str::limit((string) $validated['referrer'], 500, '');
        }
        if (!empty($validated['page_path'])) {
            $validated['page_path'] = Str::limit((string) $validated['page_path'], 500, '');
        }
        if (!empty($validated['page_title'])) {
            $validated['page_title'] = Str::limit((string) $validated['page_title'], 255, '');
        }
        if (!empty($validated['url'])) {
            $validated['url'] = Str::limit((string) $validated['url'], 500, '');
        }

        $trackingEvent = TrackingEvent::create($validated);

        return response()->json([
            'message' => 'Evento de tracking criado com sucesso',
            'data' => $trackingEvent,
        ], 201);
    }

    /**
     * Registra um contato do WhatsApp automaticamente.
     */
    public function whatsappContact(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'phone' => 'required|string|max:20',
            'url' => 'nullable|string|max:500',
        ]);
        $campaignId = 'whatsapp_contact';

        $existingContact = TrackingEvent::where('event_type', $campaignId)
            ->where('phone', $validated['phone'])
            ->first();

        if ($existingContact) {
            return response()->json([
                'success' => false,
                'message' => 'Este telefone já foi registrado anteriormente',
                'data' => [
                    'id' => $existingContact->id,
                    'event_type' => $existingContact->event_type,
                    'phone' => $existingContact->phone,
                    'url' => $existingContact->url,
                    'ip_address' => $existingContact->ip_address,
                    'created_at' => optional($existingContact->created_at)->format('Y-m-d H:i:s'),
                ],
            ], 409);
        }

        $userAgent = Str::limit((string) $request->userAgent(), 1000, '');
        $trackingEvent = TrackingEvent::create([
            'event_type' => 'whatsapp_contact',
            'event_name' => 'whatsapp_contact',
            'phone' => $validated['phone'],
            'url' => $validated['url'] ?? null,
            'page_path' => $this->extractPathFromUrl($validated['url'] ?? null),
            'referrer' => Str::limit((string) $request->headers->get('referer'), 500, '') ?: null,
            'ip_address' => $request->ip(),
            'user_agent' => $userAgent !== '' ? $userAgent : null,
            'device_type' => $this->classifyDevice($userAgent),
            'is_bot' => $this->isBotUserAgent($userAgent),
        ]);

        $today = Carbon::today()->format('Y-m-d');
        $dashboardMetric = DashboardMetric::firstOrCreate(
            [
                'period' => $today,
                'campaign_id' => $campaignId,
            ],
            [
                'user_id' => null,
                'investment' => 0,
                'visitors' => 0,
                'bot_conversations' => 0,
                'human_conversations' => 0,
                'proposals' => 0,
                'closed_deals' => 0,
                'meta' => null,
                'token' => null,
            ]
        );
        $dashboardMetric->increment('bot_conversations');

        return response()->json([
            'success' => true,
            'message' => 'Contato WhatsApp registrado com sucesso',
            'data' => [
                'id' => $trackingEvent->id,
                'event_type' => $trackingEvent->event_type,
                'phone' => $trackingEvent->phone,
                'url' => $trackingEvent->url,
                'ip_address' => $trackingEvent->ip_address,
                'created_at' => optional($trackingEvent->created_at)->format('Y-m-d H:i:s'),
            ],
            'metrics' => [
                'bot_conversations_count' => $dashboardMetric->bot_conversations,
                'period' => $dashboardMetric->period,
                'campaign_id' => $dashboardMetric->campaign_id,
            ],
        ], 201);
    }

    /**
     * Retorna estatísticas completas para o dashboard de analytics e telemetria.
     */
    public function dashboardStats(Request $request): JsonResponse
    {
        $days = max(1, min((int) $request->input('days', 30), 365));
        $includeBots = filter_var($request->input('include_bots', false), FILTER_VALIDATE_BOOLEAN);
        $forceFresh = filter_var($request->input('fresh', false), FILTER_VALIDATE_BOOLEAN);
        $tenantKey = function_exists('tenant') && tenant('id') ? (string) tenant('id') : $request->getHost();
        $cacheKey = sprintf('tracking:dashboard:%s:d%d:b%d', $tenantKey, $days, $includeBots ? 1 : 0);

        if (!$forceFresh) {
            try {
                $cached = Cache::get($cacheKey);
                if (is_array($cached)) {
                    return response()->json($cached);
                }
            } catch (\Throwable $e) {
                // segue sem cache se indisponível
            }
        }

        $tz = 'America/Sao_Paulo';
        $startLocal = Carbon::now($tz)->subDays($days - 1)->startOfDay();
        $endLocal = Carbon::now($tz)->endOfDay();
        $startDate = $startLocal->copy()->setTimezone('UTC');
        $endDate = $endLocal->copy()->setTimezone('UTC');

        $periodEvents = TrackingEvent::query()->where('created_at', '>=', $startDate);

        // Escopo de pageviews compatível com registros legados (event_name NULL) e novos (page_view)
        $pageViewsScope = function ($q) {
            return $q->where('event_type', 'view')
                ->where(function ($sub) {
                    $sub->whereNull('event_name')->orWhere('event_name', 'page_view');
                });
        };

        // 1. Divisão Humanos vs Bots + totalViews em uma única query agrupada por is_bot
        $splitRows = $pageViewsScope(clone $periodEvents)
            ->selectRaw('COALESCE(is_bot, 0) as bot_flag, COUNT(*) as total')
            ->groupByRaw('COALESCE(is_bot, 0)')
            ->toBase()
            ->get();

        $humanViews = 0;
        $botViews = 0;
        foreach ($splitRows as $sr) {
            if ((int) $sr->bot_flag === 1) {
                $botViews += (int) $sr->total;
            } else {
                $humanViews += (int) $sr->total;
            }
        }
        $totalPeriodViews = $humanViews + $botViews;
        $botPercent = $totalPeriodViews > 0 ? round(($botViews / $totalPeriodViews) * 100, 1) : 0.0;

        // Base filtrada conforme toggle include_bots (usa índice em is_bot)
        $baseQuery = clone $periodEvents;
        if (!$includeBots) {
            $this->applyNonBotFilter($baseQuery);
        }
        $viewsQuery = $pageViewsScope(clone $baseQuery);

        // 2. KPIs gerais e engajamento consolidados
        $totalViews = $includeBots ? $totalPeriodViews : $humanViews;

        $visitorExpr = "COALESCE(NULLIF(visitor_id, ''), NULLIF(user_id, ''), NULLIF(ip_address, ''))";
        $sessionExpr = "COALESCE(NULLIF(session_id, ''), CONCAT(COALESCE(NULLIF(user_id, ''), NULLIF(ip_address, ''), 'anon'), '-', DATE(created_at)))";

        $kpis = (clone $viewsQuery)
            ->selectRaw("
                COUNT(DISTINCT NULLIF(user_id, '')) as active_users,
                COUNT(DISTINCT {$visitorExpr}) as unique_visitors,
                COUNT(DISTINCT {$sessionExpr}) as unique_sessions
            ")
            ->toBase()
            ->first();

        $activeUsers = (int) ($kpis->active_users ?? 0);
        $uniqueVisitors = (int) ($kpis->unique_visitors ?? 0);
        $uniqueSessions = (int) ($kpis->unique_sessions ?? 0);

        $pagesPerSession = $uniqueSessions > 0 ? round($totalViews / $uniqueSessions, 2) : 0.0;

        $returningSub = (clone $viewsQuery)
            ->selectRaw("{$visitorExpr} as v_key")
            ->whereRaw("{$visitorExpr} IS NOT NULL")
            ->groupByRaw($visitorExpr)
            ->havingRaw("COUNT(DISTINCT {$sessionExpr}) > 1")
            ->toBase();
        $returningVisitors = (int) DB::query()->fromSub($returningSub, 't')->count();
        $newVisitors = max(0, $uniqueVisitors - $returningVisitors);

        $engagedSub = (clone $baseQuery)
            ->selectRaw("{$sessionExpr} as s_key")
            ->groupByRaw($sessionExpr)
            ->havingRaw("SUM(CASE WHEN event_type = 'view' THEN 1 ELSE 0 END) >= 2 OR SUM(CASE WHEN event_name IN ('user_engagement', 'page_engagement') THEN 1 ELSE 0 END) >= 1")
            ->toBase();
        $engagedSessions = (int) DB::query()->fromSub($engagedSub, 't')->count();
        $engagementRate = $uniqueSessions > 0 ? round(($engagedSessions / $uniqueSessions) * 100, 1) : 0.0;

        $durationRow = (clone $baseQuery)
            ->whereIn('event_name', ['page_engagement', 'user_engagement'])
            ->whereNotNull('metadata')
            ->selectRaw("AVG(CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.duration_sec')) AS UNSIGNED)) as avg_sec")
            ->toBase()
            ->first();
        $avgTimeOnPageSec = (int) round((float) ($durationRow->avg_sec ?? 0));

        // 3. Dispositivos (agrupado por device_type; fallback em user_agent só quando device_type estiver vazio)
        $devices = ['mobile' => 0, 'desktop' => 0, 'tablet' => 0];
        $deviceRows = (clone $viewsQuery)
            ->whereNotNull('device_type')
            ->where('device_type', '!=', '')
            ->select('device_type', DB::raw('COUNT(*) as total'))
            ->groupBy('device_type')
            ->toBase()
            ->get();

        foreach ($deviceRows as $row) {
            $type = $this->classifyDevice(null, $row->device_type);
            if (!isset($devices[$type])) {
                $type = 'desktop';
            }
            $devices[$type] += (int) $row->total;
        }

        $fallbackDeviceRows = (clone $viewsQuery)
            ->where(function ($q) {
                $q->whereNull('device_type')->orWhere('device_type', '');
            })
            ->whereNotNull('user_agent')
            ->where('user_agent', '!=', '')
            ->select('user_agent', DB::raw('COUNT(*) as total'))
            ->groupBy('user_agent')
            ->toBase()
            ->get();

        foreach ($fallbackDeviceRows as $row) {
            $type = $this->classifyDevice($row->user_agent, null);
            if (!isset($devices[$type])) {
                $type = 'desktop';
            }
            $devices[$type] += (int) $row->total;
        }

        // 4. Canais de aquisição (agrupados)
        $host = $request->getHost();
        $rootDomain = preg_replace('/^(www\.|api-app\.|api-|app\.|staging\.|cursos\.)/i', '', $host);

        $channelTotals = [];
        $channelRows = (clone $viewsQuery)
            ->select('referrer', 'utm_source', DB::raw('COUNT(*) as total'))
            ->groupBy('referrer', 'utm_source')
            ->toBase()
            ->get();

        foreach ($channelRows as $row) {
            $channel = $this->classifyChannel($row->referrer, $row->utm_source, $rootDomain);
            $channelTotals[$channel] = ($channelTotals[$channel] ?? 0) + (int) $row->total;
        }
        arsort($channelTotals);
        $channels = collect(array_slice($channelTotals, 0, 8, true))
            ->map(fn ($total, $channel) => [
                'channel' => (string) $channel,
                'total' => (int) $total,
            ])
            ->values();

        // 5. Campanhas UTM
        $utmCampaigns = (clone $baseQuery)
            ->where(function ($q) {
                $q->where(function ($sub) {
                    $sub->whereNotNull('utm_source')->where('utm_source', '!=', '');
                })->orWhere(function ($sub) {
                    $sub->whereNotNull('utm_campaign')->where('utm_campaign', '!=', '');
                });
            })
            ->select('utm_source', 'utm_medium', 'utm_campaign', DB::raw('COUNT(*) as total'))
            ->groupBy('utm_source', 'utm_medium', 'utm_campaign')
            ->orderByDesc('total')
            ->limit(8)
            ->toBase()
            ->get()
            ->map(fn ($row) => [
                'utm_source' => $row->utm_source ?: '(direto)',
                'utm_medium' => $row->utm_medium ?: '-',
                'utm_campaign' => $row->utm_campaign ?: '(sem campanha)',
                'total' => (int) $row->total,
            ])
            ->values();

        // 6. Páginas mais visitadas (compatível com page_path novo e url legada)
        $pathTotals = [];
        $pathRows = (clone $viewsQuery)
            ->selectRaw("COALESCE(NULLIF(page_path, ''), url) as raw_path, COUNT(*) as total")
            ->whereRaw("COALESCE(NULLIF(page_path, ''), url) IS NOT NULL")
            ->groupByRaw("COALESCE(NULLIF(page_path, ''), url)")
            ->orderByDesc('total')
            ->limit(40)
            ->toBase()
            ->get();

        foreach ($pathRows as $row) {
            $normalized = $this->extractPathFromUrl((string) $row->raw_path) ?: (string) $row->raw_path;
            $normalized = strtok($normalized, '?') ?: '/';
            $pathTotals[$normalized] = ($pathTotals[$normalized] ?? 0) + (int) $row->total;
        }
        arsort($pathTotals);
        $topPages = collect(array_slice($pathTotals, 0, 10, true))
            ->map(fn ($total, $path) => [
                'page_path' => (string) $path,
                'total' => (int) $total,
            ])
            ->values();

        // 7. Cursos mais acessados (sem N+1)
        $topCourseRows = (clone $viewsQuery)
            ->where('resource_type', 'like', '%Curso')
            ->select('resource_id', DB::raw('count(*) as total'))
            ->groupBy('resource_id')
            ->orderByDesc('total')
            ->limit(5)
            ->toBase()
            ->get();

        $courseIds = $topCourseRows->pluck('resource_id')->filter()->values()->all();
        $coursesMap = !empty($courseIds)
            ? Curso::whereIn('id', $courseIds)->get(['id', 'titulo', 'nome'])->keyBy('id')
            : collect();

        $topCourses = $topCourseRows
            ->map(function ($item) use ($coursesMap) {
                $course = $coursesMap->get($item->resource_id);
                return [
                    'id' => $item->resource_id,
                    'title' => $course ? ($course->titulo ?? $course->nome) : 'Curso #' . $item->resource_id,
                    'views' => (int) $item->total,
                ];
            })
            ->values();

        // 8. Atividades mais vistas (sem N+1)
        $topActivityRows = (clone $viewsQuery)
            ->where('resource_type', 'like', '%Activity')
            ->select('resource_id', DB::raw('count(*) as total'))
            ->groupBy('resource_id')
            ->orderByDesc('total')
            ->limit(5)
            ->toBase()
            ->get();

        $activityIds = $topActivityRows->pluck('resource_id')->filter()->values()->all();
        $activitiesMap = !empty($activityIds)
            ? Activity::whereIn('ID', $activityIds)->get(['ID', 'post_title', 'post_mime_type', 'config'])->keyBy('ID')
            : collect();

        $topActivities = $topActivityRows
            ->map(function ($item) use ($activitiesMap) {
                $activity = $activitiesMap->get($item->resource_id);
                return [
                    'id' => $item->resource_id,
                    'title' => $activity ? ($activity->post_title ?? 'Atividade Sem Título') : 'Atividade #' . $item->resource_id,
                    'type' => $activity ? ($activity->post_mime_type ?? data_get($activity->config, 'type_activities', 'unknown')) : 'unknown',
                    'views' => (int) $item->total,
                ];
            })
            ->values();

        // 9. Gráfico de visualizações por dia no fuso America/Sao_Paulo (preenchendo todos os dias com 0)
        $rawChart = (clone $viewsQuery)
            ->select(DB::raw('DATE(DATE_SUB(created_at, INTERVAL 3 HOUR)) as date'), DB::raw('count(*) as count'))
            ->groupBy(DB::raw('DATE(DATE_SUB(created_at, INTERVAL 3 HOUR))'))
            ->orderBy('date')
            ->pluck('count', 'date');

        $viewsByDay = [];
        $cursor = $startLocal->copy();
        while ($cursor->lte($endLocal)) {
            $dateStr = $cursor->toDateString();
            $viewsByDay[] = [
                'date' => $dateStr,
                'count' => (int) ($rawChart[$dateStr] ?? 0),
            ];
            $cursor->addDay();
        }

        // 10. Últimos acessos dos usuários autenticados no período (convertidos para America/Sao_Paulo)
        $usersAccess = (clone $viewsQuery)
            ->select('user_id', DB::raw('MAX(created_at) as last_access'), DB::raw('COUNT(*) as access_count'))
            ->whereNotNull('user_id')
            ->where('user_id', '!=', '')
            ->groupBy('user_id')
            ->orderByDesc('last_access')
            ->limit(500)
            ->with('user:id,name,email')
            ->get()
            ->map(function ($item) use ($tz) {
                $lastAccessIso = $item->last_access
                    ? Carbon::parse($item->last_access, 'UTC')->setTimezone($tz)->toIso8601String()
                    : null;
                return [
                    'user_id' => $item->user_id,
                    'name' => $item->user ? $item->user->name : 'Usuário Removido',
                    'email' => $item->user ? $item->user->email : null,
                    'last_access' => $lastAccessIso,
                    'access_count' => (int) ($item->access_count ?? 0),
                ];
            })
            ->values();

        $payload = [
            'overview' => [
                'total_views' => $totalViews,
                'active_users' => $activeUsers,
                'unique_visitors' => $uniqueVisitors,
                'unique_sessions' => $uniqueSessions,
                'returning_visitors' => $returningVisitors,
                'new_visitors' => $newVisitors,
                'pages_per_session' => $pagesPerSession,
                'engaged_sessions' => $engagedSessions,
                'engagement_rate' => $engagementRate,
                'avg_time_on_page_sec' => $avgTimeOnPageSec,
            ],
            'traffic_split' => [
                'humans' => $humanViews,
                'bots' => $botViews,
                'bot_percent' => $botPercent,
            ],
            'devices' => $devices,
            'channels' => $channels,
            'utm_campaigns' => $utmCampaigns,
            'top_pages' => $topPages,
            'top_courses' => $topCourses,
            'top_activities' => $topActivities,
            'views_chart' => $viewsByDay,
            'users_access' => $usersAccess,
        ];

        try {
            Cache::put($cacheKey, $payload, 60);
        } catch (\Throwable $e) {
            // ignora falha de cache
        }

        return response()->json($payload);
    }

    /**
     * Exclui um evento de tracking.
     */
    public function destroy(int $id): JsonResponse
    {
        $event = TrackingEvent::find($id);
        if (!$event) {
            return response()->json(['message' => 'Evento não encontrado'], 404);
        }
        $event->delete();
        return response()->json(['message' => 'Evento removido com sucesso']);
    }

    private function isBotUserAgent(?string $userAgent): bool
    {
        if (!$userAgent || trim($userAgent) === '') {
            return true;
        }

        $ua = mb_strtolower($userAgent);
        foreach (self::BOT_UA_KEYWORDS as $keyword) {
            if (str_contains($ua, $keyword)) {
                return true;
            }
        }

        return false;
    }

    /**
     * Filtra tráfego de bots diretamente pela coluna indexada is_bot.
     */
    private function applyNonBotFilter($query)
    {
        return $query->where('is_bot', false);
    }

    private function classifyDevice(?string $userAgent, ?string $storedDevice = null): string
    {
        if ($storedDevice && in_array($storedDevice, ['mobile', 'tablet', 'desktop'], true)) {
            return $storedDevice;
        }

        if (!$userAgent || trim($userAgent) === '') {
            return 'desktop';
        }

        $ua = strtolower($userAgent);
        if (preg_match('/ipad|tablet|kindle|playbook|silk|android(?!.*mobile)/i', $ua)) {
            return 'tablet';
        }
        if (preg_match('/android.*mobile|iphone|ipod|blackberry|iemobile|opera mini|fban|fbav|mobile/i', $ua)) {
            return 'mobile';
        }

        return 'desktop';
    }

    private function classifyChannel(?string $referrer, ?string $utmSource, string $rootDomain): string
    {
        $cleanUtm = trim((string) $utmSource);
        $cleanRef = trim((string) $referrer);

        if ($cleanRef === '') {
            return $cleanUtm !== '' ? $cleanUtm : 'Direto';
        }

        $refHost = strtolower((string) parse_url($cleanRef, PHP_URL_HOST));
        $refHost = preg_replace('/^www\./', '', $refHost);

        if ($refHost === '' || ($rootDomain !== '' && str_contains($refHost, strtolower($rootDomain)))) {
            return $cleanUtm !== '' ? $cleanUtm : 'Direto';
        }

        if (str_contains($refHost, 'facebook.com') || str_contains($refHost, 'fb.com')) {
            return 'Facebook';
        }
        if (str_contains($refHost, 'instagram.com')) {
            return 'Instagram';
        }
        if (str_contains($refHost, 'google.')) {
            return 'Google (Orgânico)';
        }
        if (str_contains($refHost, 'bing.com')) {
            return 'Bing';
        }
        if (str_contains($refHost, 'whatsapp')) {
            return 'WhatsApp';
        }
        if (str_contains($refHost, 'youtube.com') || str_contains($refHost, 'youtu.be')) {
            return 'YouTube';
        }
        if ($refHost === 't.co' || str_contains($refHost, 'twitter.com') || $refHost === 'x.com') {
            return 'X / Twitter';
        }
        if (str_contains($refHost, 'linkedin.com')) {
            return 'LinkedIn';
        }

        return $refHost;
    }

    private function extractPathFromUrl(?string $url): ?string
    {
        if (!$url) {
            return null;
        }

        if (str_starts_with($url, '/')) {
            return $url;
        }

        $path = parse_url($url, PHP_URL_PATH);
        if (!$path) {
            return '/';
        }

        return $path;
    }
}
