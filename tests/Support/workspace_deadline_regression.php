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
foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000004_create_task_attachments.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php', '2026_12_10_000001_create_workspace_qa_workflows.php', '2026_12_11_000001_create_workspace_deadline_reminders.php', '2026_12_22_000001_create_workspace_personal_reminders.php'] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();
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

use App\Services\WorkspaceDeadlineReminders;
use Carbon\Carbon;
$checks = 0;
$check = function (bool $ok, string $message) use (&$checks) { if (!$ok) throw new RuntimeException($message); $checks++; };
$clock = fn ($time) => Carbon::setTestNow(Carbon::parse($time, 'UTC'));
$reminders = app(WorkspaceDeadlineReminders::class);
$clock('2030-03-10 03:30:00');
DB::table('task')->where('id', 100)->update(['due_date' => '2030-03-09', 'status' => 1]);
$check(!$reminders->healthy() && $reminders->run() === 0, 'First tick must warm up without alerts.');
$check($reminders->run() === 0 && !$reminders->healthy(), 'Rapid retries cannot verify a scheduler.');
$clock('2030-03-10 03:31:00');
$check($reminders->run() === 1 && $reminders->healthy(), 'Second minute tick records overdue event.');
$event = DB::table('workspace_events')->where('action', 'task_overdue')->first();
$check($event && $event->actor_id === null && json_decode($event->details, true)['system'], 'System actor must be honest and durable.');
$check(DB::table('workspace_notifications')->where('event_id', $event->id)->where('recipient_id', 2)->count() === 2, 'Assignee receives in-app and committed email outbox notice.');
$check(DB::table('workspace_notifications')->where('event_id', $event->id)->where('recipient_id', 1)->count() === 2, 'Authorized creator receives notice.');
$check(DB::table('workspace_notifications')->where('recipient_id', 5)->count() === 0, 'Foreign workspace receives no notice.');
$check($reminders->run() === 0, 'Retry emits no duplicate events.');
$history = app(App\Services\WorkspaceWorkflow::class)->describe(1, 100, 1)['history'];
$check(collect($history)->firstWhere('id', $event->id)->first_name === 'System', 'Task history shows the system actor without losing scheduled events.');
$request = Illuminate\Http\Request::create('/api/workspaces/1/notification-preferences', 'GET');
$request->setUserResolver(fn () => App\Models\User::findOrFail(2));
$preferences = fn () => app(App\Http\Controllers\Api\WorkspaceNotificationController::class)->preferences($request, 1, app(WorkspaceNotificationService::class))->getData(true)['data'];
$check($preferences()['reminders_active'] === true, 'Preferences report observed healthy scheduler.');

