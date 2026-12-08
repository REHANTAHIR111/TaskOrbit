<?php

// Requires a separately started temporary MariaDB instance; verifies its data directory before any writes.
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

set_exception_handler(function (Throwable $exception): void { fwrite(STDERR, $exception->getMessage()."\n"); exit(1); });
$directory = getenv('TASKORBIT_MYSQL_RACE_DIR');
$port = (int) getenv('TASKORBIT_MYSQL_RACE_PORT');
$tempDir = realpath(sys_get_temp_dir());
if (!$directory || !is_dir($directory) || realpath(dirname($directory)) !== $tempDir || !str_starts_with(strtolower(basename($directory)), 'taskorbit-mysql-') || $port < 1024 || $port > 65535) throw new RuntimeException('Refusing to use an unverified MariaDB instance.');
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void { fwrite(STDERR, $exception->getMessage()."\n"); exit(1); });
config(['app.key' => 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=', 'logging.default' => 'null', 'session.driver' => 'array', 'database.default' => 'mysql', 'database.connections.mysql.url' => null, 'database.connections.mysql.host' => '127.0.0.1', 'database.connections.mysql.port' => $port, 'database.connections.mysql.database' => null, 'database.connections.mysql.username' => 'root', 'database.connections.mysql.password' => '', 'database.connections.mysql.unix_socket' => '', 'database.connections.mysql.options' => []]);
DB::purge('mysql');
$server = DB::selectOne('SELECT @@port AS port, @@datadir AS datadir');
if ((int) $server->port !== $port || strcasecmp(rtrim(str_replace('\\', '/', realpath($server->datadir)), '/'), rtrim(str_replace('\\', '/', realpath($directory)), '/')) !== 0) throw new RuntimeException('MariaDB data directory did not match the temporary instance.');
$worker = ($argv[1] ?? '') === 'worker';
if (!$worker) DB::statement('CREATE DATABASE `taskorbit_isolated_regression` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
config(['database.connections.mysql.database' => 'taskorbit_isolated_regression']);
DB::purge('mysql');

$requestFor = function (string $path, array $data) {
    $user = User::findOrFail(1);
    Auth::setUser($user);
    $request = Request::create($path, 'POST', $data);
    $request->setUserResolver(fn () => $user);
    return $request;
};
$teamStore = function (Request $request) {
    return (new WorkspaceTaskController())->store($request, 1, 1, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
};
$personalStore = function (Request $request) {
    $route = new Route('POST', 'api/task', [TaskController::class, 'store']);
    $route->bind($request);
    $request->setRouteResolver(fn () => $route);
    return (new AuthorizeTaskWorkspace())->handle($request, fn ($authorized) => (new TaskController())->store($authorized));
};
if ($worker) {
    $kind = $argv[2] ?? '';
    $date = $kind === 'personal' || $kind === 'team' ? '2030-03-04' : '2030-03-05';
    $data = ['task_name' => 'Concurrent '.$kind, 'start_date' => $date, 'end_date' => $date, 'start_time' => $kind === 'personal_later' ? '14:00' : '09:00', 'end_time' => $kind === 'personal_later' ? '15:00' : '10:00'];
    $request = $requestFor($kind === 'save_settings' ? '/api/save_slot_setting' : '/api/task', $data);
    echo "READY\n"; flush();
    if (trim((string) fgets(STDIN)) !== 'START') exit(2);
    if (str_starts_with($kind, 'personal')) {
        $request->merge(['hour' => 1, 'schedule_mode' => 'manual']);
        $response = $personalStore($request);
    } elseif ($kind === 'team' || $kind === 'team_expected') {
        $request->merge(['assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'manual']);
        if ($kind === 'team_expected') $request->merge(['expected_timezone' => 'America/New_York']);
        $response = $teamStore($request);
    } elseif ($kind === 'delete_reflow') {
        $request->merge(['expected_hash' => getenv('TASKORBIT_MYSQL_RACE_TOKEN')]);
        $response = (new WorkspaceTaskController())->commitDeletionReflow($request, 1, 1, (int) getenv('TASKORBIT_MYSQL_RACE_TASK'), app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
    } elseif ($kind === 'edit_schedule') {
        $date = getenv('TASKORBIT_MYSQL_RACE_DATE');
        $request->merge(['task_name' => 'Edited task', 'schedule' => ['mode' => 'manual', 'start_date' => $date, 'end_date' => $date, 'start_time' => '10:00', 'end_time' => '11:00', 'estimated_minutes' => 60, 'expected_hash' => getenv('TASKORBIT_MYSQL_RACE_TOKEN')]]);
        $response = (new WorkspaceTaskController())->update($request, 1, 1, (int) getenv('TASKORBIT_MYSQL_RACE_TASK'), app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
    } elseif ($kind === 'restore') {
        $response = (new WorkspaceTaskController())->restore($request, 1, 1, (int) getenv('TASKORBIT_MYSQL_RACE_TASK'), app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
    } elseif ($kind === 'restore_reflow') {
        $request->merge(['expected_hash' => getenv('TASKORBIT_MYSQL_RACE_TOKEN')]);
        $response = (new WorkspaceTaskController())->commitRestoreReflow($request, 1, 1, (int) getenv('TASKORBIT_MYSQL_RACE_TASK'), app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class));
    } elseif ($kind === 'reassign') {
        $request->merge(['assignee_id' => 2, 'expected_assignee_id' => 1]);
        $response = (new WorkspaceTaskController())->reassign($request, 1, 1, (int) getenv('TASKORBIT_MYSQL_RACE_TASK'), app(WorkspaceTaskAccess::class), app(TaskSchedulingService::class), app(TeamSchedulePolicy::class));
    } elseif ($kind === 'save_settings') {
        $request->merge(['working_days' => [1, 2, 3, 4, 5], 'start_work_time' => '09:00', 'end_work_time' => '17:00', 'start_break_time' => null, 'end_break_time' => null, 'status' => 1, 'holidays' => []]);
        $route = new Route('POST', 'api/save_slot_setting', [TaskController::class, 'saveSlotSetting']);
        $route->bind($request);
        $request->setRouteResolver(fn () => $route);
        $response = (new AuthorizeTaskWorkspace())->handle($request, fn ($authorized) => (new TaskController())->saveSlotSetting($authorized));
    } else throw new RuntimeException('Unknown worker.');
    $body = $response->getData(true);
    echo json_encode(['success' => (bool) ($body['success'] ?? false), 'status' => $response->getStatusCode()]).PHP_EOL;
    exit;
}

foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php'] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();
DB::table('users')->insert(['id' => 1, 'first_name' => 'Race', 'last_name' => 'Test', 'email' => 'race@example.test', 'password' => 'unused']);
DB::table('workspaces')->insert(['id' => 1, 'name' => 'Race']);
DB::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => 1, 'role' => 'owner', 'status' => 'active']);
DB::table('departments')->insert(['id' => 1, 'workspace_id' => 1, 'name' => 'Race']);
DB::table('teams')->insert(['id' => 1, 'department_id' => 1, 'name' => 'Race', 'is_qa' => false]);
DB::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 1, 'role' => 'lead']);
DB::table('users')->insert(['id' => 2, 'first_name' => 'Second', 'last_name' => 'User', 'email' => 'second@example.test', 'password' => 'unused']);
DB::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => 2, 'role' => 'member', 'status' => 'active']);
DB::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 2, 'role' => 'member']);
DB::table('team_schedule_policies')->insert(['workspace_id' => 1, 'settings' => json_encode(['working_days' => [1, 2, 3, 4, 5, 6, 7], 'start_work_time' => '09:00', 'end_work_time' => '17:00'], JSON_THROW_ON_ERROR)]);

