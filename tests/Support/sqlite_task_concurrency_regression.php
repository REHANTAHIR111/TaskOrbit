<?php

// Runs independent processes against a newly created temporary SQLite file only.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use App\Http\Controllers\Api\TaskController;
use App\Http\Controllers\Api\WorkspaceTaskController;
use App\Http\Middleware\AuthorizeTaskWorkspace;
use App\Models\User;
use App\Services\TaskSchedulingService;
use App\Services\TeamSchedulePolicy;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;

$worker = ($argv[1] ?? '') === 'worker';
$database = $worker ? getenv('TASKORBIT_SQLITE_RACE_DB') : tempnam(sys_get_temp_dir(), 'tor');
$tempDir = realpath(sys_get_temp_dir());
if (!$database || !is_file($database) || realpath(dirname($database)) !== $tempDir || !str_starts_with(strtolower(basename($database)), 'tor')) {
    throw new RuntimeException('Refusing to use a database outside a newly created tor temporary file.');
}
if (!$worker) {
    putenv('TASKORBIT_SQLITE_RACE_DB='.$database);
    register_shutdown_function(function () use ($database) {
        foreach ([$database, $database.'-journal', $database.'-wal', $database.'-shm'] as $file) if (is_file($file)) @unlink($file);
    });
}
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => $database, 'app.key' => 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'logging.default' => 'null', 'session.driver' => 'array']);
DB::purge('sqlite');
if (realpath(DB::connection()->getDatabaseName()) !== realpath($database)) throw new RuntimeException('Unexpected SQLite database.');
DB::statement('PRAGMA busy_timeout=5000');

if ($worker) {
    $user = User::findOrFail(1);
    Auth::setUser($user);
    $kind = $argv[2] ?? '';
    $data = ['task_name' => 'Concurrent '.$kind, 'start_date' => '2030-03-04', 'end_date' => '2030-03-04', 'start_time' => '09:00', 'end_time' => '10:00'];
    $request = Request::create('/api/task', 'POST', $data);
    $request->setUserResolver(fn () => $user);
    echo "READY\n";
    flush();
    if (trim((string) fgets(STDIN)) !== 'START') exit(2);
    try {
        if ($kind === 'personal') {
            $request->merge(['hour' => 1, 'schedule_mode' => 'manual']);
            $route = new Route('POST', 'api/task', [TaskController::class, 'store']);
            $route->bind($request);
            $request->setRouteResolver(fn () => $route);
            $response = (new AuthorizeTaskWorkspace())->handle($request, fn ($authorized) => (new TaskController())->store($authorized));
        } elseif ($kind === 'team') {
            $request->merge(['assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'manual']);
            $response = (new WorkspaceTaskController())->store($request, 1, 1, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
        } else {
            throw new RuntimeException('Unknown worker.');
        }
        $body = $response->getData(true);
        $success = (bool) ($body['success'] ?? false);
        $status = $response->getStatusCode();
        $locked = !$success && str_contains(strtolower((string) ($body['message'] ?? '')), 'database is locked');
        if (!$success && !$locked && !in_array($status, [409, 422], true)) throw new RuntimeException('Worker returned an unexpected failure status: '.$status.' '.($body['message'] ?? ''));
        echo json_encode(['success' => $success, 'status' => $status, 'locked' => $locked]).PHP_EOL;
    } catch (Throwable $exception) {
        if (!str_contains(strtolower($exception->getMessage()), 'database is locked')) throw $exception;
        echo json_encode(['success' => false, 'status' => 'sqlite_locked']).PHP_EOL;
    }
    exit;
}

foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php'] as $file) {
    (require __DIR__.'/../../database/migrations/'.$file)->up();
}
DB::table('users')->insert(['id' => 1, 'first_name' => 'Race', 'last_name' => 'Test', 'email' => 'race@example.test', 'password' => 'unused']);
DB::table('workspaces')->insert(['id' => 1, 'name' => 'Race']);
DB::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => 1, 'role' => 'owner', 'status' => 'active']);
DB::table('departments')->insert(['id' => 1, 'workspace_id' => 1, 'name' => 'Race']);
DB::table('teams')->insert(['id' => 1, 'department_id' => 1, 'name' => 'Race', 'is_qa' => false]);
DB::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 1, 'role' => 'lead']);

$processes = [];
foreach (['personal', 'team'] as $kind) {
    $command = escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' worker '.escapeshellarg($kind);
    $pipes = [];
    $process = proc_open($command, [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__, 2));
    if (!is_resource($process)) throw new RuntimeException('Could not start concurrency worker.');
    $processes[] = [$process, $pipes];
}
foreach ($processes as [, $pipes]) {
    stream_set_timeout($pipes[1], 30);
    if (trim((string) fgets($pipes[1])) !== 'READY') throw new RuntimeException('Worker did not reach the start barrier.');
}
foreach ($processes as [, $pipes]) { fwrite($pipes[0], "START\n"); fclose($pipes[0]); }
$results = [];
foreach ($processes as [$process, $pipes]) {
    $stdout = stream_get_contents($pipes[1]);
    $stderr = stream_get_contents($pipes[2]);
    fclose($pipes[1]); fclose($pipes[2]);
    if (proc_close($process) !== 0) throw new RuntimeException('Concurrency worker failed: '.trim($stderr));
    try { $results[] = json_decode(trim($stdout), true, flags: JSON_THROW_ON_ERROR); }
    catch (JsonException) { throw new RuntimeException('Worker returned invalid output: '.substr(trim($stdout), 0, 400)); }
}
$successes = count(array_filter($results, fn ($result) => $result['success']));
$active = DB::table('task')->where('user_id', 1)->whereNull('deleted_at')->count();
$segments = DB::table('task_segments')->count();
if ($successes !== 1 || $active !== 1 || $segments !== 1) throw new RuntimeException('Concurrent personal/team writes produced an unexpected result: '.json_encode(compact('results', 'active', 'segments')));
echo "PASS: independent concurrent personal/team writes did not create overlapping tasks (temporary SQLite file).\n";
