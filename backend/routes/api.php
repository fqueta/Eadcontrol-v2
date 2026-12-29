<?php

declare(strict_types=1);

use App\Http\Controllers\api\AuthController;
use App\Http\Controllers\api\ClientController;
use App\Http\Controllers\api\MenuPermissionController;
use App\Http\Controllers\api\OptionController;
use App\Http\Controllers\api\PermissionController;
use App\Http\Controllers\api\PostController;
use App\Http\Controllers\api\AircraftController;
use App\Http\Controllers\api\CategoryController;
use App\Http\Controllers\api\FinancialCategoryController;
use App\Http\Controllers\api\WebhookController;
use App\Http\Controllers\api\MetricasController;
use App\Http\Controllers\api\TrackingEventController;
use App\Http\Controllers\api\DashboardMetricController;
use App\Http\Controllers\api\DashboardChartController;
use App\Http\Controllers\api\StageController;
use App\Http\Controllers\api\ProductUnitController;
use App\Http\Controllers\api\ProductController;
use App\Http\Controllers\api\ServiceController;
use App\Http\Controllers\api\ServiceUnitController;
use App\Http\Controllers\api\SituacaoMatriculaController;
use App\Http\Controllers\api\ServiceOrderController;
use App\Http\Controllers\api\RegisterController;
use App\Http\Controllers\api\ModuleController;
use App\Http\Controllers\api\PageController;
use App\Http\Controllers\api\ContentTypeController;
use App\Http\Controllers\api\ActivityController;
use App\Http\Controllers\api\CertificatesController;
use App\Http\Controllers\api\FileStorageController;
use App\Http\Controllers\api\CursoController;
use App\Http\Controllers\Auth\PasswordResetLinkController;
use App\Http\Controllers\Auth\RegisteredUserController;
use App\Http\Controllers\EmailController;
use App\Http\Controllers\MenuController;
use App\Http\Controllers\TesteController;
use Illuminate\Support\Facades\Route;
use Stancl\Tenancy\Middleware\InitializeTenancyByDomain;
use Stancl\Tenancy\Middleware\PreventAccessFromCentralDomains;
use App\Http\Controllers\Api\PermissionMenuController;
use App\Http\Controllers\api\UserController;
use App\Http\Controllers\api\LiveSessionController;

/*
|--------------------------------------------------------------------------
| API Routes
|--------------------------------------------------------------------------
|
| Here is where you can register API routes for your application. These
| routes are loaded by the RouteServiceProvider within a group which
| is assigned the "api" middleware group. Enjoy building your API!
|
*/

