<?php

// Exercises the real HTTP kernel against an isolated in-memory database.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void { fwrite(STDERR, $exception->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'session.driver' => 'array', 'cache.default' => 'array', 'cache.limiter' => 'array', 'logging.default' => 'null']);
// Reflow tokens include the current minute; freeze the regression clock across previews and commits.
\Carbon\Carbon::setTestNow('2026-12-16 10:00:00');
DB::purge('sqlite');
// Preserve named limiter definitions while isolating request counters from persistent cache.
$limiter = app(\Illuminate\Cache\RateLimiter::class);
(new \ReflectionProperty($limiter, 'cache'))->setValue($limiter, app('cache')->store('array'));
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing to use a persistent database.');
foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000004_create_task_attachments.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php'] as $file) {
    (require __DIR__.'/../../database/migrations/'.$file)->up();
}
foreach (['owner', 'manager', 'lead', 'member', 'outsider'] as $index => $name) {
    DB::table('users')->insert(['id' => $index + 1, 'first_name' => $name, 'last_name' => 'Test', 'email' => $name.'@example.test', 'password' => Hash::make('Example-pass-1')]);
}
DB::table('task')->insert(['id' => 11, 'user_id' => 4, 'task_name' => 'Private work']);
$before = (array) DB::table('task')->where('id', 11)->first();
$kernel = $app->make(Kernel::class);
$cookies = [];
$checks = 0;
$call = function (?int $client, string $method, string $path, array $payload = [], int $status = 200) use ($app, $kernel, &$cookies, &$checks) {
    $app['auth']->forgetGuards();
    $request = Request::create($path, $method, [], $cookies[$client] ?? [], [], ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json', 'REMOTE_ADDR' => '127.0.0.'.($client ?? 10)], json_encode($payload));
    $response = $kernel->handle($request);
    foreach ($response->headers->getCookies() as $cookie) $cookies[$client][$cookie->getName()] = $cookie->getValue();
    $kernel->terminate($request, $response);
    if ($response->getStatusCode() !== $status) throw new RuntimeException("{$method} {$path}: expected {$status}, got {$response->getStatusCode()}".($response->exception ? ': '.$response->exception->getMessage() : ''));
    $checks++;
    return $response->getData(true)['data'] ?? null;
};

(require __DIR__.'/../../database/migrations/2026_12_16_000001_create_workspace_custom_roles.php')->up();
$assert = function (bool $ok, string $message) use (&$checks) { if (!$ok) throw new RuntimeException($message); $checks++; };
$call(null, 'GET', '/api/workspaces/1/roles', [], 401);
foreach (['owner', 'manager', 'lead', 'member', 'outsider'] as $index => $name) $call($index + 1, 'POST', '/api/account/login', ['email' => $name.'@example.test', 'password' => 'Example-pass-1']);
DB::table('workspaces')->insert([['id' => 1, 'name' => 'Roles'], ['id' => 2, 'name' => 'Other']]);
foreach ([1, 2, 3, 4] as $id) DB::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => $id, 'role' => $id === 1 ? 'owner' : 'member', 'status' => 'active']);
DB::table('departments')->insert([['id' => 1, 'workspace_id' => 1, 'name' => 'Engineering'], ['id' => 2, 'workspace_id' => 1, 'name' => 'Finance']]);
DB::table('teams')->insert([['id' => 1, 'department_id' => 1, 'name' => 'Backend'], ['id' => 2, 'department_id' => 1, 'name' => 'Frontend'], ['id' => 3, 'department_id' => 2, 'name' => 'Accounts']]);
DB::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 2, 'role' => 'member']);
DB::table('task')->insert(['id' => 101, 'user_id' => 2, 'task_name' => 'Role protected work']);
DB::table('workspace_task_assignments')->insert(['task_id' => 101, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'timezone' => 'UTC', 'estimated_minutes' => 60, 'schedule_mode' => 'manual']);
$base = '/api/workspaces/1';

$reportRole = $call(1, 'POST', $base.'/roles', ['name' => 'Capacity reporter', 'scope_type' => 'team', 'permissions' => ['reports.view'], 'expected_version' => 0])['id'];
$reportGrant = ['user_id' => 4, 'scope_id' => 1, 'expected_version' => 1];
$call(1, 'POST', $base.'/roles/'.$reportRole.'/grants', $reportGrant);
$reportWorkspace = $call(4, 'GET', $base);
$assert(count($reportWorkspace['departments'][0]['teams']) === 1 && $reportWorkspace['departments'][0]['teams'][0]['can_report'], 'Report-only team is discoverable.');
$call(4, 'GET', $base.'/teams/1/members/2/capacity?start_date=2026-12-16&end_date=2026-12-16');
$call(4, 'GET', $base.'/teams/1/tasks', [], 403);
$call(4, 'GET', $base.'/teams/2/members/2/capacity?start_date=2026-12-16&end_date=2026-12-16', [], 403);
$call(1, 'POST', $base.'/roles/'.$reportRole.'/grants', array_replace($reportGrant, ['revoke' => true]));
$call(4, 'GET', $base.'/teams/1/members/2/capacity?start_date=2026-12-16&end_date=2026-12-16', [], 403);

