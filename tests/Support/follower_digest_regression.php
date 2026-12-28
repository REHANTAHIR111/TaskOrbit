<?php

// Delivery and revocation checks on an isolated in-memory database.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use App\Services\WorkspaceNotificationService;
use Illuminate\Support\Facades\DB;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null', 'mail.default' => 'log']);
$compiledViews = sys_get_temp_dir().'/taskorbit-digest-views';
if (!is_dir($compiledViews)) mkdir($compiledViews, 0700, true);
config(['view.compiled' => $compiledViews]);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing a persistent database.');
foreach (glob(__DIR__.'/../../database/migrations/*.php') as $file) {
    if (!str_contains($file, '2026_06_22_131215_add_deleted_at')) (require $file)->up();
}
\Carbon\Carbon::setTestNow('2026-12-26 09:00:00');
foreach ([1 => 'Owner', 2 => 'Follower'] as $id => $name) DB::table('users')->insert(['id' => $id, 'first_name' => $name, 'last_name' => 'Test', 'email' => strtolower($name).'@example.test', 'password' => 'unused']);
DB::table('workspaces')->insert(['id' => 1, 'name' => 'Digest team']);
DB::table('departments')->insert(['id' => 1, 'workspace_id' => 1, 'name' => 'Engineering']);
DB::table('teams')->insert(['id' => 1, 'department_id' => 1, 'name' => 'Backend', 'is_qa' => false]);
DB::table('workspace_memberships')->insert([['workspace_id' => 1, 'user_id' => 1, 'role' => 'owner', 'status' => 'active'], ['workspace_id' => 1, 'user_id' => 2, 'role' => 'member', 'status' => 'active']]);
DB::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 2, 'role' => 'member']);
DB::table('task')->insert(['id' => 101, 'user_id' => 2, 'task_name' => 'Digest task']);
DB::table('workspace_task_assignments')->insert(['task_id' => 101, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'timezone' => 'UTC', 'estimated_minutes' => 60, 'schedule_mode' => 'manual']);
DB::table('task_followers')->insert(['task_id' => 101, 'user_id' => 2, 'digest_mode' => 'daily', 'created_at' => now()]);
$service = app(WorkspaceNotificationService::class);
$emit = function () use ($service): void {
    $event = DB::table('workspace_events')->insertGetId(['workspace_id' => 1, 'actor_id' => 1, 'action' => 'comment_added', 'details' => '{}', 'created_at' => now()]);
    $service->notify($event, 1, 1, 101, 'comment_added', [], 'updates');
};
$emit();
if (DB::table('workspace_notifications')->where('recipient_id', 2)->where('channel', 'in_app')->count() !== 1) throw new RuntimeException('Realtime in-app notice was not queued.');
if (DB::table('workspace_notifications')->where('recipient_id', 2)->where('channel', 'digest')->count() !== 1) throw new RuntimeException('Follower digest was not queued.');
if (DB::table('workspace_notifications')->where('recipient_id', 2)->where('channel', 'email')->exists()) throw new RuntimeException('Daily follower got an immediate email.');
if ($service->deliverDigests()['sent'] !== 0) throw new RuntimeException('Digest sent before 24 hours.');
\Carbon\Carbon::setTestNow('2026-12-27 09:01:00');
$delivery = $service->deliverDigests();
if ($delivery['sent'] !== 1 || DB::table('workspace_notifications')->where('channel', 'digest')->where('delivery_status', 'sent')->count() !== 1) throw new RuntimeException('Due digest did not send: '.json_encode(['result' => $delivery, 'rows' => DB::table('workspace_notifications')->where('channel', 'digest')->get(['id', 'delivery_status', 'attempts', 'available_at'])]));
$emit();
DB::table('task_followers')->where('task_id', 101)->where('user_id', 2)->delete();
\Carbon\Carbon::setTestNow('2026-12-28 09:02:00');
if ($service->deliverDigests()['skipped'] !== 1 || DB::table('workspace_notifications')->where('channel', 'digest')->where('delivery_status', 'cancelled')->count() !== 1) throw new RuntimeException('Unfollowed digest was not cancelled.');
echo "PASS: delayed follower digest, realtime notice, delivery and unfollow cancellation on SQLite memory.\n";