Route::name('api.')->prefix('v1')->middleware([
    'api',
    // 'auth:sanctum',
    InitializeTenancyByDomain::class,
    PreventAccessFromCentralDomains::class,
    'tenant.headers',
])->group(function () {
    /**
     * Handle CORS preflight requests for any API path.
     * EN: Catch-all OPTIONS route to return 204 for CORS preflight.
     */
    Route::options('/{any}', function () {
        return response()->noContent(204);
    })->where('any', '.*');

    Route::post('impersonate-user/{id}', [UserController::class, 'impersonate'])
        ->middleware(['auth:sanctum','auth.active'])
        ->name('users.impersonate');

    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:auth-login')
        ->name('login');
    Route::post('user/validate-token', [UserController::class, 'validateToken'])
        ->middleware('throttle:auth-validate-token')
        ->name('user.validate-token.post');
    Route::get('user/validate-token/{token}', [UserController::class, 'validateToken'])
        ->middleware('throttle:auth-validate-token')
        ->name('user.validate-token');

    // Mapeamento para configuração do reCAPTCHA
    Route::get('auth/recaptcha-config', [AuthController::class, 'recaptchaConfig'])
        ->name('auth.recaptcha-config');

    Route::get('register', [RegisteredUserController::class, 'create'])
        ->name('register');
    Route::post('register', [RegisterController::class, 'store'])
        ->middleware('throttle:auth-register');
    Route::get('forgot-password', [PasswordResetLinkController::class, 'create'])
        ->name('password.request');

    Route::post('forgot-password', [PasswordResetLinkController::class, 'store'])
        ->middleware('throttle:auth-password')
        ->name('password.email');
    // Reset de senha via API (POST)
    // EN: Password reset endpoint for API clients (expects JSON)
    Route::post('reset-password', [\App\Http\Controllers\Auth\NewPasswordController::class, 'store'])
        ->middleware('throttle:auth-password')
        ->name('password.store');
    // Rotas de Checkout Público
    Route::get('public/checkout/course/{id}', [\App\Http\Controllers\api\CheckoutController::class, 'getCourse'])->name('public.checkout.course');
    Route::post('public/checkout/pay', [\App\Http\Controllers\api\CheckoutController::class, 'process'])->name('public.checkout.pay');
    Route::post('public/checkout/check-user', [\App\Http\Controllers\api\CheckoutController::class, 'checkUser'])->name('public.checkout.checkUser');
    Route::post('public/checkout/apply-coupon', [\App\Http\Controllers\api\CheckoutController::class, 'applyCoupon'])->name('public.checkout.apply-coupon');

    Route::get('pages/public/{slug}', [PageController::class, 'publicShowBySlug'])->name('pages.public.show');
    
    // Rota de teste para API
    Route::get('/teste', [TesteController::class,'index'])->name('teste.index');

    // Envio de e-mail de boas-vindas (público)
    // EN: Public endpoint to send welcome email via Brevo channel
    Route::post('emails/welcome', [EmailController::class, 'sendWelcome'])
        ->middleware('throttle:public-welcome-email')
        ->name('emails.welcome');
    

    
    Route::middleware(['auth:sanctum','auth.active'])->group(function () {
        Route::post('users/import', [\App\Http\Controllers\api\UserImportController::class, 'import'])->name('users.import');
        Route::get('user',[UserController::class,'perfil'])->name('perfil.user');
        Route::get('user/can',[UserController::class,'can_access'])->name('perfil.can');
        Route::post('/logout',[AuthController::class,'logout'])->name('logout');
        Route::get('users/trash', [UserController::class, 'trash'])->name('users.trash');
        Route::put('users/{id}/restore', [UserController::class, 'restore'])->name('users.restore');
        Route::delete('users/{id}/force', [UserController::class, 'forceDelete'])->name('users.forceDelete');
        Route::apiResource('users', UserController::class,['parameters' => [
            'users' => 'id'
        ]]);
        Route::apiResource('clients', ClientController::class,['parameters' => [
            'clients' => 'id'
        ]]);
        Route::get('clients/{id}/logs', [ClientController::class, 'logs'])->name('clients.logs');
        Route::post('clients/{id}/promote', [ClientController::class, 'promote'])->name('clients.promote');
        Route::get('clients/trash', [ClientController::class, 'trash'])->name('clients.trash');
        Route::put('clients/{id}/restore', [ClientController::class, 'restore'])->name('clients.restore');
        Route::delete('clients/{id}/force', [ClientController::class, 'forceDelete'])->name('clients.forceDelete');

        

        // Rotas para posts
        Route::apiResource('posts', PostController::class,['parameters' => [
            'posts' => 'id'
        ]]);
        Route::get('posts/trash', [PostController::class, 'trash'])->name('posts.trash');
        Route::put('posts/{id}/restore', [PostController::class, 'restore'])->name('posts.restore');
        Route::delete('posts/{id}/force', [PostController::class, 'forceDelete'])->name('posts.forceDelete');

        // Rotas para modules
        Route::apiResource('modules', ModuleController::class, ['parameters' => [
            'modules' => 'id'
        ]]);
        Route::get('modules/trash', [ModuleController::class, 'trash'])->name('modules.trash');
        Route::put('modules/{id}/restore', [ModuleController::class, 'restore'])->name('modules.restore');
        Route::delete('modules/{id}/force', [ModuleController::class, 'forceDelete'])->name('modules.forceDelete');
        // Aplicar template de atividades em um módulo específico
        Route::post('modules/{id}/apply-template', [CursoController::class, 'applyModuleTemplate'])->name('modules.apply-template');

        // Rotas para activities
        Route::apiResource('activities', ActivityController::class, ['parameters' => [
            'activities' => 'id'
        ]]);
        Route::get('activities/trash', [ActivityController::class, 'trash'])->name('activities.trash');
        Route::put('activities/{id}/restore', [ActivityController::class, 'restore'])->name('activities.restore');
        Route::delete('activities/{id}/force', [ActivityController::class, 'forceDelete'])->name('activities.forceDelete');

        // Rotas para file-storage (uploads em posts com post_type=file_storage)
        Route::apiResource('file-storage', FileStorageController::class, ['parameters' => [
            'file-storage' => 'id'
        ]]);
        Route::get('file-storage/trash', [FileStorageController::class, 'trash'])->name('file-storage.trash');
        Route::put('file-storage/{id}/restore', [FileStorageController::class, 'restore'])->name('file-storage.restore');
        Route::delete('file-storage/{id}/force', [FileStorageController::class, 'forceDelete'])->name('file-storage.forceDelete');
        Route::get('file-storage/{id}/download', [FileStorageController::class, 'download'])->name('file-storage.download');

        // Rotas para aircraft
        Route::apiResource('aircraft', AircraftController::class,['parameters' => [
            'aircraft' => 'id'
        ]]);
        Route::get('aircraft/trash', [AircraftController::class, 'trash'])->name('aircraft.trash');
        Route::put('aircraft/{id}/restore', [AircraftController::class, 'restore'])->name('aircraft.restore');
        Route::delete('aircraft/{id}/force', [AircraftController::class, 'forceDelete'])->name('aircraft.forceDelete');

        // Rotas para categories
        Route::apiResource('categories', CategoryController::class,['parameters' => [
            'categories' => 'id'
        ]]);
        Route::get('categories/trash', [CategoryController::class, 'trash'])->name('categories.trash');
        Route::put('categories/{id}/restore', [CategoryController::class, 'restore'])->name('categories.restore');
        Route::delete('categories/{id}/force', [CategoryController::class, 'forceDelete'])->name('categories.forceDelete');
        Route::get('categories/tree', [CategoryController::class, 'tree'])->name('categories.tree');
        Route::get('service-categories', [CategoryController::class, 'indexServiceCategories'])->name('service-categories');
        /**Rota para o cadasto de produto */
        Route::get('product-categories', [CategoryController::class, 'index'])->name('product-categories');

        // Rotas para financial/categories
        Route::apiResource('financial/categories', FinancialCategoryController::class,[
            'parameters' => ['categories' => 'id'],
            'names' => [
                'index' => 'financial.categories.index',
                'store' => 'financial.categories.store',
                'show' => 'financial.categories.show',
                'update' => 'financial.categories.update',
                'destroy' => 'financial.categories.destroy'
            ]
        ]);
        Route::get('financial/categories/trash', [FinancialCategoryController::class, 'trash'])->name('financial.categories.trash');
        Route::put('financial/categories/{id}/restore', [FinancialCategoryController::class, 'restore'])->name('financial.categories.restore');
        Route::delete('financial/categories/{id}/force', [FinancialCategoryController::class, 'forceDelete'])->name('financial.categories.forceDelete');

        // Rotas para product-units
        Route::apiResource('product-units', ProductUnitController::class,['parameters' => [
            'product-units' => 'id'
        ]]);
        Route::get('product-units/trash', [ProductUnitController::class, 'trash'])->name('product-units.trash');
        Route::put('product-units/{id}/restore', [ProductUnitController::class, 'restore'])->name('product-units.restore');
        Route::delete('product-units/{id}/force', [ProductUnitController::class, 'forceDelete'])->name('product-units.forceDelete');

        // Rotas para products
        Route::get('products/trash', [ProductController::class, 'trash'])->name('products.trash');
        Route::put('products/{id}/restore', [ProductController::class, 'restore'])->name('products.restore');
        Route::delete('products/{id}/force', [ProductController::class, 'forceDelete'])->name('products.forceDelete');
        Route::apiResource('products', ProductController::class,['parameters' => [
            'products' => 'id'
        ]]);

        // Rotas para services
        Route::apiResource('services', ServiceController::class,['parameters' => [
            'services' => 'id'
        ]]);
        Route::get('services/trash', [ServiceController::class, 'trash'])->name('services.trash');
        Route::put('services/{id}/restore', [ServiceController::class, 'restore'])->name('services.restore');
        Route::delete('services/{id}/force', [ServiceController::class, 'forceDelete'])->name('services.forceDelete');

        // Rotas para pages
        Route::apiResource('pages', PageController::class,['parameters' => [
            'pages' => 'id'
        ]]);
        Route::get('pages/trash', [PageController::class, 'trash'])->name('pages.trash');
        Route::put('pages/{id}/restore', [PageController::class, 'restore'])->name('pages.restore');
        Route::delete('pages/{id}/force', [PageController::class, 'forceDelete'])->name('pages.forceDelete');

        // Rotas para content-types (posts: tipo_conteudo)
        Route::apiResource('content-types', ContentTypeController::class,['parameters' => [
            'content-types' => 'id'
        ]]);
        Route::get('content-types/trash', [ContentTypeController::class, 'trash'])->name('content-types.trash');
        Route::put('content-types/{id}/restore', [ContentTypeController::class, 'restore'])->name('content-types.restore');
        Route::delete('content-types/{id}/force', [ContentTypeController::class, 'forceDelete'])->name('content-types.forceDelete');

         // Rotas para service-units
         Route::apiResource('service-units', ServiceUnitController::class,['parameters' => [
             'service-units' => 'id'
         ]]);
         Route::get('service-units/trash', [ServiceUnitController::class, 'trash'])->name('service-units.trash');
         Route::put('service-units/{id}/restore', [ServiceUnitController::class, 'restore'])->name('service-units.restore');
         Route::delete('service-units/{id}/force', [ServiceUnitController::class, 'forceDelete'])->name('service-units.forceDelete');

         // Rotas para service-orders
         Route::apiResource('service-orders', ServiceOrderController::class,['parameters' => [
             'service-orders' => 'id'
         ]]);
         Route::get('service-orders/trash', [ServiceOrderController::class, 'trash'])->name('service-orders.trash');
         Route::put('service-orders/{id}/restore', [ServiceOrderController::class, 'restore'])->name('service-orders.restore');
         Route::put('service-orders/{id}/status ', [ServiceOrderController::class, 'updateStatus'])->name('service-orders.update-status');
         Route::delete('service-orders/{id}/force', [ServiceOrderController::class, 'forceDelete'])->name('service-orders.forceDelete');

         // Rotas para dashboard-metrics
        Route::apiResource('dashboard-metrics', MetricasController::class,['parameters' => [
            'dashboard-metrics' => 'id'
        ]]);
        Route::post('dashboard-metrics/import-aeroclube', [MetricasController::class, 'importFromAeroclube'])->name('dashboard-metrics.import-aeroclube');

        // Route::apiResource('clients', ClientController::class,['parameters' => [
        //     'clients' => 'id'
        // ]]);

        Route::get('metrics/filter', [MetricasController::class, 'filter']);
        Route::apiResource('metrics', MetricasController::class,['parameters' => [
            'metrics' => 'id'
        ]]);

        // Rotas para tracking events
        Route::get('tracking/dashboard', [TrackingEventController::class, 'dashboardStats'])->name('tracking.dashboard');
        Route::apiResource('tracking', TrackingEventController::class,['parameters' => [
            'tracking' => 'id'
        ]])->only(['index', 'store', 'destroy']);
        // Rotas para matriculas
        // trash e bulk devem vir ANTES do apiResource para evitar captura por {id}
        Route::get('matriculas/trash', [\App\Http\Controllers\api\MatriculaController::class, 'trash'])->name('matriculas.trash');
        Route::post('matriculas/bulk-access-validity', [\App\Http\Controllers\api\MatriculaController::class, 'bulkUpdateAccessValidity'])->name('matriculas.bulk-access-validity');
        Route::apiResource('matriculas', \App\Http\Controllers\api\MatriculaController::class, ['parameters' => [
            'matriculas' => 'id'
        ]]);
        Route::put('matriculas/{id}/restore', [\App\Http\Controllers\api\MatriculaController::class, 'restore'])->name('matriculas.restore');
        Route::delete('matriculas/{id}/force', [\App\Http\Controllers\api\MatriculaController::class, 'forceDelete'])->name('matriculas.forceDelete');
        Route::post('matriculas/{id}/gerar-cobranca-matricula', [\App\Http\Controllers\api\MatriculaController::class, 'gerarCobrancaMatricula']);
        Route::post('matriculas/{id}/sync-invoices', [\App\Http\Controllers\api\MatriculaController::class, 'syncInvoices'])->name('matriculas.syncInvoices');
        Route::get('matriculas/{id}/stage-logs', [\App\Http\Controllers\api\MatriculaController::class, 'stageLogs'])->name('matriculas.stageLogs');

        // Rotas para sessões ao vivo (agenda de aulas)
        // EN: Live session scheduling routes (class calendar)
        Route::get('live-sessions/reports/attendance', [LiveSessionController::class, 'attendanceReport'])->name('live-sessions.attendanceReport');
        Route::post('live-sessions/clone', [LiveSessionController::class, 'clone'])->name('live-sessions.clone');
        Route::put('live-sessions/{id}/absences', [LiveSessionController::class, 'syncAbsences'])->name('live-sessions.absences');
        Route::apiResource('live-sessions', LiveSessionController::class, ['parameters' => [
            'live-sessions' => 'id'
        ]]);
        // Rotas para situações de matrícula (posts: situacao_matricula)
        Route::apiResource('situacoes-matricula', SituacaoMatriculaController::class, ['parameters' => [
            'situacoes-matricula' => 'id'
        ]]);
        // Certificados - template (protegido)
        // EN: Certificate template endpoints (protected)
        Route::get('certificates/template', [CertificatesController::class, 'getTemplate'])->name('certificates.template.get');
        Route::put('certificates/template', [CertificatesController::class, 'saveTemplate'])->name('certificates.template.put');
        Route::get('certificates/template/{enrollmentId}', [CertificatesController::class, 'getTemplateForEnrollment'])->name('certificates.template.enrollment');
        Route::get('certificates/models', [CertificatesController::class, 'indexModels'])->name('certificates.models.index');
        Route::post('certificates/models', [CertificatesController::class, 'storeModel'])->name('certificates.models.store');
        Route::put('certificates/models/{id}', [CertificatesController::class, 'updateModel'])->name('certificates.models.update');
        Route::delete('certificates/models/{id}', [CertificatesController::class, 'destroyModel'])->name('certificates.models.destroy');
        Route::get('certificates/backgrounds', [CertificatesController::class, 'indexBackgrounds'])->name('certificates.backgrounds.index');
        Route::post('certificates/backgrounds', [CertificatesController::class, 'storeBackground'])->name('certificates.backgrounds.store');
        Route::delete('certificates/backgrounds/{id}', [CertificatesController::class, 'destroyBackground'])->name('certificates.backgrounds.destroy');
        Route::post('certificates/generate/{enrollmentId}', [CertificatesController::class, 'generatePdf'])->name('certificates.generate');
        Route::post('certificates/downloads/track', [CertificatesController::class, 'trackDownload'])->name('certificates.downloads.track');
        Route::get('certificates/downloads', [CertificatesController::class, 'downloadsReport'])->name('certificates.downloads.index');
        Route::get('certificates/downloads/enrollments', [CertificatesController::class, 'enrollmentsAudit'])->name('certificates.downloads.enrollments');
        Route::get('certificates/downloads/enrollment/{enrollmentId}', [CertificatesController::class, 'enrollmentDownloads'])->name('certificates.downloads.byEnrollment');
        Route::get('tracking-events', [TrackingEventController::class, 'index'])->name('tracking-events.index');
        // Rota aninhada para cadastro de etapas de um funil específico
        Route::post('funnels/{id}/stages', [StageController::class, 'storeForFunnel'])->name('funnels.stages.store');
        // Listar etapas de um funil específico, ordenadas por order
        Route::get('funnels/{id}/stages', [StageController::class, 'indexForFunnel'])->name('funnels.stages.index');
        
        /**
         * Dashboard charts (mocked data)
         * pt-BR: Endpoints para gráficos do Dashboard com dados mocados.
         * en-US: Endpoints for Dashboard charts with mocked data.
         */
        // Resumo único do dashboard (payload consolidado)
        Route::get('dashboard/summary', [DashboardChartController::class, 'summary'])
            ->name('dashboard.summary');
            
        // Rota para atualização de perfil
        Route::post('user/update-profile', [UserController::class, 'updateProfile'])->name('user.update-profile');

        Route::get('dashboard/charts/interested-monthly', [DashboardChartController::class, 'interestedMonthly'])
            ->name('dashboard.charts.interested-monthly');
        Route::get('dashboard/charts/enrolled-monthly', [DashboardChartController::class, 'enrolledMonthly'])
            ->name('dashboard.charts.enrolled-monthly');
        // rota flexível de filtros
        Route::get('menus', [MenuController::class, 'getMenus']);
        Route::apiResource('permissions', PermissionController::class,['parameters' => [
            'permissions' => 'id'
        ]]);
        Route::prefix('permissions')->group(function () {
            Route::get('{id}/menu-permissions', [MenuPermissionController::class, 'show'])->name('menu-permissions.show');
            Route::put('{id}/menu-permissions', [MenuPermissionController::class, 'updatePermissions'])->name('menu-permissions.update');
            // Route::post('{id}/menus', [PermissionMenuController::class, 'update']);
        });

    });
    // Rotas para tracking events
    Route::post('tracking/whatsapp-contact', [TrackingEventController::class, 'whatsappContact'])->name('tracking.whatsapp-contact');
    // Certificados - validação (pública)
    // EN: Certificate validation public endpoint
    Route::get('certificates/validate/{enrollmentId}/{hash}', [CertificatesController::class, 'validateCertificate'])->name('certificates.validate');
    Route::get('certificates/public/view/{enrollmentId}/{hash}', [CertificatesController::class, 'publicView'])->name('certificates.public.view');
    // Rotas para webhooks
    Route::any('webhook/{endp1}', [WebhookController::class, 'handleSingleEndpoint'])->name('webhook.single');
    Route::any('webhook/{endp1}/{endp2}', [WebhookController::class, 'handleDoubleEndpoint'])->name('webhook.double');
});

