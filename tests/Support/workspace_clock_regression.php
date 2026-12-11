<?php

// Real authenticated HTTP kernel; all database writes are SQLite :memory: only.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use App\Services\WorkspaceNotificationService;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $error): void { fwrite(STDERR, $error->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'session.driver' => 'array', 'cache.default' => 'array', 'cache.limiter' => 'array', 'logging.default' => 'null']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing to use a persistent database.');
foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000004_create_task_attachments.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php', '2026_12_10_000001_create_workspace_qa_workflows.php'] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();
foreach ([1 => 'owner', 2 => 'developer', 3 => 'qa-lead', 4 => 'reviewer', 5 => 'outsider', 6 => 'teammate'] as $id => $name) DB::table('users')->insert(['id' => $id, 'first_name' => $name, 'last_name' => 'Test', 'email' => $name.'@example.test', 'password' => Hash::make('Example-pass-1')]);
DB::table('workspaces')->insert([['id' => 1, 'name' => 'Engineering'], ['id' => 2, 'name' => 'Other']]);
foreach ([1, 2, 3, 4, 6] as $id) DB::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => $id, 'role' => $id === 1 ? 'owner' : 'member', 'status' => 'active']);
DB::table('workspace_memberships')->insert(['workspace_id' => 2, 'user_id' => 5, 'role' => 'owner', 'status' => 'active']);
DB::table('departments')->insert([['id' => 1, 'workspace_id' => 1, 'name' => 'Development'], ['id' => 2, 'workspace_id' => 1, 'name' => 'QA'], ['id' => 3, 'workspace_id' => 2, 'name' => 'Other']]);
DB::table('teams')->insert([['id' => 1, 'department_id' => 1, 'name' => 'Dev', 'is_qa' => false], ['id' => 2, 'department_id' => 2, 'name' => 'Review', 'is_qa' => true], ['id' => 3, 'department_id' => 3, 'name' => 'Foreign QA', 'is_qa' => true]]);
DB::table('team_memberships')->insert([['team_id' => 1, 'user_id' => 2, 'role' => 'member'], ['team_id' => 1, 'user_id' => 6, 'role' => 'member'], ['team_id' => 2, 'user_id' => 3, 'role' => 'lead'], ['team_id' => 2, 'user_id' => 4, 'role' => 'member']]);
DB::table('task')->insert([['id' => 100, 'user_id' => 2, 'task_name' => 'Team implementation'], ['id' => 101, 'user_id' => 2, 'task_name' => 'Private task']]);
DB::table('workspace_task_assignments')->insert(['task_id' => 100, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'manual', 'timezone' => 'Asia/Karachi']);
$private = DB::table('task')->where('id', 101)->first();
$kernel = $app->make(Kernel::class); $cookies = []; $checks = 0;
$check = function (bool $value, string $message) use (&$checks) { if (!$value) throw new RuntimeException($message); $checks++; };
$call = function (?int $client, string $method, string $path, array $payload = [], int $status = 200) use ($app, $kernel, &$cookies, &$checks) {
    $app['auth']->forgetGuards();
    $request = Request::create($path, $method, [], $cookies[$client] ?? [], [], ['HTTP_ACCEPT' => 'application/json', 'HTTP_X_XSRF_TOKEN' => rawurldecode($cookies[$client]['XSRF-TOKEN'] ?? ''), 'CONTENT_TYPE' => 'application/json', 'REMOTE_ADDR' => '127.0.0.'.($client ?? 10)], json_encode($payload));
    $response = $kernel->handle($request);
    foreach ($response->headers->getCookies() as $cookie) $cookies[$client][$cookie->getName()] = $cookie->getValue();
    $kernel->terminate($request, $response);
    if ($response->getStatusCode() !== $status) throw new RuntimeException("{$method} {$path}: expected {$status}, got {$response->getStatusCode()}".($response->exception ? ': '.$response->exception->getMessage() : ': '.$response->getContent()));
    $checks++;
    return $response->getData(true)['data'] ?? null;
};

