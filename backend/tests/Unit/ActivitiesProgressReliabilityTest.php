<?php

use App\Http\Controllers\api\ActivitiesProgressController;
use App\Http\Controllers\api\MatriculaController;
use App\Models\ActivityProgress;
use App\Models\Matricula;
use App\Models\User;
use Illuminate\Database\Query\Grammars\MySqlGrammar;
use Illuminate\Database\Query\Processors\MySqlProcessor;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Database\MySqlConnection;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\Validator;
use Tests\TestCase;

uses(TestCase::class);

test('checkEnrollmentAccess allows today until end of day, null, and admins, while blocking yesterday', function () {
    $queryStub = Mockery::mock();
    $queryStub->shouldReceive('where')->andReturnSelf();
    $queryStub->shouldReceive('exists')->andReturn(true);

    DB::shouldReceive('table')
        ->with('matriculameta')
        ->andReturn($queryStub);

    $controller = new ActivitiesProgressController();
    $method = new ReflectionMethod($controller, 'checkEnrollmentAccess');
    $method->setAccessible(true);

    $student = new User(['permission_id' => 7]);
    $admin = new User(['permission_id' => 1]);

    $expired = new Matricula(['validade_acesso' => now()->subDay()->toDateString()]);
    $expired->id = 100;
    $resp = $method->invoke($controller, $expired, $student);
    expect($resp)->not->toBeNull();
    expect($resp->getStatusCode())->toBe(403);
    expect($resp->getData(true)['code'])->toBe('access_expired');

    // Admin is allowed even when expired
    expect($method->invoke($controller, $expired, $admin))->toBeNull();

    // Today is allowed until 23:59
    $today = new Matricula(['validade_acesso' => now()->toDateString()]);
    $today->id = 100;
    expect($method->invoke($controller, $today, $student))->toBeNull();

    // Null (lifetime) is allowed
    $lifetime = new Matricula(['validade_acesso' => null]);
    $lifetime->id = 100;
    expect($method->invoke($controller, $lifetime, $student))->toBeNull();
});

test('upsertProgress recovers from unique constraint violation and preserves completed flag', function () {
    $originalDefault = config('database.default');

    $fakeConn = new class(fn () => null, 'fake_db') extends MySqlConnection {
        public int $selectCalls = 0;
        public int $insertCalls = 0;
        public int $updateCalls = 0;
        public array $lastUpdateBindings = [];

        public function getQueryGrammar()
        {
            return new MySqlGrammar($this);
        }

        public function getPostProcessor()
        {
            return new MySqlProcessor();
        }

        public function select($query, $bindings = [], $useReadPdo = true)
        {
            $this->selectCalls++;
            if ($this->selectCalls === 1) {
                return [];
            }

            return [(object) [
                'id' => 99,
                'activity_id' => 42,
                'course_id' => 4,
                'id_matricula' => 1760,
                'module_id' => null,
                'seconds' => 10,
                'completed' => 1,
                'config' => json_encode(['completed_at' => '2026-12-29T12:00:00Z']),
                'created_at' => '2026-12-29 12:00:00',
                'updated_at' => '2026-12-29 12:00:00',
            ]];
        }

        public function insert($query, $bindings = [], $sequence = null)
        {
            $this->insertCalls++;
            $pdoEx = new PDOException('SQLSTATE[23000]: Integrity constraint violation: 1062 Duplicate entry \'42-1760\'');
            $pdoEx->errorInfo = ['23000', 1062, "Duplicate entry '42-1760' for key 'activity_progress_activity_id_id_matricula_unique'"];
            throw new UniqueConstraintViolationException('fake_upsert', $query, $bindings, $pdoEx);
        }

        public function update($query, $bindings = [])
        {
            $this->updateCalls++;
            $this->lastUpdateBindings = $bindings;
            return 1;
        }
    };

    $originalResolver = ActivityProgress::getConnectionResolver();
    $fakeResolver = new class($fakeConn) implements \Illuminate\Database\ConnectionResolverInterface {
        public function __construct(private $conn) {}
        public function connection($name = null) { return $this->conn; }
        public function getDefaultConnection() { return 'fake_upsert'; }
        public function setDefaultConnection($name) {}
    };

    ActivityProgress::setConnectionResolver($fakeResolver);

    try {
        $controller = new ActivitiesProgressController();
        $method = new ReflectionMethod($controller, 'upsertProgress');
        $method->setAccessible(true);

        $progress = $method->invoke(
            $controller,
            42,
            1760,
            function (ActivityProgress $p) {
                $p->course_id = 4;
                $p->seconds = 55;
                $existingConfig = is_array($p->config) ? $p->config : [];
                $p->config = array_merge($existingConfig, ['source' => 'player']);
            }
        );

        expect($fakeConn->insertCalls)->toBe(1);
        expect($fakeConn->updateCalls)->toBe(1);
        expect($progress->seconds)->toBe(55);
        expect($progress->completed)->toBeTrue();
        expect($progress->config)->toHaveKey('completed_at');
        expect($progress->config['source'])->toBe('player');
    } finally {
        if ($originalResolver) {
            ActivityProgress::setConnectionResolver($originalResolver);
        }
        config()->set('database.default', $originalDefault);
    }
});