// Rota de teste sem middleware de tenancy (restrita a ambientes de desenvolvimento/teste)
Route::post('/v1/teste-json-simple', function(\Illuminate\Http\Request $request) {
    if (!app()->environment(['local', 'testing', 'dev'])) {
        return response()->json(['message' => 'Not found'], 404);
    }

    \Log::info('Teste JSON Simple - request->all():', $request->all());
    \Log::info('Teste JSON Simple - request->json()->all():', $request->json()->all() ?? []);
    \Log::info('Teste JSON Simple - request->getContent():', [$request->getContent()]);
    \Log::info('Teste JSON Simple - Content-Type:', [$request->header('Content-Type')]);
    
    // Tratar codificação UTF-8
    $rawContent = $request->getContent();
    $cleanContent = mb_convert_encoding($rawContent, 'UTF-8', 'UTF-8');
    
    return response()->json([
        'request_all' => $request->all(),
        'request_json' => $request->json()->all() ?? [],
        'raw_content' => $cleanContent,
        'content_type' => $request->header('Content-Type'),
        'encoding_fixed' => true
    ]);
});

// Rota para criar tenant em ambiente de desenvolvimento
Route::post('/v1/dev/create-tenant', function(\Illuminate\Http\Request $request) {
    // Verifica se é ambiente local ou dev
    if (!app()->environment(['local', 'testing', 'dev'])) {
        return response()->json(['message' => 'Not allowed in this environment'], 403);
    }

    $request->validate([
        'id' => 'required|string|unique:tenants,id',
        'domain' => 'required|string|unique:domains,domain',
    ]);

    try {
        $tenant = \App\Models\Tenant::create(['id' => $request->id]);
        $tenant->domains()->create(['domain' => $request->domain]);

        return response()->json([
            'message' => 'Tenant created successfully',
            'tenant' => $tenant,
            'domain' => $request->domain
        ], 201);
    } catch (\Exception $e) {
        return response()->json(['message' => 'Error creating tenant: ' . $e->getMessage()], 500);
    }
});