$clock('2030-03-10 03:35:01');
$check(!$reminders->healthy() && $preferences()['reminders_active'] === false && $reminders->run() === 0, 'Stale scheduler resets verification and API health.');
$clock('2030-03-10 03:36:01');
$check($reminders->run() === 0 && $reminders->healthy(), 'Resume needs two real-spaced ticks and remains deduplicated.');
// Same instant is the previous local day in New York, following local day in Kiritimati.
$add = function (int $id, string $timezone, string $due, array $extra = [], bool $assigned = true) {
    DB::table('task')->insert($extra + ['id' => $id, 'user_id' => 2, 'task_name' => 'Boundary '.$id, 'status' => 1, 'due_date' => $due]);
    if ($assigned) DB::table('workspace_task_assignments')->insert(['task_id' => $id, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'estimated_minutes' => 60, 'schedule_mode' => 'manual', 'timezone' => $timezone]);
};
$add(200, 'America/New_York', '2030-03-10');
$add(201, 'Pacific/Kiritimati', '2030-03-09');
$add(202, 'Asia/Karachi', '2030-03-10', ['completed_at' => '2030-03-09 12:00:00']);
$add(203, 'Asia/Karachi', '2030-03-10', ['status' => 0]);
$add(204, 'Asia/Karachi', '2030-03-10', ['deleted_at' => '2030-03-09 12:00:00']);
$add(205, 'Asia/Karachi', '2030-03-10', [], false);
$add(206, 'Asia/Karachi', '2030-03-20');
$add(207, 'Invalid/Timezone', '2030-03-10');
$check($reminders->run() === 1, 'Local-day boundary excludes future New York deadline and emits overdue Kiritimati.');
$check(DB::table('workspace_task_reminders')->where('task_id', 201)->value('kind') === 'overdue', 'Overdue based on assignment timezone.');
$check(DB::table('workspace_task_reminders')->whereIn('task_id', [200,202,203,204,205,206,207])->count() === 0, 'Future, completed, disabled, deleted, private and invalid-zone tasks excluded.');
$clock('2030-03-10 07:31:00'); $reminders->run();
$clock('2030-03-10 07:32:00');
$check($reminders->run() === 0 && !DB::table('workspace_task_reminders')->where('task_id', 200)->exists(), 'US DST spring transition does not mark today overdue.');
DB::table('workspace_notification_preferences')->insert(['workspace_id' => 1, 'user_id' => 2, 'in_app' => true, 'email' => true, 'categories' => json_encode(['deadlines' => false]), 'created_at' => now(), 'updated_at' => now()]);
$add(208, 'Asia/Karachi', '2030-03-09');
$check($reminders->run() === 1, 'New overdue work recorded.');
$check(DB::table('workspace_notifications')->where('task_id', 208)->where('recipient_id', 2)->count() === 0, 'Deadline category preference respected.');
DB::table('workspace_memberships')->where('workspace_id', 1)->where('user_id', 2)->update(['status' => 'pending']);
$add(209, 'Asia/Karachi', '2030-03-09'); $reminders->run();
$check(DB::table('workspace_notifications')->where('task_id', 209)->where('recipient_id', 2)->count() === 0, 'Revoked recipient cannot receive reminder.');
DB::table('workspace_memberships')->where('workspace_id', 1)->where('user_id', 2)->update(['status' => 'active']);
DB::table('task')->where('id', 208)->update(['due_date' => '2030-03-08']);
$check($reminders->run() === 1 && DB::table('workspace_task_reminders')->where('task_id', 208)->count() === 2, 'Changed deadline gets its own idempotency key.');
$add(210, 'Asia/Karachi', '2030-03-09'); $add(211, 'Asia/Karachi', '2030-03-09');
$check($reminders->run(1) === 1 && $reminders->run(1) === 1, 'Bounded batches make forward progress without starvation.');
$count = DB::table('workspace_events')->count();
$add(212, 'Asia/Karachi', '2030-03-09');
try { DB::transaction(function () use ($reminders) { $reminders->run(); throw new RuntimeException('rollback fixture'); }); } catch (RuntimeException $e) { if ($e->getMessage() !== 'rollback fixture') throw $e; }
$check(DB::table('workspace_events')->count() === $count && !DB::table('workspace_task_reminders')->where('task_id',212)->exists(), 'Outer rollback removes event, notices and dedup key together.');
$check($reminders->run() === 1, 'Retry after rollback is deliverable.');
$check(Illuminate\Support\Facades\Artisan::call('workspace:deadline-reminders', ['--limit' => 1]) === 0, 'Registered bounded command executes.');
$clock('2030-11-03 06:30:00'); $reminders->run();
$clock('2030-11-03 06:31:00');
$add(213, 'America/New_York', '2030-11-03'); $reminders->run();
$check(!DB::table('workspace_task_reminders')->where('task_id',213)->exists(), 'US DST repeated hour does not mark today overdue.');
$clock('2030-11-03 06:29:00');
$check(!$reminders->healthy() && !$reminders->pulse(), 'Backwards clock cannot certify scheduler.');
Carbon::setTestNow();
echo "PASS: {$checks} isolated deadline reminder checks; no persistent database or real email used.\n";
