<?php

// Scope and ownership checks against SQLite memory only.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use App\Http\Controllers\Api\TaskSavedViewController;
use App\Models\User;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing non-isolated database.');
foreach (glob(__DIR__.'/../../database/migrations/*.php') as $file) {
    if (!str_contains($file, '2026_06_22_131215_add_deleted_at')) (require $file)->up();
}
foreach ([1, 2, 3] as $id) DB::table('users')->insert(['id' => $id, 'first_name' => 'User', 'last_name' => $id, 'email' => "user$id@example.test", 'password' => 'unused']);
DB::table('workspaces')->insert(['id' => 1, 'name' => 'Views']);
DB::table('departments')->insert(['id' => 1, 'workspace_id' => 1, 'name' => 'Planning']);
DB::table('teams')->insert(['id' => 1, 'department_id' => 1, 'name' => 'Team', 'is_qa' => false]);
DB::table('workspace_memberships')->insert([['workspace_id' => 1, 'user_id' => 1, 'role' => 'owner', 'status' => 'active'], ['workspace_id' => 1, 'user_id' => 2, 'role' => 'member', 'status' => 'active']]);
DB::table('team_memberships')->insert([['team_id' => 1, 'user_id' => 1, 'role' => 'lead'], ['team_id' => 1, 'user_id' => 2, 'role' => 'member']]);
$controller = new TaskSavedViewController();
$access = app(WorkspaceTaskAccess::class);
$request = function (int $actor, string $method, array $data = []): Request {
    $request = Request::create('/api/task-saved-views', $method, $data);
    $request->setUserResolver(fn () => User::findOrFail($actor));
    return $request;
};
$expectDenied = function (callable $action): void {
    try { $action(); } catch (HttpExceptionInterface|ValidationException $error) { return; }
    throw new RuntimeException('Expected a scope or validation denial.');
};
$team = ['workspace' => 1, 'team' => 1];
$saved = $controller->store($request(1, 'POST', $team + ['name' => 'Team priorities', 'visibility' => 'shared', 'definition' => ['search' => 'urgent', 'assignee_id' => '2', 'sort' => 'priority', 'secondary_sort' => 'due_date', 'secondary_direction' => 'asc', 'group_by' => 'assignee', 'rule_mode' => 'any', 'rules' => [['field' => 'priority', 'operator' => 'equals', 'value' => 'high']], 'layout' => ['hidden' => ['due_date'], 'order' => ['priority', 'due_date'], 'compact' => true, 'pinned' => true, 'pinnedAssignee' => true, 'widths' => ['task_name' => 240]]]]), $access)->getData(true);
$id = $saved['data']['id'];
$expectDenied(fn () => $controller->store($request(1, 'POST', $team + ['name' => 'Team priorities', 'visibility' => 'personal', 'definition' => []]), $access));
if (DB::table('task_saved_views')->where('owner_id', 1)->where('team_id', 1)->count() !== 1) throw new RuntimeException('A duplicate saved-view name created another row in the same scope.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['rules'][0]['value'] !== 'high') throw new RuntimeException('Advanced filter rule did not persist for the shared view.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['layout']['compact'] !== true) throw new RuntimeException('Column layout did not persist for the shared view.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['layout']['pinnedAssignee'] !== true) throw new RuntimeException('Pinned assignee column did not persist.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['layout']['widths']['task_name'] !== 240) throw new RuntimeException('Pinned and resized column settings did not persist.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['secondary_sort'] !== 'due_date') throw new RuntimeException('Second sort did not persist for the shared view.');
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['group_by'] !== 'assignee') throw new RuntimeException('Task grouping did not persist for the shared view.');
if ((int) $controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['definition']['assignee_id'] !== 2) throw new RuntimeException('Assignee filter did not persist for the shared view.');
$expectDenied(fn () => $controller->store($request(1, 'POST', $team + ['name' => 'Invalid rule', 'visibility' => 'personal', 'definition' => ['rules' => [['field' => 'hidden', 'operator' => 'equals', 'value' => 'x']]]]), $access));
if ($controller->index($request(2, 'GET', $team), $access)->getData(true)['data'][0]['id'] !== $id) throw new RuntimeException('Active team member cannot see shared view.');
$controller->store($request(2, 'POST', $team + ['name' => 'Mine', 'visibility' => 'personal', 'definition' => ['filter' => 'pending']]), $access);
if (count($controller->index($request(1, 'GET', $team), $access)->getData(true)['data']) !== 1) throw new RuntimeException('Personal team view leaked to another member.');
$expectDenied(fn () => $controller->store($request(2, 'POST', $team + ['name' => 'Unauthorized share', 'visibility' => 'shared', 'definition' => []]), $access));
$expectDenied(fn () => $controller->destroy($request(2, 'POST', $team), $id, $access));
DB::table('workspace_memberships')->where('user_id', 2)->update(['role' => 'admin']);
DB::table('team_memberships')->where('user_id', 2)->update(['role' => 'lead']);
$otherShared = $controller->store($request(2, 'POST', $team + ['name' => 'Former lead shared view', 'visibility' => 'shared', 'definition' => ['filter' => 'all']]), $access)->getData(true)['data']['id'];
$otherPersonal = $controller->store($request(2, 'POST', $team + ['name' => 'Former lead private view', 'visibility' => 'personal', 'definition' => ['filter' => 'all']]), $access)->getData(true)['data']['id'];
DB::table('workspace_memberships')->where('user_id', 2)->update(['status' => 'revoked']);
$expectDenied(fn () => $controller->destroy($request(1, 'POST', $team), $otherPersonal, $access));
$controller->destroy($request(1, 'POST', $team), $otherShared, $access);
if (DB::table('task_saved_views')->where('id', $otherShared)->exists()) throw new RuntimeException('Team manager could not remove another creator’s shared view.');
DB::table('workspace_memberships')->where('user_id', 2)->update(['role' => 'member', 'status' => 'active']);
DB::table('team_memberships')->where('user_id', 2)->update(['role' => 'member']);
$expectDenied(fn () => $controller->index($request(3, 'GET', $team), $access));
$qaScope = ['workspace' => 1];
$qaView = $controller->store($request(1, 'POST', $qaScope + ['name' => 'QA review', 'visibility' => 'shared', 'definition' => ['stage' => 'in_review', 'sort' => 'state', 'secondary_sort' => 'assignee', 'secondary_direction' => 'asc', 'per_page' => 25]]), $access)->getData(true)['data']['id'];
if ($controller->index($request(2, 'GET', $qaScope), $access)->getData(true)['data'][0]['definition']['stage'] !== 'in_review') throw new RuntimeException('Workspace QA saved view was not visible to a member.');
if ($controller->index($request(2, 'GET', $qaScope), $access)->getData(true)['data'][0]['definition']['secondary_sort'] !== 'assignee') throw new RuntimeException('Workspace QA secondary sort did not persist.');
$expectDenied(fn () => $controller->store($request(2, 'POST', $qaScope + ['name' => 'Unauthorized QA share', 'visibility' => 'shared', 'definition' => []]), $access));
$expectDenied(fn () => $controller->index($request(3, 'GET', $qaScope), $access));
$controller->destroy($request(1, 'POST', $qaScope), $qaView, $access);
$controller->store($request(1, 'POST', ['name' => 'My personal view', 'visibility' => 'personal', 'definition' => ['schedule' => 'scheduled']]), $access);
if (count($controller->index($request(2, 'GET'), $access)->getData(true)['data']) !== 0) throw new RuntimeException('Personal view leaked to another account.');
DB::table('workspace_memberships')->where('user_id', 2)->update(['status' => 'revoked']);
$expectDenied(fn () => $controller->index($request(2, 'GET', $team), $access));
echo "PASS: shared, personal, owner-only, and revoked-access saved-view checks on SQLite memory.\n";
