<?php

// Runs exclusively against SQLite :memory: and Laravel's in-memory session driver.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'session.driver' => 'array', 'cache.default' => 'array', 'logging.default' => 'null']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing to use a persistent database.');
foreach ([
    '2014_10_12_000000_create_users_table.php',
    '2026_06_17_132859_create_task_table.php',
    '2026_06_27_130934_create_slot_setting_table.php',
    '2026_06_27_130953_create_holiday_table.php',
    '2026_11_23_000000_create_task_segments_table.php',
    '2026_12_03_000001_add_task_completion_and_activity_history.php',
    '2026_12_03_000002_add_task_due_date.php',
] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();

DB::table('users')->insert([
    ['id' => 1, 'first_name' => 'Test', 'last_name' => 'One', 'email' => 'one@example.test', 'password' => Hash::make('Example-pass-1')],
    ['id' => 2, 'first_name' => 'Test', 'last_name' => 'Two', 'email' => 'two@example.test', 'password' => Hash::make('Example-pass-2')],
]);

$kernel = $app->make(Kernel::class);
$cookies = [];
$checks = 0;
function verifyPhase3(bool $condition, string $message): void
{
    global $checks;
    if (!$condition) throw new RuntimeException('FAIL: '.$message);
    $checks++;
}
function callPhase3(string $method, string $path, array $payload = [])
{
    global $kernel, $cookies;
    $request = Request::create($path, $method, [], $cookies, [], [
        'HTTP_ACCEPT' => 'application/json',
        'CONTENT_TYPE' => 'application/json',
        'REMOTE_ADDR' => '127.0.0.1',
    ], json_encode($payload));
    $response = $kernel->handle($request);
    foreach ($response->headers->getCookies() as $cookie) $cookies[$cookie->getName()] = $cookie->getValue();
    $kernel->terminate($request, $response);
    return $response;
}

$response = callPhase3('GET', '/api/getTask/1');
verifyPhase3($response->getStatusCode() === 401, 'Unauthenticated task read is denied');
$response = callPhase3('POST', '/api/account/login', ['email' => 'one@example.test', 'password' => 'Example-pass-1']);
verifyPhase3($response->getStatusCode() === 200 && $response->getData(true)['success'], 'Password login succeeds');
$response = callPhase3('GET', '/api/account/session');
verifyPhase3($response->getStatusCode() === 200 && (int) $response->getData(true)['user_data']['id'] === 1, 'Session identifies the authenticated user');
$task = ['user_id' => 2, 'task_name' => 'Security test', 'due_date' => '2030-01-09', 'hour' => 1, 'start_date' => '2030-01-08', 'end_date' => '2030-01-08', 'start_time' => '10:00', 'end_time' => '11:00', 'schedule_mode' => 'manual'];
$response = callPhase3('POST', '/api/task', $task);
verifyPhase3($response->getStatusCode() === 201, 'Authenticated manual task creation succeeds: '.$response->getContent());
$taskId = $response->getData(true)['data']['task']['id'];
verifyPhase3((int) DB::table('task')->where('id', $taskId)->value('user_id') === 1, 'Client cannot choose task owner');
verifyPhase3(DB::table('task')->where('id', $taskId)->value('due_date') === '2030-01-09', 'Due date is independent of the scheduling window');
$response = callPhase3('GET', '/api/getTask/1?id=2');
verifyPhase3($response->getStatusCode() === 200 && count($response->getData(true)['data']) === 1 && (int) $response->getData(true)['data'][0]['user_id'] === 1, 'Query parameters cannot override the workspace owner');
$app->instance('env', 'production');
$response = callPhase3('POST', '/api/task/'.$taskId.'/completion', ['completed' => true]);
verifyPhase3($response->getStatusCode() === 419, 'Mutation without a CSRF token is rejected outside the testing environment');
$app->instance('env', 'testing');
verifyPhase3(DB::table('task_activities')->where('task_id', $taskId)->where('actor_id', 1)->where('action', 'created')->exists(), 'Creation records the authenticated actor');
verifyPhase3(DB::table('task_activities')->where('task_id', $taskId)->where('action', 'schedule_updated')->exists(), 'Initial schedule is recorded');
$response = callPhase3('POST', '/api/task/'.$taskId.'/update', array_replace($task, ['task_name' => 'Updated security test', 'due_date' => '2030-01-10', 'schedule_changed' => false, 'auto_schedule' => false]));
verifyPhase3($response->getStatusCode() === 200, 'Task details can be updated');
$update = DB::table('task_activities')->where('task_id', $taskId)->where('action', 'updated')->orderByDesc('id')->first();
$changes = $update ? json_decode($update->changes, true) : [];
verifyPhase3(($changes['before']['task_name'] ?? null) === 'Security test' && ($changes['after']['task_name'] ?? null) === 'Updated security test', 'Activity contains the previous and new values');
verifyPhase3(($changes['before']['due_date'] ?? null) === '2030-01-09' && ($changes['after']['due_date'] ?? null) === '2030-01-10', 'Due-date changes are recorded');
$legacyTask = $task;
unset($legacyTask['due_date']);
$response = callPhase3('POST', '/api/task/'.$taskId.'/update', array_replace($legacyTask, ['task_name' => 'Updated security test', 'start_time' => '14:00', 'end_time' => '15:00', 'schedule_changed' => true, 'auto_schedule' => false]));
verifyPhase3($response->getStatusCode() === 200, 'Task can be manually rescheduled');
verifyPhase3(DB::table('task')->where('id', $taskId)->value('due_date') === '2030-01-10', 'Legacy updates preserve the due date');
$schedule = DB::table('task_activities')->where('task_id', $taskId)->where('action', 'schedule_updated')->orderByDesc('id')->first();
$changes = $schedule ? json_decode($schedule->changes, true) : [];
verifyPhase3(($changes['before']['segments'][0]['start'] ?? null) === '10:00:00' && ($changes['after']['segments'][0]['start'] ?? null) === '14:00:00', 'Schedule activity records previous and new segments');
$activityCount = DB::table('task_activities')->count();
$response = callPhase3('POST', '/api/task/'.$taskId.'/update', array_replace($task, ['task_name' => 'Failed update', 'start_time' => '14:00', 'end_time' => '14:30', 'schedule_changed' => true, 'auto_schedule' => false]));
verifyPhase3($response->getStatusCode() === 422 && DB::table('task_activities')->count() === $activityCount, 'Rejected schedule change does not leave an activity record');
$response = callPhase3('POST', '/api/task/'.$taskId.'/delete');
verifyPhase3($response->getStatusCode() === 200 && DB::table('task_activities')->where('task_id', $taskId)->where('action', 'deleted')->exists(), 'Delete is recorded');
$response = callPhase3('POST', '/api/task/restore/'.$taskId, ['mode' => 'original']);
verifyPhase3($response->getStatusCode() === 200 && DB::table('task_activities')->where('task_id', $taskId)->where('action', 'restored')->exists(), 'Restore is recorded: '.$response->getContent());
$response = callPhase3('GET', '/api/getTask/2');
verifyPhase3($response->getStatusCode() === 404, 'Another workspace cannot be read');
$response = callPhase3('POST', '/api/task/'.$taskId.'/completion', ['completed' => true]);
verifyPhase3($response->getStatusCode() === 200 && $response->getData(true)['data']['completed_at'], 'Task can be completed');
verifyPhase3(DB::table('task_activities')->where('task_id', $taskId)->where('actor_id', 1)->where('action', 'completed')->exists(), 'Completion records the authenticated actor');
$response = callPhase3('POST', '/api/task/'.$taskId.'/completion', ['completed' => false]);
verifyPhase3($response->getStatusCode() === 200 && !$response->getData(true)['data']['completed_at'], 'Task can be reopened');
$response = callPhase3('POST', '/api/account/logout');
verifyPhase3($response->getStatusCode() === 200, 'Logout succeeds');
$response = callPhase3('GET', '/api/account/session');
verifyPhase3($response->getStatusCode() === 401, 'Logout invalidates the session');
$response = callPhase3('POST', '/api/account/login', ['email' => 'two@example.test', 'password' => 'Example-pass-2']);
verifyPhase3($response->getStatusCode() === 200 && $response->getData(true)['success'], 'Second account can sign in');
verifyPhase3(callPhase3('GET', '/api/task/'.$taskId.'/edit')->getStatusCode() === 404, 'Another user cannot edit the task');
verifyPhase3(callPhase3('POST', '/api/task/multidelete', ['id' => [$taskId]])->getStatusCode() === 404, 'Bulk deletion rejects another user’s task');
verifyPhase3(callPhase3('POST', '/api/task/multidelete', ['id' => (string) $taskId])->getStatusCode() === 404, 'Scalar bulk IDs cannot bypass ownership');
verifyPhase3(callPhase3('POST', '/api/task/'.$taskId.'/completion', ['completed' => true])->getStatusCode() === 404, 'Another user cannot complete the task');
verifyPhase3(callPhase3('POST', '/api/task/'.$taskId.'/delete')->getStatusCode() === 404, 'Another user cannot delete the task');
verifyPhase3(callPhase3('POST', '/api/task/'.$taskId.'/schedule-preview', [])->getStatusCode() === 404, 'Another user cannot preview its schedule');
verifyPhase3(callPhase3('POST', '/api/task/restore/'.$taskId, ['mode' => 'original'])->getStatusCode() === 404, 'Another user cannot restore the task');
verifyPhase3(callPhase3('POST', '/api/task/'.$taskId.'/force-delete')->getStatusCode() === 404, 'Another user cannot permanently delete the task');
verifyPhase3(count(callPhase3('GET', '/api/task-activities')->getData(true)['data']) === 0, 'Activity history is scoped to the signed-in account');
verifyPhase3(DB::table('task')->where('id', $taskId)->whereNull('deleted_at')->exists(), 'Rejected operations leave the task intact');
echo "PASS: {$checks} session, ownership, completion and activity checks (SQLite :memory:).\n";