$call(5, 'GET', $base.'/roles', [], 404);
$call(4, 'GET', $base.'/roles', [], 403);
$definition = ['name' => 'Observer', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'reports.view'], 'expected_version' => 0];
$role = $call(1, 'POST', $base.'/roles', $definition)['id'];
$call(1, 'POST', $base.'/roles', $definition, 422);
$call(1, 'POST', $base.'/roles', array_replace($definition, ['name' => 'Owner']), 422);
$call(1, 'POST', $base.'/roles', array_replace($definition, ['name' => 'Escalation', 'permissions' => ['tasks.view', 'owner']]), 422);
$call(4, 'POST', $base.'/roles', array_replace($definition, ['name' => 'Forged role']), 403);
$grant = ['user_id' => 4, 'scope_id' => 1, 'expected_version' => 1];
$call(1, 'POST', $base.'/roles/'.$role.'/grants', $grant);
$assert(count($call(4, 'GET', $base.'/teams/1/tasks')) === 1, 'Scoped observer sees task list.');
$mine = $call(4, 'GET', '/api/workspaces/my-access?user_id=1');
$assert(count($mine) === 1 && $mine[0]['role'] === 'member' && collect($mine[0]['assigned_roles'])->contains(fn ($role) => $role['name'] === 'Observer' && $role['scope_name'] === 'Backend'), 'Own-access API returns the authenticated user’s real roles and scope, ignoring supplied user IDs.');
$call(4, 'GET', $base.'/teams/2/tasks', [], 403);
$call(4, 'POST', $base.'/teams/1/tasks/101/completion', ['completed' => true], 404);
$call(4, 'POST', $base.'/teams/1/tasks/101/delete', [], 404);
$call(4, 'POST', $base.'/teams/1/tasks/bulk-delete', ['ids' => [101]], 404);
$call(1, 'POST', $base.'/roles/'.$role.'/grants', array_replace($grant, ['user_id' => 5]), 422);
$call(1, 'POST', $base.'/roles/'.$role.'/grants', array_replace($grant, ['scope_id' => 999]), 404);
$call(1, 'POST', $base.'/roles/'.$role.'/grants', array_replace($grant, ['expected_version' => 99]), 409);
$call(1, 'POST', $base.'/roles', array_replace($definition, ['id' => $role, 'permissions' => ['tasks.view', 'tasks.complete'], 'expected_version' => 1]));
$call(4, 'POST', $base.'/teams/1/tasks/101/completion', ['completed' => true]);
$assert(DB::table('task')->where('id', 101)->value('completed_at') !== null, 'Explicit completion grant works.');
$call(1, 'POST', $base.'/roles', array_replace($definition, ['id' => $role, 'expected_version' => 1]), 409);
$call(1, 'POST', $base.'/roles/'.$role.'/grants', array_replace($grant, ['revoke' => true, 'expected_version' => 2]));
$call(4, 'GET', $base.'/teams/1/tasks', [], 403);
$call(1, 'POST', $base.'/roles/'.$role.'/grants', array_replace($grant, ['expected_version' => 2]));
$call(1, 'POST', $base.'/roles/'.$role.'/archive', ['expected_version' => 2]);
$call(4, 'GET', $base.'/teams/1/tasks', [], 403);
$assert(!DB::table('workspace_custom_role_grants')->where('role_id', $role)->exists(), 'Archive revokes grants without deleting role history.');
$assert(DB::table('workspace_events')->where('workspace_id', 1)->where('action', 'custom_role_updated')->exists(), 'Role changes are audited.');
$assert(DB::table('workspace_events')->where('workspace_id', 1)->where('actor_id', 4)->where('action', 'custom_role_created')->doesntExist(), 'Clients cannot forge role author.');

