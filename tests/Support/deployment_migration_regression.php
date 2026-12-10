<?php
// No database connection: Artisan is replaced with a recording stub.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $error): void { fwrite(STDERR, $error->getMessage()."\n"); exit(1); });
config(['logging.default' => 'null']);
$original = storage_path();
$temp = sys_get_temp_dir().'/taskorbit-deploy-test-'.bin2hex(random_bytes(8));
mkdir($temp.'/framework', 0777, true);
$app->useStoragePath($temp);
$fake = new class {
    public int $calls = 0;
    public int $exitCode = 0;
    public function output() { return "SQLSTATE[42S01]: Table already exists.\nPASSWORD=must-not-leak"; }
    public function call($command, $options) {
        if ($command !== 'migrate' || $options !== ['--force' => true, '--no-interaction' => true]) throw new RuntimeException('Unexpected migration command.');
        $this->calls++;
        return $this->exitCode;
    }
};
\Illuminate\Support\Facades\Artisan::swap($fake);
$middleware = new \App\Http\Middleware\ApplyDeploymentMigrations();
$pending = $temp.'/framework/taskorbit-deployment.json';
$result = $temp.'/framework/taskorbit-deployment-result.json';
$request = \Illuminate\Http\Request::create('/?migrate=1', 'POST', ['release' => str_repeat('e', 32)]);
$run = fn () => $middleware->handle($request, fn () => response('ok'));
$queue = fn ($release) => file_put_contents($pending, json_encode(['version' => 1, 'release' => str_repeat($release, 32)]));
try {
    if ($run()->getStatusCode() !== 200 || $fake->calls !== 0) throw new RuntimeException('Request input triggered migrations without a trusted marker.');
    $queue('a');
    if ($run()->getStatusCode() !== 200 || $fake->calls !== 1 || file_exists($pending) || json_decode(file_get_contents($result), true)['success'] !== true) throw new RuntimeException('Successful queued migration did not persist its result.');
    $run(); if ($fake->calls !== 1) throw new RuntimeException('Completed migration repeated.');
    $fake->exitCode = 1; $queue('b');
    if ($run()->getStatusCode() !== 503 || !file_exists($pending) || $fake->calls !== 2) throw new RuntimeException('Failed migration did not block the request.');
    $failure = json_decode(file_get_contents($result), true);
    if (!str_contains($failure['diagnostic']['output'], 'SQLSTATE[42S01]') || str_contains($failure['diagnostic']['output'], 'must-not-leak')) throw new RuntimeException('Private diagnostics were missing or leaked sensitive content.');
    $run(); if ($fake->calls !== 2) throw new RuntimeException('Failed release was retried on every request.');
    $fake->exitCode = 0; $queue('c'); $run();
    if ($fake->calls !== 3 || file_exists($pending)) throw new RuntimeException('New deployment could not retry pending migrations.');
    $queue('d'); $held = fopen($temp.'/framework/taskorbit-deploy-migrate.lock', 'c'); flock($held, LOCK_EX);
    if ($run()->getStatusCode() !== 503 || $fake->calls !== 3) throw new RuntimeException('Concurrent migration was not prevented.');
    flock($held, LOCK_UN); fclose($held); $run();
    file_put_contents($pending, '{}');
    if ($run()->getStatusCode() !== 503 || $fake->calls !== 4) throw new RuntimeException('Invalid marker triggered migrations.');
    echo "PASS: trusted queue, request isolation, success, failure, retry and concurrent migration locking (no database).\n";
} finally {
    $app->useStoragePath($original);
    foreach (glob($temp.'/framework/*') as $file) unlink($file);
    rmdir($temp.'/framework'); rmdir($temp);
}