config(['mail.default' => 'array']);
$base = '/api/workspaces/1'; $tasks = $base.'/teams/1/tasks';
$call(1, 'POST', '/api/account/login', ['email' => 'owner@example.test', 'password' => 'Example-pass-1']);
$call(2, 'POST', '/api/account/login', ['email' => 'developer@example.test', 'password' => 'Example-pass-1']);
$call(1, 'POST', $base.'/schedule/workspace/1', ['settings' => ['timezone' => 'Asia/Karachi', 'working_days' => [1,2,3,4,5], 'start_work_time' => '09:00', 'end_work_time' => '18:00']]);
\Carbon\Carbon::setTestNow(\Carbon\Carbon::parse('2030-03-18 19:00:00', 'Asia/Karachi'));
$input = ['task_name' => 'After hours', 'assignee_id' => 2, 'estimated_minutes' => 60, 'schedule_mode' => 'automatic', 'start_date' => '2030-03-18', 'end_date' => '2030-03-19'];
$id = $call(2, 'POST', $tasks, $input, 201)['id'];
$row = DB::table('task')->where('id',$id)->first();
$check(substr($row->start_date,0,10)==='2030-03-19' && substr($row->start_time,0,5)==='09:00', 'After hours advances to the next working day.');
$input['end_date'] = '2030-03-18'; $call(2, 'POST', $tasks, $input, 422);
\Carbon\Carbon::setTestNow(\Carbon\Carbon::parse('2030-03-20 10:15:30', 'Asia/Karachi'));
$input['start_date'] = $input['end_date'] = '2030-03-20';
$id2 = $call(2, 'POST', $tasks, $input, 201)['id'];
$check(substr(DB::table('task')->where('id',$id2)->value('start_time'),0,5)==='10:16', 'During working hours starts at the next current minute.');
$app['auth']->forgetGuards();
$request = Request::create($tasks.'/'.$id.'/edit','GET', [], $cookies[2], [], ['HTTP_ACCEPT'=>'application/json']);
$response=$kernel->handle($request); $kernel->terminate($request,$response);
$check($response->getStatusCode()===200,'Editor loads for the authenticated assignee.');
$hash=$response->getData(true)['schedule_hash'];
$call(2,'POST',$tasks.'/'.$id.'/update',['task_name'=>'Edited automatically','schedule'=>['mode'=>'automatic','start_date'=>'2030-03-20','end_date'=>'2030-03-20','estimated_minutes'=>60,'expected_hash'=>$hash]]);
$check(substr(DB::table('task')->where('id',$id)->value('start_time'),0,5)==='11:16','Automatic edit honors clock and occupied time.');
$manual=$input; $manual['task_name']='Manual historical time'; $manual['schedule_mode']='manual'; $manual['start_time']='08:00'; $manual['end_time']='09:00';
$manualId=$call(2,'POST',$tasks,$manual,201)['id'];
$check(substr(DB::table('task')->where('id',$manualId)->value('start_time'),0,5)==='08:00','Explicit manual timing remains unchanged.');
$call(1,'POST',$base.'/schedule/workspace/1',['settings'=>['timezone'=>'America/New_York','working_days'=>[1,2,3,4,5],'start_work_time'=>'09:00','end_work_time'=>'18:00']]);
\Carbon\Carbon::setTestNow(\Carbon\Carbon::parse('2030-03-21 19:00:00','America/New_York'));
$input['start_date']='2030-03-21'; $input['end_date']='2030-03-22';
$zonedId=$call(2,'POST',$tasks,$input,201)['id'];
$segment=DB::table('task_segments')->where('task_id',$zonedId)->first();
$check($segment->starts_at_utc==='2030-03-22 13:00:00','Different timezone automatic assignment advances past elapsed hours using UTC.');
\Carbon\Carbon::setTestNow();
echo "PASS: {$checks} isolated current-time scheduling HTTP checks; no persistent data or real mail.\n";