$departmentRole = $call(1, 'POST', $base.'/roles', ['name' => 'Department Observer', 'scope_type' => 'department', 'permissions' => ['tasks.view', 'reports.view'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$departmentRole.'/grants', ['user_id' => 4, 'scope_id' => 1, 'expected_version' => 1]);
$call(4, 'GET', $base.'/teams/1/tasks');
$call(4, 'GET', $base.'/teams/2/tasks');
$call(4, 'GET', $base.'/teams/3/tasks', [], 403);
$call(4, 'POST', $base.'/grants/team/1/3', ['role' => 'lead'], 403);
$call(1, 'POST', $base.'/roles/'.$departmentRole.'/archive', ['expected_version' => 1]);
$managerRole = $call(1, 'POST', $base.'/roles', ['name' => 'Scoped Coordinator', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'members.manage', 'schedule.manage'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$managerRole.'/grants', ['user_id' => 4, 'scope_id' => 1, 'expected_version' => 1]);
$call(4, 'POST', $base.'/grants/team/1/3', ['role' => 'member']);
$call(4, 'POST', $base.'/grants/team/1/3', ['role' => 'lead'], 403);
$call(4, 'POST', $base.'/grants/team/2/3', ['role' => 'member'], 403);
$call(4, 'GET', $base.'/schedule/team/1');
$call(4, 'GET', $base.'/schedule/team/2', [], 403);
$call(1, 'POST', $base.'/members/4', ['action' => 'revoke']);
$call(4, 'GET', $base.'/teams/1/tasks', [], 404);
$assert($call(4, 'GET', '/api/workspaces/my-access') === [], 'Revoked workspace roles disappear from self access.');
$assert(!DB::table('workspace_custom_role_grants')->where('workspace_id', 1)->where('user_id', 4)->exists(), 'Workspace revocation removes custom grants.');


$editor = $call(1, 'POST', $base.'/roles', ['name' => 'Scoped Editor', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'tasks.edit'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$editor.'/grants', ['user_id' => 3, 'scope_id' => 1, 'expected_version' => 1]);
$call(3, 'POST', $base.'/teams/1/tasks/101/update', ['task_name' => 'Edited by scoped editor']);
$assert(DB::table('task')->where('id', 101)->value('task_name') === 'Edited by scoped editor', 'Custom edit permission is enforced on the requested task.');
$call(3, 'POST', $base.'/teams/1/tasks/101/update', ['task_name' => 'Forbidden reschedule', 'schedule' => ['mode' => 'manual', 'start_date' => '2027-01-04', 'end_date' => '2027-01-04', 'start_time' => '10:00', 'end_time' => '11:00', 'estimated_minutes' => 60, 'expected_hash' => str_repeat('0', 64)]], 403);
$call(1, 'POST', $base.'/roles/'.$editor.'/grants', ['user_id' => 3, 'scope_id' => 1, 'expected_version' => 1, 'revoke' => true]);
$call(3, 'POST', $base.'/teams/1/tasks/101/update', ['task_name' => 'Forbidden after revocation'], 404);
$assert(DB::table('task')->where('id', 101)->value('task_name') === 'Edited by scoped editor', 'Denied changes are rolled back.');

$workspaceRole = $call(1, 'POST', $base.'/roles', ['name' => 'Workspace Observer', 'scope_type' => 'workspace', 'permissions' => ['tasks.view', 'reports.view'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$workspaceRole.'/grants', ['user_id' => 3, 'scope_id' => 2, 'expected_version' => 1], 404);
$call(1, 'POST', $base.'/roles/'.$workspaceRole.'/grants', ['user_id' => 3, 'scope_id' => 1, 'expected_version' => 1]);
$call(3, 'GET', $base.'/teams/2/tasks');
$call(3, 'GET', $base.'/teams/3/tasks');
$call(3, 'GET', '/api/workspaces/2/roles', [], 404);
$call(1, 'POST', $base.'/roles/'.$workspaceRole.'/archive', ['expected_version' => 1]);
$call(3, 'GET', $base.'/teams/3/tasks', [], 403);

$assignmentRole = $call(1, 'POST', $base.'/roles', ['name' => 'Task Coordinator', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'tasks.assign', 'tasks.delete', 'tasks.restore'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$assignmentRole.'/grants', ['user_id' => 3, 'scope_id' => 1, 'expected_version' => 1]);
$call(3, 'POST', $base.'/teams/1/tasks/101/reassign', ['assignee_id' => 3, 'expected_assignee_id' => 2]);
$assert((int) DB::table('workspace_task_assignments')->where('task_id', 101)->value('assignee_id') === 3, 'Custom assignment grant updates a task assigned to someone else.');
$call(3, 'POST', $base.'/teams/1/tasks/101/reassign', ['assignee_id' => 2, 'expected_assignee_id' => 3]);
$call(3, 'POST', $base.'/teams/1/tasks/101/delete');
$assert(DB::table('task')->where('id', 101)->value('deleted_at') !== null, 'Custom deletion grant soft deletes the authorized task.');
$call(3, 'POST', $base.'/teams/1/tasks/101/restore');
$assert(DB::table('task')->where('id', 101)->value('deleted_at') === null, 'Custom restoration grant restores authorized work.');
echo "PASS: {$checks} custom role HTTP and permission checks using SQLite :memory:.\n";