// ════════════════════════════════════════════════════════════════════════════
// SaaS Management Routes (Central Domain Only - permission_id=1)
// ════════════════════════════════════════════════════════════════════════════

Route::prefix('v1/saas')->middleware(['api', 'auth:sanctum', 'saas.admin'])->group(function () {
    // Dashboard
    Route::get('dashboard', [\App\Http\Controllers\api\SaasDashboardController::class, 'index'])
        ->name('saas.dashboard');

    // Plans CRUD
    Route::apiResource('plans', \App\Http\Controllers\api\SaasPlanController::class)
        ->names([
            'index' => 'saas.plans.index',
            'store' => 'saas.plans.store',
            'show' => 'saas.plans.show',
            'update' => 'saas.plans.update',
            'destroy' => 'saas.plans.destroy',
        ])
        ->parameters(['plans' => 'id']);

    // Subscriptions CRUD + actions
    Route::patch('subscriptions/{id}/suspend', [\App\Http\Controllers\api\SaasSubscriptionController::class, 'suspend'])
        ->name('saas.subscriptions.suspend');
    Route::patch('subscriptions/{id}/reactivate', [\App\Http\Controllers\api\SaasSubscriptionController::class, 'reactivate'])
        ->name('saas.subscriptions.reactivate');
    Route::apiResource('subscriptions', \App\Http\Controllers\api\SaasSubscriptionController::class)
        ->names([
            'index' => 'saas.subscriptions.index',
            'store' => 'saas.subscriptions.store',
            'show' => 'saas.subscriptions.show',
            'update' => 'saas.subscriptions.update',
            'destroy' => 'saas.subscriptions.destroy',
        ])
        ->parameters(['subscriptions' => 'id']);

    // Invoices CRUD + actions
    Route::post('invoices/{id}/charge', [\App\Http\Controllers\api\SaasInvoiceController::class, 'charge'])
        ->name('saas.invoices.charge');
    Route::patch('invoices/{id}/mark-paid', [\App\Http\Controllers\api\SaasInvoiceController::class, 'markAsPaid'])
        ->name('saas.invoices.mark-paid');
    Route::post('invoices/generate-batch', [\App\Http\Controllers\api\SaasInvoiceController::class, 'generateBatch'])
        ->name('saas.invoices.generate-batch');
    Route::apiResource('invoices', \App\Http\Controllers\api\SaasInvoiceController::class)
        ->names([
            'index' => 'saas.invoices.index',
            'store' => 'saas.invoices.store',
            'show' => 'saas.invoices.show',
            'update' => 'saas.invoices.update',
            'destroy' => 'saas.invoices.destroy',
        ])
        ->parameters(['invoices' => 'id']);

    // Gateway config
    Route::get('gateway-configs', [\App\Http\Controllers\api\SaasGatewayConfigController::class, 'index'])
        ->name('saas.gateway-configs.index');
    Route::get('gateway-configs/{provider}', [\App\Http\Controllers\api\SaasGatewayConfigController::class, 'show'])
        ->name('saas.gateway-configs.show');
    Route::post('gateway-configs', [\App\Http\Controllers\api\SaasGatewayConfigController::class, 'store'])
        ->name('saas.gateway-configs.store');
    Route::put('gateway-configs/{provider}', [\App\Http\Controllers\api\SaasGatewayConfigController::class, 'update'])
        ->name('saas.gateway-configs.update');
    Route::delete('gateway-configs/{provider}', [\App\Http\Controllers\api\SaasGatewayConfigController::class, 'destroy'])
        ->name('saas.gateway-configs.destroy');

    // Tenants
    Route::get('tenants', [\App\Http\Controllers\api\SaasTenantController::class, 'index'])
        ->name('saas.tenants.index');
    Route::post('tenants', [\App\Http\Controllers\api\SaasTenantController::class, 'store'])
        ->name('saas.tenants.store');
    Route::get('tenants/{id}', [\App\Http\Controllers\api\SaasTenantController::class, 'show'])
        ->name('saas.tenants.show');
    Route::put('tenants/{id}', [\App\Http\Controllers\api\SaasTenantController::class, 'update'])
        ->name('saas.tenants.update');
});

// Central crawler preview for dev proxy (Host 127.0.0.1) - tenant via ?url host
Route::get('central/crawler-preview', [\App\Http\Controllers\api\OptionController::class, 'crawlerPreview'])
    ->middleware('api')
    ->name('central.crawler-preview');

// SaaS Webhook (público, sem auth)
Route::post('v1/saas/webhook/{provider}', [\App\Http\Controllers\api\SaasWebhookController::class, 'handle'])
    ->name('saas.webhook');