$race = function (array $kinds): array {
    $processes = [];
    foreach ($kinds as $kind) {
        $pipes = [];
        $process = proc_open(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' worker '.escapeshellarg($kind), [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__, 2));
        if (!is_resource($process)) throw new RuntimeException('Could not start MariaDB worker.');
        $processes[$kind] = [$process, $pipes];
    }
    foreach ($processes as [, $pipes]) { stream_set_timeout($pipes[1], 30); if (trim((string) fgets($pipes[1])) !== 'READY') throw new RuntimeException('MariaDB worker did not reach the barrier.'); }
    foreach ($processes as [, $pipes]) { fwrite($pipes[0], "START\n"); fclose($pipes[0]); }
    $results = [];
    foreach ($processes as $kind => [$process, $pipes]) {
        $stdout = stream_get_contents($pipes[1]); $stderr = stream_get_contents($pipes[2]); fclose($pipes[1]); fclose($pipes[2]);
        if (proc_close($process) !== 0) throw new RuntimeException('MariaDB worker failed: '.trim($stderr));
        $results[$kind] = json_decode(trim($stdout), true, flags: JSON_THROW_ON_ERROR);
    }
    return $results;
};
$first = $race(['personal', 'team']);
if (count(array_filter($first, fn ($result) => $result['success'])) !== 1 || count(array_filter($first, fn ($result) => $result['status'] === 422)) !== 1) throw new RuntimeException('Competing personal/team writes were not serialized: '.json_encode($first));
$auto = ['task_name' => 'Reflow target', 'assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'automatic', 'start_date' => '2030-03-05', 'end_date' => '2030-03-05'];
$target = $teamStore($requestFor('/api/workspaces/1/teams/1/tasks', $auto))->getData(true)['data']['id'];
$auto['task_name'] = 'Reflow later';
$later = $teamStore($requestFor('/api/workspaces/1/teams/1/tasks', $auto))->getData(true)['data']['id'];
$preview = (new WorkspaceTaskController())->previewDeletionReflow($requestFor('/api/workspaces/1/teams/1/tasks/'.$target.'/delete-reflow-preview', []), 1, 1, $target, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class))->getData(true);
if (count($preview['data']['moved'] ?? []) !== 1) throw new RuntimeException('Could not prepare a reflow preview.');
putenv('TASKORBIT_MYSQL_RACE_TOKEN='.$preview['data']['expected_hash']);
putenv('TASKORBIT_MYSQL_RACE_TASK='.$target);
config(['database.connections.mysql_monitor' => config('database.connections.mysql')]);
DB::beginTransaction();
DB::table('users')->where('id', 1)->lockForUpdate()->first();
$pipes = [];
$waitingProcess = proc_open(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' worker delete_reflow', [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__, 2));
if (!is_resource($waitingProcess)) throw new RuntimeException('Could not start waiting reflow worker.');
stream_set_timeout($pipes[1], 30);
if (trim((string) fgets($pipes[1])) !== 'READY') throw new RuntimeException('Waiting reflow worker did not reach the barrier.');
fwrite($pipes[0], "START\n"); fclose($pipes[0]);
$waiting = false;
for ($attempt = 0; $attempt < 100; $attempt++) {
    if ((int) DB::connection('mysql_monitor')->selectOne('SELECT COUNT(*) AS count FROM information_schema.INNODB_LOCK_WAITS')->count > 0) { $waiting = true; break; }
    usleep(100000);
}
if (!$waiting) throw new RuntimeException('Reflow did not wait for the assignee lock.');
$external = DB::table('task')->insertGetId(['user_id' => 1, 'task_name' => 'Concurrent committed occupancy']);
DB::table('task_segments')->insert(['task_id' => $external, 'segment_date' => '2030-03-05', 'start_time' => '15:00:00', 'end_time' => '16:00:00', 'allocated_minutes' => 60, 'sequence' => 1]);
DB::commit();
$stdout = stream_get_contents($pipes[1]); $stderr = stream_get_contents($pipes[2]); fclose($pipes[1]); fclose($pipes[2]);
if (proc_close($waitingProcess) !== 0) throw new RuntimeException('Waiting reflow worker failed: '.trim($stderr));
$waitingResult = json_decode(trim($stdout), true, flags: JSON_THROW_ON_ERROR);
if ($waitingResult['success'] || $waitingResult['status'] !== 409 || DB::table('task')->where('id', $target)->value('deleted_at') !== null) throw new RuntimeException('Reflow accepted a snapshot that changed while it waited for the assignee lock.');
$preview = (new WorkspaceTaskController())->previewDeletionReflow($requestFor('/api/workspaces/1/teams/1/tasks/'.$target.'/delete-reflow-preview', []), 1, 1, $target, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class))->getData(true);
putenv('TASKORBIT_MYSQL_RACE_TOKEN='.$preview['data']['expected_hash']);
$second = $race(['personal_later', 'delete_reflow']);
if (!$second['personal_later']['success'] || (!$second['delete_reflow']['success'] && $second['delete_reflow']['status'] !== 409)) throw new RuntimeException('Concurrent reflow did not commit or reject a stale snapshot: '.json_encode($second));
$lockAndChange = function (string $kind, int $lockedUser, string $date, string $start, string $end): array {
    DB::beginTransaction();
    DB::table('users')->where('id', $lockedUser)->lockForUpdate()->first();
    $pipes = [];
    $process = proc_open(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' worker '.escapeshellarg($kind), [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, dirname(__DIR__, 2));
    if (!is_resource($process)) throw new RuntimeException('Could not start waiting mutation worker.');
    stream_set_timeout($pipes[1], 30);
    if (trim((string) fgets($pipes[1])) !== 'READY') throw new RuntimeException('Mutation worker did not reach the barrier.');
    fwrite($pipes[0], "START\n"); fclose($pipes[0]);
    $waiting = false;
    for ($attempt = 0; $attempt < 100; $attempt++) {
        if ((int) DB::connection('mysql_monitor')->selectOne('SELECT COUNT(*) AS count FROM information_schema.INNODB_LOCK_WAITS')->count > 0) { $waiting = true; break; }
        usleep(100000);
    }
    if (!$waiting) throw new RuntimeException('Mutation did not wait for the assignee lock.');
    $id = DB::table('task')->insertGetId(['user_id' => $lockedUser, 'task_name' => 'Committed while waiting']);
    DB::table('task_segments')->insert(['task_id' => $id, 'segment_date' => $date, 'start_time' => $start, 'end_time' => $end, 'allocated_minutes' => 60, 'sequence' => 1]);
    DB::commit();
    $stdout = stream_get_contents($pipes[1]); $stderr = stream_get_contents($pipes[2]); fclose($pipes[1]); fclose($pipes[2]);
    if (proc_close($process) !== 0) throw new RuntimeException('Waiting mutation worker failed: '.trim($stderr));
    return json_decode(trim($stdout), true, flags: JSON_THROW_ON_ERROR);
};
$makeManual = function (string $date) use ($teamStore, $requestFor): int {
    $response = $teamStore($requestFor('/api/workspaces/1/teams/1/tasks', ['task_name' => 'Manual target', 'assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'manual', 'start_date' => $date, 'end_date' => $date, 'start_time' => '09:00', 'end_time' => '10:00']));
    if ($response->getStatusCode() !== 201) throw new RuntimeException('Could not create concurrency fixture.');
    return $response->getData(true)['data']['id'];
};
$editDate = '2030-03-06'; $editTask = $makeManual($editDate);
$edit = (new WorkspaceTaskController())->edit($requestFor('/api/workspaces/1/teams/1/tasks/'.$editTask.'/edit', []), 1, 1, $editTask, app(WorkspaceTaskAccess::class))->getData(true);
putenv('TASKORBIT_MYSQL_RACE_TASK='.$editTask); putenv('TASKORBIT_MYSQL_RACE_TOKEN='.$edit['schedule_hash']); putenv('TASKORBIT_MYSQL_RACE_DATE='.$editDate);
$editResult = $lockAndChange('edit_schedule', 1, $editDate, '10:00:00', '11:00:00');
if ($editResult['success'] || $editResult['status'] !== 409 || substr(DB::table('task_segments')->where('task_id', $editTask)->value('start_time'), 0, 5) !== '09:00') throw new RuntimeException('Edit accepted stale occupancy after waiting.');
$restoreDate = '2030-03-07'; $restoreTask = $makeManual($restoreDate);
(new WorkspaceTaskController())->remove($requestFor('/api/workspaces/1/teams/1/tasks/'.$restoreTask.'/delete', []), 1, 1, $restoreTask, app(WorkspaceTaskAccess::class));
putenv('TASKORBIT_MYSQL_RACE_TASK='.$restoreTask);
$restoreResult = $lockAndChange('restore', 1, $restoreDate, '09:00:00', '10:00:00');
if ($restoreResult['success'] || $restoreResult['status'] !== 422 || DB::table('task')->where('id', $restoreTask)->value('deleted_at') === null) throw new RuntimeException('Restore ignored occupancy committed while it waited.');
$reassignDate = '2030-03-08'; $reassignTask = $makeManual($reassignDate);
putenv('TASKORBIT_MYSQL_RACE_TASK='.$reassignTask);
$reassignResult = $lockAndChange('reassign', 2, $reassignDate, '09:00:00', '10:00:00');
if ($reassignResult['success'] || $reassignResult['status'] !== 422 || (int) DB::table('workspace_task_assignments')->where('task_id', $reassignTask)->value('assignee_id') !== 1) throw new RuntimeException('Reassignment ignored occupancy committed while it waited.');
$restoreFlowDate = '2030-03-09'; $restoreFlowTarget = $makeManual($restoreFlowDate);
(new WorkspaceTaskController())->remove($requestFor('/api/workspaces/1/teams/1/tasks/'.$restoreFlowTarget.'/delete', []), 1, 1, $restoreFlowTarget, app(WorkspaceTaskAccess::class));
$restoreFlowInput = ['task_name' => 'Restore conflicting automatic', 'assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'automatic', 'start_date' => $restoreFlowDate, 'end_date' => $restoreFlowDate];
$teamStore($requestFor('/api/workspaces/1/teams/1/tasks', $restoreFlowInput));
$restoreFlowPreview = (new WorkspaceTaskController())->previewRestoreReflow($requestFor('/api/workspaces/1/teams/1/tasks/'.$restoreFlowTarget.'/restore-reflow-preview', []), 1, 1, $restoreFlowTarget, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class))->getData(true);
putenv('TASKORBIT_MYSQL_RACE_TASK='.$restoreFlowTarget); putenv('TASKORBIT_MYSQL_RACE_TOKEN='.$restoreFlowPreview['data']['expected_hash']);
$restoreFlowResult = $lockAndChange('restore_reflow', 1, $restoreFlowDate, '15:00:00', '16:00:00');
if ($restoreFlowResult['success'] || $restoreFlowResult['status'] !== 409 || DB::table('task')->where('id', $restoreFlowTarget)->value('deleted_at') === null) throw new RuntimeException('Restore reflow accepted stale occupancy after waiting.');
$settingsResult = $lockAndChange('save_settings', 1, '2030-03-10', '14:00:00', '15:00:00');
if (!$settingsResult['success'] || DB::table('slot_setting')->where('user_id', 1)->value('start_work_time') !== '09:00:00') throw new RuntimeException('Personal working hours did not serialize with scheduling.');
$nyPolicy = ['timezone' => 'America/New_York', 'working_days' => [1, 2, 3, 4, 5, 6, 7], 'start_work_time' => '09:00', 'end_work_time' => '17:00'];
DB::table('team_schedule_policies')->where('workspace_id', 1)->update(['settings' => json_encode($nyPolicy, JSON_THROW_ON_ERROR)]);
$zoneDate = '2030-03-12'; $zoneInput = ['task_name' => 'Zoned target', 'assignee_id' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'automatic', 'start_date' => $zoneDate, 'end_date' => $zoneDate];
$zoneTarget = $teamStore($requestFor('/api/workspaces/1/teams/1/tasks', $zoneInput))->getData(true)['data']['id'];
$zoneInput['task_name'] = 'Zoned later'; $teamStore($requestFor('/api/workspaces/1/teams/1/tasks', $zoneInput));
$zonePreview = (new WorkspaceTaskController())->previewDeletionReflow($requestFor('/api/workspaces/1/teams/1/tasks/'.$zoneTarget.'/delete-reflow-preview', []), 1, 1, $zoneTarget, app(WorkspaceTaskAccess::class), app(TeamSchedulePolicy::class), app(TaskSchedulingService::class))->getData(true);
putenv('TASKORBIT_MYSQL_RACE_TASK='.$zoneTarget); putenv('TASKORBIT_MYSQL_RACE_TOKEN='.$zonePreview['data']['expected_hash']);
$zoneResult = $lockAndChange('delete_reflow', 1, $zoneDate, '22:00:00', '23:00:00');
if ($zoneResult['success'] || $zoneResult['status'] !== 409 || DB::table('task')->where('id', $zoneTarget)->value('deleted_at') !== null) throw new RuntimeException('Timezone reflow accepted stale occupancy after waiting.');
DB::beginTransaction();
DB::table('workspaces')->where('id', 1)->lockForUpdate()->first();
$timezonePipes = [];
$timezoneProcess = proc_open(escapeshellarg(PHP_BINARY).' '.escapeshellarg(__FILE__).' worker team_expected', [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $timezonePipes, dirname(__DIR__, 2));
if (!is_resource($timezoneProcess)) throw new RuntimeException('Could not start timezone worker.');
stream_set_timeout($timezonePipes[1], 30);
if (trim((string) fgets($timezonePipes[1])) !== 'READY') throw new RuntimeException('Timezone worker did not reach the barrier.');
fwrite($timezonePipes[0], "START\n"); fclose($timezonePipes[0]);
$timezoneWaiting = false;
for ($attempt = 0; $attempt < 100; $attempt++) {
    if ((int) DB::connection('mysql_monitor')->selectOne('SELECT COUNT(*) AS count FROM information_schema.INNODB_LOCK_WAITS')->count > 0) { $timezoneWaiting = true; break; }
    usleep(100000);
}
if (!$timezoneWaiting) throw new RuntimeException('Team creation did not wait for the workspace lock.');
DB::table('team_member_schedule_policies')->insert(['team_id' => 1, 'user_id' => 1, 'settings' => json_encode(['timezone' => 'Europe/London'], JSON_THROW_ON_ERROR)]);
DB::commit();
$timezoneOutput = stream_get_contents($timezonePipes[1]); $timezoneError = stream_get_contents($timezonePipes[2]); fclose($timezonePipes[1]); fclose($timezonePipes[2]);
if (proc_close($timezoneProcess) !== 0) throw new RuntimeException('Timezone worker failed: '.trim($timezoneError));
$timezoneResult = json_decode(trim($timezoneOutput), true, flags: JSON_THROW_ON_ERROR);
if ($timezoneResult['success'] || $timezoneResult['status'] !== 409 || DB::table('task')->where('task_name', 'Concurrent team_expected')->exists()) throw new RuntimeException('Task creation accepted an outdated assignee timezone.');
$overlaps = DB::table('task_segments as a')->join('task as ta', 'ta.id', '=', 'a.task_id')->join('task_segments as b', function ($join) { $join->on('b.segment_date', '=', 'a.segment_date')->whereColumn('b.id', '>', 'a.id'); })->join('task as tb', 'tb.id', '=', 'b.task_id')->where('ta.user_id', 1)->where('tb.user_id', 1)->whereNull('ta.deleted_at')->whereNull('tb.deleted_at')->whereColumn('a.start_time', '<', 'b.end_time')->whereColumn('a.end_time', '>', 'b.start_time')->count();
if ($overlaps !== 0) throw new RuntimeException('Concurrent MariaDB writes created an overlap.');
echo "PASS: isolated MariaDB serialized personal/team creation, settings, edit, restore, reassignment, and reflow lock waits.\n";
