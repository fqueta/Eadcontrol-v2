<?php

declare(strict_types=1);

use Illuminate\Http\Request;
use App\Http\Controllers\admin\DashboardController;
use App\Http\Controllers\CheckoutController;
use App\Http\Controllers\api\AuthController;
use App\Http\Controllers\api\ClientController;
use App\Http\Controllers\api\MenuPermissionController;
use App\Http\Controllers\api\OptionController;
use App\Http\Controllers\api\PermissionController;
use App\Http\Controllers\api\PostController;
use App\Http\Controllers\api\AircraftController;
use App\Http\Controllers\api\AeronaveController;
use App\Http\Controllers\api\CategoryController;
use App\Http\Controllers\api\FinancialCategoryController;
use App\Http\Controllers\api\FinancialOverviewController;
use App\Http\Controllers\api\FunnelController;
use App\Http\Controllers\api\StageController;
use App\Http\Controllers\api\WorkflowController;
use App\Http\Controllers\api\ClientAttendanceController;
use App\Http\Controllers\FinancialAccountController;
use App\Http\Controllers\api\WebhookController;
use App\Http\Controllers\api\MetricasController;
use App\Http\Controllers\api\TrackingEventController;
use App\Http\Controllers\api\DashboardMetricController;
use App\Http\Controllers\api\DashboardChartController;
use App\Http\Controllers\api\ProductUnitController;
use App\Http\Controllers\api\ProductController;
use App\Http\Controllers\api\ServiceController;
use App\Http\Controllers\api\ServiceUnitController;
use App\Http\Controllers\api\ServiceOrderController;
use App\Http\Controllers\api\SituacaoMatriculaController;
use App\Http\Controllers\api\ParcelamentoController;
use App\Http\Controllers\api\RegisterController;
use App\Http\Controllers\api\ModuleController;
use App\Http\Controllers\api\ActivityController;
use App\Http\Controllers\api\FileStorageController;
use App\Http\Controllers\Auth\PasswordResetLinkController;
use App\Http\Controllers\api\CursoCategoriaController;
use App\Http\Controllers\api\CursoController;
use App\Http\Controllers\TurmaController;
use App\Http\Controllers\Auth\RegisteredUserController;
use App\Http\Controllers\MenuController;
use App\Http\Controllers\TesteController;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;
use Stancl\Tenancy\Middleware\InitializeTenancyByDomain;
use Stancl\Tenancy\Middleware\PreventAccessFromCentralDomains;
use App\Http\Controllers\Api\PermissionMenuController;
use App\Http\Controllers\api\UserController;
use App\Http\Controllers\api\PublicFormTokenController;
use App\Http\Controllers\api\PublicEnrollmentController;
use App\Http\Controllers\api\ActivitiesProgressController;
use App\Http\Controllers\api\CommentController;

/*
|--------------------------------------------------------------------------
| Tenant Routes
|--------------------------------------------------------------------------
|
| Here you can register the tenant routes for your application.
| These routes are loaded by the TenantRouteServiceProvider.
|
| Feel free to customize them however you want. Good luck!
|
*/

Route::middleware([
    'web',
    InitializeTenancyByDomain::class,
    PreventAccessFromCentralDomains::class,
])->group(function () {
    // SEO tenant-aware
    Route::get('/robots.txt', [\App\Http\Controllers\api\SeoController::class, 'robots'])->name('seo.robots');
    Route::get('/sitemap.xml', [\App\Http\Controllers\api\SeoController::class, 'sitemap'])->name('seo.sitemap');
    // Route::get('/', function () {
    //     return Inertia::render('welcome');
    // })->name('home');
    Route::get('/teste', [ TesteController::class,'index'])->name('teste.index');

    // Player protegido público (URL raiz: /watch/{token})
    Route::get('/watch/{token}', [\App\Http\Controllers\api\SecureStreamController::class, 'watch'])->name('web.secure.watch');
    Route::get('/watch/{token}/stream/{file}', [\App\Http\Controllers\api\SecureStreamController::class, 'secureStream'])->where('file', '.*')->name('web.secure.stream');
    // // Route::get('/', function () {
    //     //     return 'This is your multi-tenant application. The id of the current tenant is ' . tenant('id');
    //     // });
    // // Route::middleware(['auth', 'verified'])->group(function () {
    // //     Route::get('/dashboard', [DashboardController::class, 'index'])->name('dashboard');
    // //     // Route::get('profile', function () {
    // //     //     return Inertia::render('profile');
    // //     // })->name('profile');
    // // });

    // require __DIR__.'/settings.php';
    // require __DIR__.'/auth.php';

});