test('activities progress rate limiters are registered and isolate keys per user', function () {
    $readLimiter = RateLimiter::limiter('activities-progress-read');
    $writeLimiter = RateLimiter::limiter('activities-progress-write');

    expect($readLimiter)->toBeCallable();
    expect($writeLimiter)->toBeCallable();

    $reqA = Request::create('https://api-cursos.incluireeducar.com.br/api/v1/activities-progress/curriculum', 'GET');
    $reqA->setUserResolver(fn () => (object) ['id' => 'user-a']);
    $reqB = Request::create('https://api-cursos.incluireeducar.com.br/api/v1/activities-progress/curriculum', 'GET');
    $reqB->setUserResolver(fn () => (object) ['id' => 'user-b']);

    $limitReadA = $readLimiter($reqA);
    $limitReadB = $readLimiter($reqB);
    expect($limitReadA->maxAttempts)->toBe(300);
    expect($limitReadA->key)->not->toBe($limitReadB->key);

    $limitWriteA = $writeLimiter($reqA);
    $limitWriteB = $writeLimiter($reqB);
    expect($limitWriteA->maxAttempts)->toBe(180);
    expect($limitWriteA->key)->not->toBe($limitWriteB->key);
});

test('MatriculaController validates validade_acesso and normalizes empty string to null', function () {
    $controller = (new ReflectionClass(MatriculaController::class))->newInstanceWithoutConstructor();

    $rulesMethod = new ReflectionMethod($controller, 'rules');
    $rulesMethod->setAccessible(true);
    $rules = $rulesMethod->invoke($controller, true);

    expect($rules)->toHaveKey('validade_acesso');

    expect(Validator::make(['validade_acesso' => '2028-12-31'], ['validade_acesso' => $rules['validade_acesso']])->passes())->toBeTrue();
    expect(Validator::make(['validade_acesso' => null], ['validade_acesso' => $rules['validade_acesso']])->passes())->toBeTrue();
    expect(Validator::make(['validade_acesso' => 'not-a-date'], ['validade_acesso' => $rules['validade_acesso']])->fails())->toBeTrue();

    $normMethod = new ReflectionMethod($controller, 'normalizePayload');
    $normMethod->setAccessible(true);
    $normalized = $normMethod->invoke($controller, ['validade_acesso' => '   ']);
    expect($normalized['validade_acesso'])->toBeNull();
});

test('SecurityHeadersMiddleware sends strict-origin-when-cross-origin and SAMEORIGIN', function () {
    $middleware = new \App\Http\Middleware\SecurityHeadersMiddleware();
    $request = Request::create('https://cursos.incluireeducar.com.br/', 'GET');

    $response = $middleware->handle($request, fn () => response('ok', 200));

    expect($response->headers->get('X-Content-Type-Options'))->toBe('nosniff');
    expect($response->headers->get('X-Frame-Options'))->toBe('SAMEORIGIN');
    expect($response->headers->get('Referrer-Policy'))->toBe('strict-origin-when-cross-origin');
});
