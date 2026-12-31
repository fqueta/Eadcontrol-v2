<?php

namespace App\Http\Controllers\api;

use App\Http\Controllers\Controller;
use App\Models\Activity;
use App\Models\Curso;
use App\Models\DashboardMetric;
use App\Models\TrackingEvent;
use App\Models\User;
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
        $cacheStore = $this->dashboardCacheStore();

        if (!$forceFresh && $cacheStore !== null) {
            try {
                $cached = $cacheStore->get($cacheKey);
                if (is_array($cached)) {
                    return response()->json($cached);
                }
            } catch (\Throwable $e) {
                // segue sem cache se Redis falhar
            }
        }

        $tz = 'America/Sao_Paulo';
        $startLocal = Carbon::now($tz)->subDays($days - 1)->startOfDay();
        $endLocal = Carbon::now($tz)->endOfDay();
        $startDate = $startLocal->copy()->setTimezone('UTC')->toDateTimeString();

        $humanViews = 0;
        $botViews = 0;
        $activeUserSet = [];
        $uniqueVisitorSet = [];
        $uniqueSessionSet = [];
        $visitorSessions = [];
        $sessionViewCounts = [];
        $sessionEngagedFlag = [];
        $devices = ['mobile' => 0, 'desktop' => 0, 'tablet' => 0];
        $rawChannelTotals = [];
        $utmTotals = [];
        $rawPathTotals = [];
        $courseTotals = [];
        $activityTotals = [];
        $chartByDate = [];
        $hourDateCache = [];
        $userAccessMap = [];

        $rows = DB::table('tracking_events')
            ->where('created_at', '>=', $startDate)
            ->select([
                'event_type',
                'event_name',
                'is_bot',
                'user_id',
                'visitor_id',
                'session_id',
                'ip_address',
                'device_type',
                'referrer',
                'utm_source',
                'utm_medium',
                'utm_campaign',
                'page_path',
                'url',
                'resource_type',
                'resource_id',
                'created_at',
            ])
            ->cursor();

        foreach ($rows as $row) {
            $eventType = (string) ($row->event_type ?? '');
            $eventName = $row->event_name !== null ? (string) $row->event_name : null;
            $isBot = (int) ($row->is_bot ?? 0) === 1;
            $isPageView = $eventType === 'view' && ($eventName === null || $eventName === 'page_view');

            if ($isPageView) {
                if ($isBot) {
                    $botViews++;
                } else {
                    $humanViews++;
                }
            }

            if (!$includeBots && $isBot) {
                continue;
            }

            $uid = ($row->user_id !== null && $row->user_id !== '') ? (string) $row->user_id : null;
            $vid = ($row->visitor_id !== null && $row->visitor_id !== '') ? (string) $row->visitor_id : null;
            $sid = ($row->session_id !== null && $row->session_id !== '') ? (string) $row->session_id : null;
            $ip = ($row->ip_address !== null && $row->ip_address !== '') ? (string) $row->ip_address : null;
            $createdAt = (string) ($row->created_at ?? '');

            $visitorKey = $vid ?? $uid ?? $ip;
            $sessionKey = $sid ?? (($uid ?? $ip ?? 'anon') . '-' . substr($createdAt, 0, 10));

            // Engajamento ($baseQuery)
            if ($eventType === 'view') {
                $sessionViewCounts[$sessionKey] = ($sessionViewCounts[$sessionKey] ?? 0) + 1;
            }
            if ($eventName === 'user_engagement' || $eventName === 'page_engagement') {
                $sessionEngagedFlag[$sessionKey] = true;
            }

            // Campanhas UTM ($baseQuery)
            $utmSource = ($row->utm_source !== null && $row->utm_source !== '') ? (string) $row->utm_source : '';
            $utmCampaign = ($row->utm_campaign !== null && $row->utm_campaign !== '') ? (string) $row->utm_campaign : '';
            if ($utmSource !== '' || $utmCampaign !== '') {
                $utmMedium = ($row->utm_medium !== null && $row->utm_medium !== '') ? (string) $row->utm_medium : '';
                $utmKey = $utmSource . "\0" . $utmMedium . "\0" . $utmCampaign;
                $utmTotals[$utmKey] = ($utmTotals[$utmKey] ?? 0) + 1;
            }

            if (!$isPageView) {
                continue;
            }

            // KPIs de pageView
            if ($uid !== null) {
                $activeUserSet[$uid] = true;
                if (!isset($userAccessMap[$uid])) {
                    $userAccessMap[$uid] = ['last' => $createdAt, 'count' => 1];
                } else {
                    $userAccessMap[$uid]['count']++;
                    if ($createdAt > $userAccessMap[$uid]['last']) {
                        $userAccessMap[$uid]['last'] = $createdAt;
                    }
                }
            }
            if ($visitorKey !== null) {
                $uniqueVisitorSet[$visitorKey] = true;
                $visitorSessions[$visitorKey][$sessionKey] = true;
            }
            $uniqueSessionSet[$sessionKey] = true;

            // Dispositivos
            $dev = ($row->device_type !== null && $row->device_type !== '') ? (string) $row->device_type : null;
            if ($dev !== null) {
                $type = $this->classifyDevice(null, $dev);
                if (!isset($devices[$type])) {
                    $type = 'desktop';
                }
                $devices[$type]++;
            }

            // Canais (agrupamento bruto antes de parse_url)
            $refRaw = (string) ($row->referrer ?? '');
            $chKey = $refRaw . "\0" . $utmSource;
            $rawChannelTotals[$chKey] = ($rawChannelTotals[$chKey] ?? 0) + 1;

            // Páginas mais visitadas (agrupamento bruto antes de parse_url)
            $rawPath = ($row->page_path !== null && $row->page_path !== '')
                ? (string) $row->page_path
                : (($row->url !== null && $row->url !== '') ? (string) $row->url : '');
            if ($rawPath !== '') {
                $rawPathTotals[$rawPath] = ($rawPathTotals[$rawPath] ?? 0) + 1;
            }

            // Cursos / Atividades
            $resType = (string) ($row->resource_type ?? '');
            $resId = $row->resource_id;
            if ($resId !== null && $resId !== '' && $resType !== '') {
                if (str_ends_with($resType, 'Curso')) {
                    $courseTotals[$resId] = ($courseTotals[$resId] ?? 0) + 1;
                } elseif (str_ends_with($resType, 'Activity')) {
                    $activityTotals[$resId] = ($activityTotals[$resId] ?? 0) + 1;
                }
            }

            // Gráfico diário no fuso America/Sao_Paulo (memoizado por prefixo de hora UTC)
            if (strlen($createdAt) >= 13) {
                $hourPrefix = substr($createdAt, 0, 13);
                if (!isset($hourDateCache[$hourPrefix])) {
                    $hourDateCache[$hourPrefix] = Carbon::createFromFormat('Y-m-d H', $hourPrefix, 'UTC')
                        ->setTimezone($tz)
                        ->toDateString();
                }
                $localDate = $hourDateCache[$hourPrefix];
                $chartByDate[$localDate] = ($chartByDate[$localDate] ?? 0) + 1;
            }
        }

        $totalPeriodViews = $humanViews + $botViews;
        $botPercent = $totalPeriodViews > 0 ? round(($botViews / $totalPeriodViews) * 100, 1) : 0.0;
        $totalViews = $includeBots ? $totalPeriodViews : $humanViews;
        $activeUsers = count($activeUserSet);
        $uniqueVisitors = count($uniqueVisitorSet);
        $uniqueSessions = count($uniqueSessionSet);
        $pagesPerSession = $uniqueSessions > 0 ? round($totalViews / $uniqueSessions, 2) : 0.0;

        $returningVisitors = 0;
        foreach ($visitorSessions as $sessions) {
            if (count($sessions) > 1) {
                $returningVisitors++;
            }
        }
        $newVisitors = max(0, $uniqueVisitors - $returningVisitors);

        $engagedSessions = 0;
        $allSessionKeys = $sessionViewCounts + $sessionEngagedFlag;
        foreach ($allSessionKeys as $sKey => $_) {
            if (($sessionViewCounts[$sKey] ?? 0) >= 2 || isset($sessionEngagedFlag[$sKey])) {
                $engagedSessions++;
            }
        }
        $engagementRate = $uniqueSessions > 0 ? round(($engagedSessions / $uniqueSessions) * 100, 1) : 0.0;

        // Query curta 1: duração média de engajamento (apenas eventos de engajamento)
        $durationQuery = DB::table('tracking_events')
            ->where('created_at', '>=', $startDate)
            ->whereIn('event_name', ['page_engagement', 'user_engagement'])
            ->whereNotNull('metadata');
        if (!$includeBots) {
            $this->applyNonBotFilter($durationQuery);
        }
        $durationRow = $durationQuery
            ->selectRaw("AVG(CAST(JSON_UNQUOTE(JSON_EXTRACT(metadata, '$.duration_sec')) AS UNSIGNED)) as avg_sec")
            ->first();
        $avgTimeOnPageSec = (int) round((float) ($durationRow->avg_sec ?? 0));

        // Canais agrupados (parse_url somente nos pares únicos)
        $host = $request->getHost();
        $rootDomain = preg_replace('/^(www\.|api-app\.|api-|app\.|staging\.|cursos\.)/i', '', $host);
        $channelTotals = [];
        foreach ($rawChannelTotals as $chKey => $cnt) {
            [$refRaw, $utmRaw] = explode("\0", $chKey, 2);
            $channel = $this->classifyChannel($refRaw !== '' ? $refRaw : null, $utmRaw !== '' ? $utmRaw : null, $rootDomain);
            $channelTotals[$channel] = ($channelTotals[$channel] ?? 0) + $cnt;
        }
        arsort($channelTotals);
        $channels = collect(array_slice($channelTotals, 0, 8, true))
            ->map(fn ($total, $channel) => [
                'channel' => (string) $channel,
                'total' => (int) $total,
            ])
            ->values();

        // Campanhas UTM (top 8)
        arsort($utmTotals);
        $utmCampaigns = collect(array_slice($utmTotals, 0, 8, true))
            ->map(function ($total, $utmKey) {
                [$src, $med, $cmp] = explode("\0", $utmKey, 3);
                return [
                    'utm_source' => $src !== '' ? $src : '(direto)',
                    'utm_medium' => $med !== '' ? $med : '-',
                    'utm_campaign' => $cmp !== '' ? $cmp : '(sem campanha)',
                    'total' => (int) $total,
                ];
            })
            ->values();

        // Páginas mais visitadas (top 40 brutos -> normaliza -> top 10)
        arsort($rawPathTotals);
        $pathTotals = [];
        foreach (array_slice($rawPathTotals, 0, 40, true) as $rawPath => $cnt) {
            $normalized = $this->extractPathFromUrl((string) $rawPath) ?: (string) $rawPath;
            $normalized = strtok($normalized, '?') ?: '/';
            $pathTotals[$normalized] = ($pathTotals[$normalized] ?? 0) + $cnt;
        }
        arsort($pathTotals);
        $topPages = collect(array_slice($pathTotals, 0, 10, true))
            ->map(fn ($total, $path) => [
                'page_path' => (string) $path,
                'total' => (int) $total,
            ])
            ->values();

        // Query curta 2: Cursos mais acessados (top 5, sem N+1)
        arsort($courseTotals);
        $topCourseSlice = array_slice($courseTotals, 0, 5, true);
        $courseIds = array_keys($topCourseSlice);
        $coursesMap = !empty($courseIds)
            ? Curso::whereIn('id', $courseIds)->get(['id', 'titulo', 'nome'])->keyBy('id')
            : collect();

        $topCourses = collect($topCourseSlice)
            ->map(function ($total, $courseId) use ($coursesMap) {
                $course = $coursesMap->get($courseId);
                return [
                    'id' => is_numeric($courseId) ? (int) $courseId : $courseId,
                    'title' => $course ? ($course->titulo ?? $course->nome) : 'Curso #' . $courseId,
                    'views' => (int) $total,
                ];
            })
            ->values();

        // Query curta 3: Atividades mais vistas (top 5, sem N+1)
        arsort($activityTotals);
        $topActivitySlice = array_slice($activityTotals, 0, 5, true);
        $activityIds = array_keys($topActivitySlice);
        $activitiesMap = !empty($activityIds)
            ? Activity::whereIn('ID', $activityIds)->get(['ID', 'post_title', 'post_mime_type', 'config'])->keyBy('ID')
            : collect();

        $topActivities = collect($topActivitySlice)
            ->map(function ($total, $activityId) use ($activitiesMap) {
                $activity = $activitiesMap->get($activityId);
                return [
                    'id' => is_numeric($activityId) ? (int) $activityId : $activityId,
                    'title' => $activity ? ($activity->post_title ?? 'Atividade Sem Título') : 'Atividade #' . $activityId,
                    'type' => $activity ? ($activity->post_mime_type ?? data_get($activity->config, 'type_activities', 'unknown')) : 'unknown',
                    'views' => (int) $total,
                ];
            })
            ->values();

        // Série diária preenchida com 0 para todos os dias no fuso America/Sao_Paulo
        $viewsByDay = [];
        $cursor = $startLocal->copy();
        while ($cursor->lte($endLocal)) {
            $dateStr = $cursor->toDateString();
            $viewsByDay[] = [
                'date' => $dateStr,
                'count' => (int) ($chartByDate[$dateStr] ?? 0),
            ];
            $cursor->addDay();
        }

        // Query curta 4: Últimos acessos dos usuários autenticados (top 500)
        uasort($userAccessMap, fn ($a, $b) => strcmp($b['last'], $a['last']));
        $topUsersSlice = array_slice($userAccessMap, 0, 500, true);
        $topUserIds = array_keys($topUsersSlice);
        $usersMap = !empty($topUserIds)
            ? User::whereIn('id', $topUserIds)->get(['id', 'name', 'email'])->keyBy('id')
            : collect();

        $usersAccess = collect($topUsersSlice)
            ->map(function ($info, $userId) use ($usersMap, $tz) {
                $user = $usersMap->get($userId);
                $lastAccessIso = $info['last'] !== ''
                    ? Carbon::parse($info['last'], 'UTC')->setTimezone($tz)->toIso8601String()
                    : null;
                return [
                    'user_id' => (string) $userId,
                    'name' => $user ? $user->name : 'Usuário Removido',
                    'email' => $user ? $user->email : null,
                    'last_access' => $lastAccessIso,
                    'access_count' => (int) $info['count'],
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

        if ($cacheStore !== null) {
            try {
                $cacheStore->put($cacheKey, $payload, 120);
            } catch (\Throwable $e) {
                // ignora falha de escrita no cache
            }
        }

        return response()->json($payload);
    }

    /**
     * Retorna o store Redis para o cache do dashboard (evita erro de tags no driver database).
     */
    private function dashboardCacheStore()
    {
        try {
            return Cache::store('redis');
        } catch (\Throwable $e) {
            return null;
        }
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