Route::name('api.')->prefix('api/v1')->middleware([
    'api',
    // 'auth:sanctum',
    InitializeTenancyByDomain::class,
    PreventAccessFromCentralDomains::class,
    'tenant.headers',
])->group(function () {

    /**
     * Handle CORS preflight requests for any tenant API path.
     * EN: Catch-all OPTIONS route to return 204 for CORS preflight.
     */
    Route::options('/{any}', function () {
        return response()->noContent(204);
    })->where('any', '.*');

    Route::post('/login', [AuthController::class, 'login'])
        ->middleware('throttle:auth-login')
        ->name('api.login');
    Route::post('user/validate-token', [UserController::class, 'validateToken'])
        ->middleware('throttle:auth-validate-token')
        ->name('user.validate-token.post');
    Route::get('user/validate-token/{token}', [UserController::class, 'validateToken'])
        ->middleware('throttle:auth-validate-token')
        ->name('user.validate-token');

    Route::get('register', [RegisteredUserController::class, 'create'])
        ->name('register');
    Route::post('register', [RegisterController::class, 'store'])
        ->middleware('throttle:auth-register');
    Route::get('forgot-password', [PasswordResetLinkController::class, 'create'])
        ->name('password.request');

    Route::post('forgot-password', [PasswordResetLinkController::class, 'store'])
        ->middleware('throttle:auth-password')
        ->name('password.email');

    // Cursos públicos sem autenticação (PT/EN)

    // Cursos públicos sem autenticação (PT/EN)


    // Comentários aprovados públicos (listagem apenas)
    Route::get('courses/{id}/comments', [CommentController::class, 'indexForCourse'])->name('courses.comments.index');
    Route::get('activities/{id}/comments', [CommentController::class, 'indexForActivity'])->name('activities.comments.index');
    Route::get('activities/{id}/questions', [ActivityController::class, 'getQuestions'])->name('activities.questions.public');

    // Streaming de mídia / vídeo (público para alunos e painel com suporte a Range / 206 Partial Content e HLS)
    Route::get('integrations/media/stream', [\App\Http\Controllers\api\IntegrationTestController::class, 'streamR2Media'])->name('integrations.media.stream');
    Route::get('media/stream', [\App\Http\Controllers\api\IntegrationTestController::class, 'streamR2Media'])->name('media.stream');
    Route::get('integrations/media/{segment}', [\App\Http\Controllers\api\IntegrationTestController::class, 'streamR2Segment'])->where('segment', '.*\.ts')->name('integrations.media.segment');
    Route::get('media/{segment}', [\App\Http\Controllers\api\IntegrationTestController::class, 'streamR2Segment'])->where('segment', '.*\.ts')->name('media.segment');
    Route::get('integrations/media/transcode/status', [\App\Http\Controllers\api\IntegrationTestController::class, 'transcodeStatus'])->name('integrations.media.transcode.status.public');
    Route::get('integrations/media/duration', [\App\Http\Controllers\api\IntegrationTestController::class, 'mediaDuration'])->name('integrations.media.duration.public');

    // Player protegido público — acesso via token assinado HMAC (sem autenticação, protegido por token)
    Route::get('watch/{token}', [\App\Http\Controllers\api\SecureStreamController::class, 'watch'])->name('secure.watch');
    Route::get('watch/{token}/stream/{file}', [\App\Http\Controllers\api\SecureStreamController::class, 'secureStream'])->where('file', '.*')->name('secure.stream');

    // Tokens para formulários públicos (sem autenticação)
    // Public form tokens (no authentication)
    Route::prefix('public')->group(function () {
        // Cursos (PT/EN)
        Route::get('courses', [CursoController::class, 'publicIndex'])->name('public.courses.index');
        Route::get('cursos', [CursoController::class, 'publicIndex'])->name('public.cursos.index');
        Route::get('course-display-config', [\App\Http\Controllers\api\CourseDisplayConfigController::class, 'index'])
            ->middleware('throttle:public-display-config')
            ->name('public.courses.display-config');
        Route::get('courses/by-id/{id}', [CursoController::class, 'publicShowById'])->name('public.courses.showById');
        Route::get('cursos/by-id/{id}', [CursoController::class, 'publicShowById'])->name('public.cursos.showById');
        Route::get('courses/by-slug/{slug}', [CursoController::class, 'publicShowBySlug'])->name('public.courses.showBySlug');
        Route::get('cursos/by-slug/{slug}', [CursoController::class, 'publicShowBySlug'])->name('public.cursos.showBySlug');

        // POST /api/v1/public/form-token → gerar token
        Route::post('form-token', [PublicFormTokenController::class, 'generate'])
            ->name('public.form-token')
            ->middleware('throttle:public-form-token');
        // Permite POST sem body, obtendo `form` pelo parâmetro de rota
        // Allows POST without body by reading `form` from route parameter
        Route::post('form-token/{form}', [PublicFormTokenController::class, 'generate'])
            ->name('public.form-token.with-param')
            ->middleware('throttle:public-form-token');
        // POST /api/v1/public/form-token/validate → validar token
        Route::post('form-token/validate', [PublicFormTokenController::class, 'validate'])
            ->name('public.form-token.validate')
            ->middleware('throttle:public-form-token');
        // Endpoint público: expõe somente branding e identidade institucional
        Route::get('options/branding', [OptionController::class, 'publicBranding'])
            ->name('options.public.branding')
            ->middleware('throttle:public-branding');
        
        // Dynamic metadata crawler preview for social sharing crawlers/bots
        Route::get('crawler-preview', [OptionController::class, 'crawlerPreview'])
            ->name('public.crawler-preview');
        // SEO tenant-aware (also reachable via /api/v1/public/...)
        Route::get('robots.txt', [\App\Http\Controllers\api\SeoController::class, 'robots'])->name('public.robots');
        Route::get('sitemap.xml', [\App\Http\Controllers\api\SeoController::class, 'sitemap'])->name('public.sitemap');
        // Endpoint público: banner rotativo da landing page
        Route::get('posts/banners', [PostController::class, 'publicBanners'])
            ->name('posts.public.banners')
            ->middleware('throttle:60,1');

        // Endpoint público: vídeos/dicas por token (compartilhamento)
        Route::get('posts/video-tip/{token}', [PostController::class, 'publicShowByToken'])
            ->name('posts.public.video-tip')
            ->middleware('throttle:60,1');

        // Catálogo público de produtos (sem autenticação)
        Route::get('products', [ProductController::class, 'publicIndex'])
            ->name('public.products.index')
            ->middleware('throttle:60,1');
        Route::get('produtos', [ProductController::class, 'publicIndex'])
            ->name('public.produtos.index')
            ->middleware('throttle:60,1');
        Route::get('products/by-slug/{slug}', [ProductController::class, 'publicShowBySlug'])
            ->name('public.products.showBySlug')
            ->middleware('throttle:60,1');
        Route::get('produtos/by-slug/{slug}', [ProductController::class, 'publicShowBySlug'])
            ->name('public.produtos.showBySlug')
            ->middleware('throttle:60,1');

        // Agendamento público (salão) — escolha de serviço, horários livres e criação
        Route::get('booking/services', [\App\Http\Controllers\api\AppointmentController::class, 'publicServices'])
            ->name('public.booking.services')
            ->middleware('throttle:120,1');
        Route::get('booking/professionals', [\App\Http\Controllers\api\AppointmentController::class, 'publicProfessionals'])
            ->name('public.booking.professionals')
            ->middleware('throttle:120,1');
        Route::get('booking/slots', [\App\Http\Controllers\api\AppointmentController::class, 'publicSlots'])
            ->name('public.booking.slots')
            ->middleware('throttle:120,1');
        Route::post('booking', [\App\Http\Controllers\api\AppointmentController::class, 'publicStore'])
            ->name('public.booking.store')
            ->middleware('throttle:20,1');

    });

    // Cadastro de cliente com matrícula automática (sem prefixo "public")
    // EN: Client registration with automatic enrollment (no "public" prefix)
    Route::post('clients/matricula', [PublicEnrollmentController::class, 'registerAndEnroll'])
        ->name('clients.matricula')
        ->middleware('throttle:20,1');

    // Registro público de interesse simplificado (sem autenticação)
    // EN: Public interest registration (no authentication)
    Route::post('matriculas/interested', [PublicEnrollmentController::class, 'registerInterest'])
        ->name('matriculas.interested')
        ->middleware('throttle:40,1');

    // Route to check email existence (public)
    Route::post('public/check-email', [PublicEnrollmentController::class, 'checkEmail'])
        ->name('public.check-email')
        ->middleware('throttle:60,1');

    // Public payment checkout routes (Removido daqui pois agora exige autenticação)
    // Route::post('public/checkout/{provider}', [CheckoutController::class, 'createSession']);



    // Rota pública para registrar tracking (sem autenticação)
    Route::post('tracking', [TrackingEventController::class, 'store'])->name('tracking.store');

    Route::middleware(['auth:sanctum','auth.active'])->group(function () {
        // Gestão de convites (admin)
        // EN: Invite management (admin)
        Route::get('invites', [\App\Http\Controllers\api\InviteController::class, 'index'])->name('invites.index');
        Route::post('invites', [\App\Http\Controllers\api\InviteController::class, 'store'])->name('invites.store');
        Route::get('invites/{id}', [\App\Http\Controllers\api\InviteController::class, 'show'])->name('invites.show');
        Route::get('invites/{id}/usages', [\App\Http\Controllers\api\InviteController::class, 'usages'])->name('invites.usages');
        Route::put('invites/{id}', [\App\Http\Controllers\api\InviteController::class, 'update'])->name('invites.update');
        Route::delete('invites/{id}', [\App\Http\Controllers\api\InviteController::class, 'destroy'])->name('invites.destroy');
        // Criar novo comentário (entra como pending para moderação)
        Route::post('comments', [CommentController::class, 'store'])
            ->name('comments.store')
            ->middleware('throttle:60,1');

        // Listar respostas de um comentário pai
        // EN: List replies for a parent comment
        Route::get('comments/{id}/replies', [CommentController::class, 'repliesByParent'])
            ->name('comments.replies')
            ->middleware('throttle:120,1');

        // Moderação de comentários (admin)
        Route::prefix('admin/comments')->group(function () {
            Route::get('/', [CommentController::class, 'adminIndex'])->name('admin.comments.index');
            Route::get('moderation-settings', [CommentController::class, 'moderationSettings'])->name('admin.comments.moderation-settings.show');
            Route::put('moderation-settings', [CommentController::class, 'saveModerationSettings'])->name('admin.comments.moderation-settings.save');
            Route::post('ai-triage-pending', [CommentController::class, 'aiTriagePending'])->name('admin.comments.ai-triage-pending');
            Route::post('bulk-approve-pending', [CommentController::class, 'bulkApprovePending'])->name('admin.comments.bulk-approve-pending');
            Route::post('{id}/approve', [CommentController::class, 'approve'])->name('admin.comments.approve');
            Route::post('{id}/reject', [CommentController::class, 'reject'])->name('admin.comments.reject');
            Route::post('{id}/reply', [CommentController::class, 'reply'])->name('admin.comments.reply');
            Route::delete('{id}', [CommentController::class, 'destroy'])->name('admin.comments.destroy');
        });
        Route::get('user',[UserController::class,'perfil'])->name('perfil.user');
        // User profile routes (self-service)
        Route::get('user/my-invoices',[UserController::class,'myInvoices'])->name('user.my-invoices');
        Route::get('user/profile',[UserController::class,'profile'])->name('user.profile.show');
        Route::put('user/profile',[UserController::class,'updateProfile'])->name('user.profile.update');
        Route::post('user/change-password',[UserController::class,'changePassword'])->name('user.change-password');
        Route::get('user/can',[UserController::class,'can_access'])->name('perfil.can');
        Route::post('/logout',[AuthController::class,'logout'])->name('logout');
        Route::apiResource('users', UserController::class,['parameters' => [
            'users' => 'id'
        ]]);
        Route::apiResource('clients', ClientController::class,['parameters' => [
            'clients' => 'id'
        ]]);
        Route::post('clients/{id}/promote', [ClientController::class, 'promote'])->name('clients.promote');
        // Atendimentos do cliente (nested)
        Route::get('clients/{id}/attendances', [ClientAttendanceController::class, 'index'])->name('clients.attendances.index');
        Route::post('clients/{id}/attendances', [ClientAttendanceController::class, 'store'])->name('clients.attendances.store');
        Route::get('clients/trash', [ClientController::class, 'trash'])->name('clients.trash');
        Route::put('clients/{id}/restore', [ClientController::class, 'restore'])->name('clients.restore');
        Route::delete('clients/{id}/force', [ClientController::class, 'forceDelete'])->name('clients.forceDelete');

        // Rotas para modules
        Route::apiResource('modules', ModuleController::class,['parameters' => [
            'modules' => 'id'
        ]]);
        Route::get('modules/trash', [ModuleController::class, 'trash'])->name('modules.trash');
        Route::put('modules/{id}/restore', [ModuleController::class, 'restore'])->name('modules.restore');
        Route::delete('modules/{id}/force', [ModuleController::class, 'forceDelete'])->name('modules.forceDelete');

        // Rotas para activities
        Route::apiResource('activities', ActivityController::class,['parameters' => [
            'activities' => 'id'
        ]]);
        Route::get('activities/trash', [ActivityController::class, 'trash'])->name('activities.trash');
        Route::get('activities/{id}/questions', [ActivityController::class, 'getQuestions'])->name('activities.questions');
        Route::put('activities/{id}/restore', [ActivityController::class, 'restore'])->name('activities.restore');
        Route::delete('activities/{id}/force', [ActivityController::class, 'forceDelete'])->name('activities.forceDelete');
        // Migração individual de vídeo do Vimeo para o R2 (com HLS)
        Route::post('activities/{id}/migrate-vimeo', [\App\Http\Controllers\api\VimeoMigrationController::class, 'migrateActivity'])->name('activities.migrate-vimeo');

        // Rotas para file-storage (uploads em posts com post_type=file_storage)
        Route::apiResource('file-storage', FileStorageController::class, ['parameters' => [
            'file-storage' => 'id'
        ]]);
        Route::get('file-storage/trash', [FileStorageController::class, 'trash'])->name('file-storage.trash');
        Route::put('file-storage/{id}/restore', [FileStorageController::class, 'restore'])->name('file-storage.restore');
        Route::delete('file-storage/{id}/force', [FileStorageController::class, 'forceDelete'])->name('file-storage.forceDelete');
        Route::get('file-storage/{id}/download', [FileStorageController::class, 'download'])->name('file-storage.download');

        // Salvar progresso de atividades (posição de vídeo)
        Route::post('activities-progress/video-position/save', [ActivitiesProgressController::class, 'saveVideoPosition'])
            ->name('activities-progress.video-position.save')
            ->middleware('throttle:activities-progress-write');

        // Obter progresso de atividades (posição de vídeo)
        Route::get('activities-progress/video-position/{activity_id}', [ActivitiesProgressController::class, 'getVideoPosition'])
            ->name('activities-progress.video-position.get')
            ->middleware('throttle:activities-progress-read');

        // Obter progresso de atividades por query (activity_id, id_matricula, course_id)
        Route::get('activities-progress/video-position/get', [ActivitiesProgressController::class, 'getVideoPositionByQuery'])
            ->name('activities-progress.video-position.get-query')
            ->middleware('throttle:activities-progress-read');

        // Obter progresso do aluno no curso (último progresso salvo)
        Route::get('activities-progress/course', [ActivitiesProgressController::class, 'getCourseProgress'])
            ->name('activities-progress.course')
            ->middleware('throttle:activities-progress-read');

        // Obter currículo completo do curso com progresso por matrícula
        Route::get('activities-progress/curriculum', [ActivitiesProgressController::class, 'getCourseCurriculumWithProgress'])
            ->name('activities-progress.curriculum')
            ->middleware('throttle:activities-progress-read');

        // Marcar atividade como concluída
        Route::post('activities-progress/complete', [ActivitiesProgressController::class, 'complete'])
            ->name('activities-progress.complete')
            ->middleware('throttle:activities-progress-write');

        // Relatório de notas do curso (Admin)
        Route::get('activities-progress/course/{course_id}/grades', [ActivitiesProgressController::class, 'getCourseGrades'])
            ->name('activities-progress.course.grades')
            ->middleware('throttle:activities-progress-read');

        // Desmarcar atividade como concluída
        Route::post('activities-progress/incomplete', [ActivitiesProgressController::class, 'incomplete'])
            ->name('activities-progress.incomplete')
            ->middleware('throttle:activities-progress-write');

        // Responsáveis (clientes com permission_id=8)
        Route::get('responsaveis', [ClientController::class, 'responsaveisIndex'])->name('responsaveis.index');
        Route::post('responsaveis', [ClientController::class, 'responsaveisStore'])->name('responsaveis.store');
        Route::get('responsaveis/{id}', [ClientController::class, 'responsaveisShow'])->name('responsaveis.show');
        Route::put('responsaveis/{id}', [ClientController::class, 'responsaveisUpdate'])->name('responsaveis.update');
        Route::patch('responsaveis/{id}', [ClientController::class, 'responsaveisUpdate']);
        Route::delete('responsaveis/{id}', [ClientController::class, 'responsaveisDestroy'])->name('responsaveis.destroy');
        Route::get('responsaveis/trash', [ClientController::class, 'responsaveisTrash'])->name('responsaveis.trash');
        Route::put('responsaveis/{id}/restore', [ClientController::class, 'responsaveisRestore'])->name('responsaveis.restore');
        Route::delete('responsaveis/{id}/force', [ClientController::class, 'responsaveisForceDelete'])->name('responsaveis.forceDelete');

        // Rotas para options
        Route::get('options/all', [OptionController::class, 'index'])->name('options.all.get');
        Route::post('options/all', [OptionController::class, 'fast_update_all'])->name('options.all');
        Route::get('options/trash', [OptionController::class, 'trash'])->name('options.trash');
        Route::put('options/{id}/restore', [OptionController::class, 'restore'])->name('options.restore');
        Route::delete('options/{id}/force', [OptionController::class, 'forceDelete'])->name('options.forceDelete');
        Route::apiResource('options', OptionController::class,['parameters' => [
            'options' => 'id'
        ]]);

        // Rotas para posts
        Route::apiResource('posts', PostController::class,['parameters' => [
            'posts' => 'id'
        ]]);
        Route::get('posts/trash', [PostController::class, 'trash'])->name('posts.trash');
        Route::put('posts/{id}/restore', [PostController::class, 'restore'])->name('posts.restore');
        Route::delete('posts/{id}/force', [PostController::class, 'forceDelete'])->name('posts.forceDelete');

        // Rotas para vídeos/dicas (video_tip) — canal da escola para alunos
        // EN: Video tips routes — school channel for enrolled students
        Route::get('video-tips', [PostController::class, 'studentVideoTips'])->name('video-tips.student');

        // Rotas para situações de matrícula (post_type=situacao_matricula)
        Route::apiResource('situacoes-matricula', SituacaoMatriculaController::class, ['parameters' => [
            'situacoes-matricula' => 'id'
        ]]);
        Route::get('situacoes-matricula/trash', [SituacaoMatriculaController::class, 'trash'])->name('situacoes-matricula.trash');
        Route::put('situacoes-matricula/{id}/restore', [SituacaoMatriculaController::class, 'restore'])->name('situacoes-matricula.restore');
        Route::delete('situacoes-matricula/{id}/force', [SituacaoMatriculaController::class, 'forceDelete'])->name('situacoes-matricula.forceDelete');

        // Rotas para aircraft
        Route::get('aircraft/trash', [AircraftController::class, 'trash'])->name('aircraft.trash');
        Route::put('aircraft/{id}/restore', [AircraftController::class, 'restore'])->name('aircraft.restore');
        Route::delete('aircraft/{id}/force', [AircraftController::class, 'forceDelete'])->name('aircraft.forceDelete');
        Route::apiResource('aircraft', AircraftController::class,['parameters' => [
            'aircraft' => 'id'
        ]]);

        // Rotas para aeronaves (CRUD baseado em tabela `aeronaves`)
        Route::get('aeronaves/trash', [AeronaveController::class, 'trash'])->name('aeronaves.trash');
        Route::put('aeronaves/{id}/restore', [AeronaveController::class, 'restore'])->name('aeronaves.restore');
        Route::apiResource('aeronaves', AeronaveController::class, ['parameters' => [
            'aeronaves' => 'id'
        ]]);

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

        // Rotas para financial/accounts (contas financeiras unificadas)
        Route::apiResource('financial/accounts', FinancialAccountController::class,[
            'parameters' => ['accounts' => 'id']
        ])->names([
            'index' => 'financial.accounts.index',
            'store' => 'financial.accounts.store',
            'show' => 'financial.accounts.show',
            'update' => 'financial.accounts.update',
            'destroy' => 'financial.accounts.destroy'
        ]);
        Route::get('financial/accounts/trash', [FinancialAccountController::class, 'trash'])->name('financial.accounts.trash');
        Route::put('financial/accounts/{id}/restore', [FinancialAccountController::class, 'restore'])->name('financial.accounts.restore');
        Route::delete('financial/accounts/{id}/force', [FinancialAccountController::class, 'forceDelete'])->name('financial.accounts.forceDelete');

        // Rotas de compatibilidade para accounts-payable (contas a pagar)
        Route::get('financial/accounts-payable', function(Request $request) {
            $request->merge(['type' => 'payable']);
            return app(FinancialAccountController::class)->index($request);
        })->name('financial.accounts-payable.index');
        Route::post('financial/accounts-payable', function(Request $request) {
            $request->merge(['type' => 'payable']);
            return app(FinancialAccountController::class)->store($request);
        })->name('financial.accounts-payable.store');
        Route::get('financial/accounts-payable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->show($request, $id);
        })->name('financial.accounts-payable.show');
        Route::put('financial/accounts-payable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->update($request, $id);
        })->name('financial.accounts-payable.update');
        Route::delete('financial/accounts-payable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->destroy($request, $id);
        })->name('financial.accounts-payable.destroy');
        Route::patch('financial/accounts-payable/{id}/pay', function(Request $request, $id) {
            return app(FinancialAccountController::class)->pay($request, $id);
        })->name('financial.accounts-payable.pay');

        // Rotas de compatibilidade para accounts-receivable (contas a receber)
        Route::get('financial/accounts-receivable', function(Request $request) {
            $request->merge(['type' => 'receivable']);
            return app(FinancialAccountController::class)->index($request);
        })->name('financial.accounts-receivable.index');
        Route::post('financial/accounts-receivable', function(Request $request) {
            $request->merge(['type' => 'receivable']);
            return app(FinancialAccountController::class)->store($request);
        })->name('financial.accounts-receivable.store');
        Route::get('financial/accounts-receivable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->show($request, $id);
        })->name('financial.accounts-receivable.show');
        Route::put('financial/accounts-receivable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->update($request, $id);
        })->name('financial.accounts-receivable.update');
        Route::delete('financial/accounts-receivable/{id}', function(Request $request, $id) {
            return app(FinancialAccountController::class)->destroy($request, $id);
        })->name('financial.accounts-receivable.destroy');
        Route::patch('financial/accounts-receivable/{id}/receive', function(Request $request, $id) {
            return app(FinancialAccountController::class)->receive($request, $id);
        })->name('financial.accounts-receivable.receive');
        Route::patch('financial/accounts-receivable/{id}/cancel', function(Request $request, $id) {
            return app(FinancialAccountController::class)->cancel($request, $id);
        })->name('financial.accounts-receivable.cancel');
        Route::post('financial/accounts-receivable/{id}/generate-charge', function(Request $request, $id) {
            return app(FinancialAccountController::class)->generateCharge($request, $id);
        })->name('financial.accounts-receivable.generate-charge');

        // Resumo financeiro (dados mocados)
        Route::get('financial/overview', [FinancialOverviewController::class, 'index'])->name('financial.overview');

        // Rotas para funnels (funis de atendimento)
        Route::apiResource('funnels', FunnelController::class, ['parameters' => [
            'funnels' => 'id'
        ]]);
        Route::patch('funnels/{id}/toggle-active', [FunnelController::class, 'toggleActive'])->name('funnels.toggle-active');
        Route::get('funnels/{id}/stages', [FunnelController::class, 'stages'])->name('funnels.stages');
        // Reordenar funis com payload de IDs (PUT e POST para compatibilidade)
        Route::put('funnels/reorder', [FunnelController::class, 'reorder'])->name('funnels.reorder');
        Route::post('funnels/reorder', [FunnelController::class, 'reorder'])->name('funnels.reorder.post');

        // Rotas para stages (etapas dos funis)
        Route::apiResource('stages', StageController::class, ['parameters' => [
            'stages' => 'id'
        ]]);
        Route::patch('stages/{id}/toggle-active', [StageController::class, 'toggleActive'])->name('stages.toggle-active');
        Route::post('funnels/{id}/stages/reorder', [FunnelController::class, 'reorderStages'])->name('funnels.stages.reorder');
        // Alias para permitir reordenação via PUT (compatibilidade com clientes)
        Route::put('funnels/{id}/stages/reorder', [FunnelController::class, 'reorderStages'])->name('funnels.stages.reorder.put');
        // Alias para atualização de etapa escopada por funil via PUT/PATCH
        Route::match(['put', 'patch'], 'funnels/{funnelId}/stages/{id}', [StageController::class, 'update'])
            ->name('funnels.stages.update');

        // Rotas para workflows (fluxos de trabalho)
        Route::apiResource('workflows', WorkflowController::class, ['parameters' => [
            'workflows' => 'id'
        ]]);
        Route::patch('workflows/{id}/toggle-active', [WorkflowController::class, 'toggleActive'])->name('workflows.toggle-active');
    });



    Route::middleware(['auth:sanctum','auth.active'])->group(function () {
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

        // Rotas para cursos (PT-BR)
        Route::get('cursos/trash', [CursoController::class, 'trash'])->name('cursos.trash');
        Route::put('cursos/{id}/restore', [CursoController::class, 'restore'])->name('cursos.restore');
        Route::delete('cursos/{id}/force', [CursoController::class, 'forceDelete'])->name('cursos.forceDelete');
        Route::apiResource('cursos-categorias', CursoCategoriaController::class, ['parameters' => [
            'cursos-categorias' => 'id'
        ]]);
        Route::get('cursos-categorias-lista', [CursoController::class, 'categorias'])->name('cursos.categorias.lista');
        Route::apiResource('cursos', CursoController::class, ['parameters' => [
            'cursos' => 'id'
        ]]);

        // Rotas para parcelamentos (planos de pagamento de cursos)
        Route::get('parcelamentos/trash', [ParcelamentoController::class, 'trash'])->name('parcelamentos.trash');
        Route::put('parcelamentos/{id}/restore', [ParcelamentoController::class, 'restore'])->name('parcelamentos.restore');
        Route::delete('parcelamentos/{id}/force', [ParcelamentoController::class, 'forceDelete'])->name('parcelamentos.forceDelete');
        Route::apiResource('parcelamentos', ParcelamentoController::class, ['parameters' => [
            'parcelamentos' => 'id'
        ]]);

        // Alias em inglês para compatibilidade
        Route::get('courses/trash', [CursoController::class, 'trash'])->name('courses.trash');
        Route::put('courses/{id}/restore', [CursoController::class, 'restore'])->name('courses.restore');
        Route::delete('courses/{id}/force', [CursoController::class, 'forceDelete'])->name('courses.forceDelete');
        Route::apiResource('courses', CursoController::class, ['parameters' => [
            'courses' => 'id'
        ]]);

        // Migração de vídeos legados do Vimeo para o R2 (com HLS)
        Route::post('courses/{id}/migrate-vimeo', [\App\Http\Controllers\api\VimeoMigrationController::class, 'migrateCourse'])->name('courses.migrate-vimeo');
        Route::get('courses/{id}/migrate-vimeo/status', [\App\Http\Controllers\api\VimeoMigrationController::class, 'migrationStatus'])->name('courses.migrate-vimeo.status');

        // Rotas para turmas (PT-BR)
        Route::get('turmas/trash', [TurmaController::class, 'trash'])->name('turmas.trash');
        Route::put('turmas/{id}/restore', [TurmaController::class, 'restore'])->name('turmas.restore');
        Route::delete('turmas/{id}/force', [TurmaController::class, 'forceDelete'])->name('turmas.forceDelete');
        Route::apiResource('turmas', TurmaController::class, ['parameters' => [
            'turmas' => 'id'
        ]]);

        // Alias em inglês para turmas (compatibilidade)
        Route::get('classes/trash', [TurmaController::class, 'trash'])->name('classes.trash');
        Route::put('classes/{id}/restore', [TurmaController::class, 'restore'])->name('classes.restore');
        Route::delete('classes/{id}/force', [TurmaController::class, 'forceDelete'])->name('classes.forceDelete');
        Route::apiResource('classes', TurmaController::class, ['parameters' => [
            'classes' => 'id'
        ]]);

        // Rotas para services
        Route::apiResource('services', ServiceController::class,['parameters' => [
            'services' => 'id'
        ]]);
        Route::get('services/trash', [ServiceController::class, 'trash'])->name('services.trash');
        Route::put('services/{id}/restore', [ServiceController::class, 'restore'])->name('services.restore');
        Route::delete('services/{id}/force', [ServiceController::class, 'forceDelete'])->name('services.forceDelete');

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

         // Rotas para agendamentos (salão)
         Route::apiResource('appointments', \App\Http\Controllers\api\AppointmentController::class, ['parameters' => [
             'appointments' => 'id'
         ]]);
         Route::patch('appointments/{id}/status', [\App\Http\Controllers\api\AppointmentController::class, 'updateStatus'])->name('appointments.update-status');
         Route::put('appointments/{id}/status', [\App\Http\Controllers\api\AppointmentController::class, 'updateStatus'])->name('appointments.update-status.put');
         Route::get('appointments/available/slots', [\App\Http\Controllers\api\AppointmentController::class, 'availableSlots'])->name('appointments.available-slots');

         // Rotas para estoque (auxílio logístico)
         Route::apiResource('stock-entries', \App\Http\Controllers\api\StockEntryController::class, ['parameters' => [
             'stock-entries' => 'id'
         ]]);
         Route::post('stock-entries/{id}/cancel', [\App\Http\Controllers\api\StockEntryController::class, 'cancel'])->name('stock-entries.cancel');
         Route::get('stock-movements', [\App\Http\Controllers\api\StockEntryController::class, 'movements'])->name('stock-movements.index');
         Route::get('stock/summary', [\App\Http\Controllers\api\StockEntryController::class, 'summary'])->name('stock.summary');
         Route::get('stock/balance/{product_id}', [\App\Http\Controllers\api\StockEntryController::class, 'balance'])->name('stock.balance');

         // Rotas para dashboard-metrics
        Route::apiResource('dashboard-metrics', MetricasController::class,['parameters' => [
            'dashboard-metrics' => 'id'
        ]]);
        Route::post('dashboard-metrics/import-aeroclube', [MetricasController::class, 'importFromAeroclube'])->name('dashboard-metrics.import-aeroclube');

        // Route::apiResource('clients', ClientController::class,['parameters' => [
        //     'clients' => 'id'
        // ]]);
        Route::get('users/trash', [UserController::class, 'trash'])->name('users.trash');
        Route::get('metrics/filter', [MetricasController::class, 'filter']);
        Route::apiResource('metrics', MetricasController::class,['parameters' => [
            'metrics' => 'id'
        ]]);

        // Rotas para tracking events
        Route::get('tracking/dashboard', [TrackingEventController::class, 'dashboardStats'])->name('tracking.dashboard');
        // Route::apiResource('tracking', TrackingEventController::class,['parameters' => [
        //     'tracking' => 'id'
        // ]])->only(['index', 'destroy']);
        Route::get('tracking', [TrackingEventController::class, 'index'])->name('tracking.index');
        Route::delete('tracking/{id}', [TrackingEventController::class, 'destroy'])->name('tracking.destroy');
        Route::get('tracking-events', [TrackingEventController::class, 'index'])->name('tracking-events.index');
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

        // Checkout
        Route::post('checkout/{provider}', [CheckoutController::class, 'createSession']);

        // Rotas para gráficos do dashboard (dados mocados)
        // Resumo único do dashboard (payload consolidado)
        Route::get('dashboard/summary', [DashboardChartController::class, 'summary'])
            ->name('dashboard.summary');
        Route::prefix('dashboard/charts')->group(function () {
            Route::get('interested-monthly', [DashboardChartController::class, 'interestedMonthly'])
                ->name('dashboard.charts.interested-monthly');
            Route::get('enrolled-monthly', [DashboardChartController::class, 'enrolledMonthly'])
                ->name('dashboard.charts.enrolled-monthly');
        });

        // Configuração de exibição de cursos (somente administradores)
        Route::put('course-display-config', [\App\Http\Controllers\api\CourseDisplayConfigController::class, 'update'])
            ->name('courses.display-config.update');

        // Gestão de Chaves de API do tenant (admin)
        Route::get('api-keys/scopes', [\App\Http\Controllers\api\ApiKeyController::class, 'scopes'])->name('api-keys.scopes');
        Route::post('api-keys/{id}/rotate', [\App\Http\Controllers\api\ApiKeyController::class, 'rotate'])->name('api-keys.rotate');
        Route::post('api-keys/{id}/revoke', [\App\Http\Controllers\api\ApiKeyController::class, 'revoke'])->name('api-keys.revoke');
        Route::apiResource('api-keys', \App\Http\Controllers\api\ApiKeyController::class, [
            'parameters' => ['api-keys' => 'id'],
            'only'       => ['index', 'store', 'update', 'destroy'],
        ]);

        // Rotas para api-credentials
        Route::get('api-credentials/by-slug/{slug}', [\App\Http\Controllers\api\ApiCredentialController::class, 'getBySlug'])->name('api-credentials.by-slug');
        Route::get('api-credentials/trash/list', [\App\Http\Controllers\api\ApiCredentialController::class, 'trash'])->name('api-credentials.trash');
        Route::put('api-credentials/{id}/restore', [\App\Http\Controllers\api\ApiCredentialController::class, 'restore'])->name('api-credentials.restore');
        Route::delete('api-credentials/{id}/force', [\App\Http\Controllers\api\ApiCredentialController::class, 'forceDelete'])->name('api-credentials.forceDelete');
        Route::apiResource('api-credentials', \App\Http\Controllers\api\ApiCredentialController::class,['parameters' => [
            'api-credentials' => 'id'
        ]]);

        // Rotas de teste de integração e presign R2
        Route::post('integrations/test/{slug}', [\App\Http\Controllers\api\IntegrationTestController::class, 'testConnection'])->name('integrations.test');
        Route::post('integrations/r2/presign', [\App\Http\Controllers\api\IntegrationTestController::class, 'presignR2Upload'])->name('integrations.r2.presign');
        Route::delete('integrations/r2/delete', [\App\Http\Controllers\api\IntegrationTestController::class, 'deleteR2Media'])->name('integrations.r2.delete');
        Route::post('integrations/media/transcode', [\App\Http\Controllers\api\IntegrationTestController::class, 'transcodeMedia'])->name('integrations.media.transcode');
        Route::get('integrations/media/transcode/status', [\App\Http\Controllers\api\IntegrationTestController::class, 'transcodeStatus'])->name('integrations.media.transcode.status');

        // Migração do YouTube para o Cloudflare R2
        Route::get('integrations/youtube/readiness', [\App\Http\Controllers\api\YouTubeMigrationController::class, 'readiness'])->name('integrations.youtube.readiness');
        Route::post('integrations/youtube/migrate-activity', [\App\Http\Controllers\api\YouTubeMigrationController::class, 'migrateActivity'])->name('integrations.youtube.migrate-activity');
        Route::get('integrations/youtube/course-activities/{courseId}', [\App\Http\Controllers\api\YouTubeMigrationController::class, 'listCourseYouTubeActivities'])->name('integrations.youtube.course-activities');

        // Mediateca — Biblioteca de Vídeos
        Route::get('media-files/stats', [\App\Http\Controllers\api\MediaFileController::class, 'stats'])->name('media-files.stats');
        Route::post('media-files/scan', [\App\Http\Controllers\api\MediaFileController::class, 'scan'])->name('media-files.scan');
        Route::post('media-files/{id}/link', [\App\Http\Controllers\api\MediaFileController::class, 'link'])->name('media-files.link');
        Route::post('media-files/{id}/share', [\App\Http\Controllers\api\SecureStreamController::class, 'generateShareToken'])->name('media-files.share');
        Route::post('media-files/{id}/download', [\App\Http\Controllers\api\MediaFileController::class, 'download'])->name('media-files.download');
        Route::apiResource('media-files', \App\Http\Controllers\api\MediaFileController::class, ['parameters' => ['media-files' => 'id']]);

        // Gravação de Tela / Câmera estilo Loom (Web + Extensão Chrome)
        Route::prefix('recordings')->name('recordings.')->group(function () {
            Route::get('context', [\App\Http\Controllers\api\RecordingController::class, 'context'])->name('context');
            Route::get('sessions/pending', [\App\Http\Controllers\api\RecordingController::class, 'pending'])->name('sessions.pending');
            Route::post('sessions', [\App\Http\Controllers\api\RecordingController::class, 'store'])->name('sessions.store');
            Route::post('sessions/{uuid}/parts/presign', [\App\Http\Controllers\api\RecordingController::class, 'presignParts'])->name('sessions.parts.presign');
            Route::post('sessions/{uuid}/parts/ack', [\App\Http\Controllers\api\RecordingController::class, 'ackPart'])->name('sessions.parts.ack');
            Route::post('sessions/{uuid}/complete', [\App\Http\Controllers\api\RecordingController::class, 'complete'])->name('sessions.complete');
            Route::delete('sessions/{uuid}', [\App\Http\Controllers\api\RecordingController::class, 'destroy'])->name('sessions.destroy');
        });

        // Rotas para cupons de desconto
        Route::get('cupons/{id}/usages', [\App\Http\Controllers\api\CupomController::class, 'usages'])->name('cupons.usages');
        Route::get('cupons/cursos-disponiveis', [\App\Http\Controllers\api\CupomController::class, 'cursosDisponiveis'])->name('cupons.cursos-disponiveis');
        Route::get('cupons/trash', [\App\Http\Controllers\api\CupomController::class, 'trash'])->name('cupons.trash');
        Route::put('cupons/{id}/restore', [\App\Http\Controllers\api\CupomController::class, 'restore'])->name('cupons.restore');
        Route::delete('cupons/{id}/force', [\App\Http\Controllers\api\CupomController::class, 'forceDelete'])->name('cupons.forceDelete');
        Route::apiResource('cupons', \App\Http\Controllers\api\CupomController::class, ['parameters' => [
            'cupons' => 'id'
        ]]);
        // ─── WhatsApp / Atendimento (Evolution GO) ────────────────────────
        Route::prefix('whatsapp')->name('whatsapp.')->group(function () {
            Route::get('notifications/settings', [\App\Http\Controllers\api\WhatsappController::class, 'notificationSettings'])->name('notifications.settings');
            Route::put('notifications/settings', [\App\Http\Controllers\api\WhatsappController::class, 'updateNotificationSettings'])->name('notifications.settings.update');
            Route::post('notifications/test', [\App\Http\Controllers\api\WhatsappController::class, 'testNotification'])->name('notifications.test');
            Route::get('instances', [\App\Http\Controllers\api\WhatsappController::class, 'index'])->name('instances.index');
            Route::post('instances', [\App\Http\Controllers\api\WhatsappController::class, 'store'])->name('instances.store');
            Route::get('instances/{id}', [\App\Http\Controllers\api\WhatsappController::class, 'show'])->name('instances.show');
            Route::post('instances/{id}/connect', [\App\Http\Controllers\api\WhatsappController::class, 'connect'])->name('instances.connect');
            Route::post('instances/{id}/pair', [\App\Http\Controllers\api\WhatsappController::class, 'pair'])->name('instances.pair');
            Route::get('instances/{id}/status', [\App\Http\Controllers\api\WhatsappController::class, 'status'])->name('instances.status');
            Route::post('instances/{id}/disconnect', [\App\Http\Controllers\api\WhatsappController::class, 'disconnect'])->name('instances.disconnect');
            Route::post('instances/{id}/reconnect', [\App\Http\Controllers\api\WhatsappController::class, 'reconnect'])->name('instances.reconnect');
            Route::post('instances/{id}/send-message', [\App\Http\Controllers\api\WhatsappController::class, 'sendMessage'])->name('instances.send-message');
            Route::post('instances/{id}/toggle-ai', [\App\Http\Controllers\api\WhatsappController::class, 'toggleAi'])->name('instances.toggle-ai');
            Route::delete('instances/{id}', [\App\Http\Controllers\api\WhatsappController::class, 'destroy'])->name('instances.destroy');
        });

        Route::prefix('chat')->name('chat.')->group(function () {
            Route::get('instances', [\App\Http\Controllers\api\ChatInboxController::class, 'instances'])->name('instances');
            Route::get('stats', [\App\Http\Controllers\api\ChatInboxController::class, 'stats'])->name('stats');
            Route::post('start', [\App\Http\Controllers\api\ChatInboxController::class, 'start'])->name('start');
            Route::get('inbox', [\App\Http\Controllers\api\ChatInboxController::class, 'index'])->name('inbox');
            Route::get('conversations/{id}/messages', [\App\Http\Controllers\api\ChatInboxController::class, 'messages'])->name('messages');
            Route::post('conversations/{id}/send', [\App\Http\Controllers\api\ChatInboxController::class, 'send'])->name('send');
            Route::post('conversations/{id}/send-media', [\App\Http\Controllers\api\ChatInboxController::class, 'sendMedia'])->name('send-media');
            Route::post('conversations/{id}/close', [\App\Http\Controllers\api\ChatInboxController::class, 'close'])->name('close');
            Route::post('conversations/{id}/toggle-ai', [\App\Http\Controllers\api\ChatInboxController::class, 'toggleAi'])->name('toggle-ai');
        });

        Route::prefix('ai')->name('ai.')->group(function () {
            Route::get('providers', [\App\Http\Controllers\api\AiAgentController::class, 'providers'])->name('providers');
            Route::get('instances', [\App\Http\Controllers\api\AiAgentController::class, 'instances'])->name('instances');
            Route::post('agents/{id}/test', [\App\Http\Controllers\api\AiAgentController::class, 'test'])->name('agents.test');
            Route::post('agents/{id}/sync-catalog', [\App\Http\Controllers\api\AiAgentController::class, 'syncCatalog'])->name('agents.sync-catalog');
            Route::get('agents/{id}/knowledge-bases', [\App\Http\Controllers\api\AiAgentController::class, 'knowledgeIndex'])->name('agents.knowledge.index');
            Route::post('agents/{id}/knowledge-bases', [\App\Http\Controllers\api\AiAgentController::class, 'knowledgeStore'])->name('agents.knowledge.store');
            Route::put('knowledge-bases/{knowledgeBaseId}', [\App\Http\Controllers\api\AiAgentController::class, 'knowledgeUpdate'])->name('knowledge.update');
            Route::delete('knowledge-bases/{knowledgeBaseId}', [\App\Http\Controllers\api\AiAgentController::class, 'knowledgeDestroy'])->name('knowledge.destroy');
            Route::post('knowledge-bases/{knowledgeBaseId}/reindex', [\App\Http\Controllers\api\AiAgentController::class, 'knowledgeReindex'])->name('knowledge.reindex');
            Route::apiResource('agents', \App\Http\Controllers\api\AiAgentController::class, ['parameters' => ['agents' => 'id']]);
        });
    });
    // Webhook público do Evolution GO (a tenancy é resolvida pelo domínio do tenant)
    Route::post('whatsapp/webhook/{instanceName}', [\App\Http\Controllers\api\WhatsappController::class, 'webhook'])->name('whatsapp.webhook');
    // Rotas para webhooks
    Route::post('webhooks/{provider}', [CheckoutController::class, 'handleWebhook'])->name('webhook.payment');
    Route::any('webhook/{endp1}', [WebhookController::class, 'handleSingleEndpoint'])->name('webhook.single');
    Route::any('webhook/{endp1}/{endp2}', [WebhookController::class, 'handleDoubleEndpoint'])->name('webhook.double');

    // ─── Documentação OpenAPI 3.1.0 & Explorador HTML ─────────────────────
    Route::get('openapi.json', [\App\Http\Controllers\api\ApiDocsController::class, 'spec'])
        ->middleware('throttle:api-docs')
        ->name('docs.openapi');
    Route::get('docs', [\App\Http\Controllers\api\ApiDocsController::class, 'html'])
        ->middleware('throttle:api-docs')
        ->name('docs.html');

    // ─── API Externa (autenticada via X-API-Key / Bearer ead_live_...) ────
    Route::prefix('external')->name('external.')->group(function () {
        Route::get('me', [\App\Http\Controllers\api\ExternalApiController::class, 'me'])
            ->middleware('api.key')
            ->name('me');

        Route::get('courses', [\App\Http\Controllers\api\ExternalApiController::class, 'courses'])
            ->middleware('api.key:courses:read')
            ->name('courses.index');
        Route::get('courses/{id}', [\App\Http\Controllers\api\ExternalApiController::class, 'courseShow'])
            ->middleware('api.key:courses:read')
            ->name('courses.show');

        Route::get('classes', [\App\Http\Controllers\api\ExternalApiController::class, 'classes'])
            ->middleware('api.key:classes:read')
            ->name('classes.index');

        Route::get('clients', [\App\Http\Controllers\api\ExternalApiController::class, 'clients'])
            ->middleware('api.key:clients:read')
            ->name('clients.index');
        Route::get('clients/{id}', [\App\Http\Controllers\api\ExternalApiController::class, 'clientShow'])
            ->middleware('api.key:clients:read')
            ->name('clients.show');
        Route::post('clients', [\App\Http\Controllers\api\ExternalApiController::class, 'clientStore'])
            ->middleware('api.key:clients:write')
            ->name('clients.store');
        Route::put('clients/{id}', [\App\Http\Controllers\api\ExternalApiController::class, 'clientUpdate'])
            ->middleware('api.key:clients:write')
            ->name('clients.update');

        Route::get('enrollments', [\App\Http\Controllers\api\ExternalApiController::class, 'enrollments'])
            ->middleware('api.key:enrollments:read')
            ->name('enrollments.index');
        Route::get('enrollments/{id}', [\App\Http\Controllers\api\ExternalApiController::class, 'enrollmentShow'])
            ->middleware('api.key:enrollments:read')
            ->name('enrollments.show');
        Route::post('enrollments', [\App\Http\Controllers\api\ExternalApiController::class, 'enrollmentStore'])
            ->middleware('api.key:enrollments:write')
            ->name('enrollments.store');
        Route::patch('enrollments/{id}', [\App\Http\Controllers\api\ExternalApiController::class, 'enrollmentUpdate'])
            ->middleware('api.key:enrollments:write')
            ->name('enrollments.update');

        Route::get('products', [\App\Http\Controllers\api\ExternalApiController::class, 'products'])
            ->middleware('api.key:products:read')
            ->name('products.index');
        Route::get('services', [\App\Http\Controllers\api\ExternalApiController::class, 'services'])
            ->middleware('api.key:services:read')
            ->name('services.index');

        Route::get('appointments', [\App\Http\Controllers\api\ExternalApiController::class, 'appointments'])
            ->middleware('api.key:appointments:read')
            ->name('appointments.index');
        Route::post('appointments', [\App\Http\Controllers\api\ExternalApiController::class, 'appointmentStore'])
            ->middleware('api.key:appointments:write')
            ->name('appointments.store');

        Route::get('financial/accounts', [\App\Http\Controllers\api\ExternalApiController::class, 'financialAccounts'])
            ->middleware('api.key:financial:read')
            ->name('financial.accounts');

        Route::get('reports/summary', [\App\Http\Controllers\api\ExternalApiController::class, 'reportsSummary'])
            ->middleware('api.key:reports:read')
            ->name('reports.summary');
    });

    Route::fallback(function () {
        return response()->json(['message' => 'Rota não encontrada'], 404);
    });
});
