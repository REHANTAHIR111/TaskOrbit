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
    // A fresh HTTP process does not inherit another client's in-memory session attributes.
    $app['session']->driver()->flush();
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

(require __DIR__.'/../../database/migrations/2026_12_16_000002_create_advanced_task_resources.php')->up();
$base = '/api/workspaces/1';
$field = $call(1, 'POST', '/api/task-resources/fields', ['workspace' => 1, 'team' => 1, 'name' => 'Risk', 'type' => 'select', 'options' => ['Low', 'High'], 'required' => true, 'expected_version' => 0])['id'];
$call(2, 'POST', '/api/task-resources/fields', ['workspace' => 1, 'team' => 1, 'name' => 'Forbidden', 'type' => 'text', 'expected_version' => 0], 403);
$resources = $call(2, 'GET', '/api/task-resources?workspace=1&team=1');
$assert(count($resources['fields']) === 1 && !$resources['can_manage'], 'Member resources use the right scope without granting management.');
$call(4, 'GET', '/api/task-resources?workspace=1&team=1', [], 403);
$attributes = ['instructions' => 'Check edge cases', 'tags' => ['backend'], 'custom_values' => [(string) $field => 'High'], 'checklist' => [['id' => 'first', 'text' => 'Tests reviewed', 'done' => false, 'required' => true]], 'qa_required_files' => 1, 'qa_checklist_required' => true];
$call(2, 'POST', '/api/task/101/details', ['expected_version' => 0, 'attributes' => $attributes]);
$detail = $call(2, 'GET', '/api/task/101/details');
$assert($detail['version'] === 1 && $detail['attributes']['instructions'] === 'Check edge cases', 'Advanced task attributes persist with a version.');
$call(2, 'POST', '/api/task/101/details', ['expected_version' => 0, 'attributes' => $attributes], 409);
$call(2, 'POST', '/api/task/101/details', ['expected_version' => 1, 'attributes' => array_replace($attributes, ['custom_values' => [(string) $field => 'Unknown']])], 422);
DB::table('task')->insert(['id' => 102, 'user_id' => 2, 'task_name' => 'Prerequisite']);
DB::table('workspace_task_assignments')->insert(['task_id' => 102, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'estimated_minutes' => 30, 'schedule_mode' => 'manual', 'timezone' => 'UTC']);
$call(2, 'POST', '/api/task/101/details', ['expected_version' => 1, 'attributes' => $attributes + ['depends_on' => [102], 'subtasks' => [102]]]);
$call(2, 'POST', '/api/task/102/details', ['expected_version' => 0, 'attributes' => ['custom_values' => [(string) $field => 'Low'], 'depends_on' => [101]]], 422);
$call(2, 'POST', '/api/task/102/details', ['expected_version' => 0, 'attributes' => ['custom_values' => [(string) $field => 'Low'], 'subtasks' => [101]]], 422);
$call(2, 'POST', $base.'/teams/1/tasks/101/completion', ['completed' => true], 422);
$call(2, 'POST', $base.'/teams/1/tasks/102/completion', ['completed' => true]);
$call(2, 'POST', $base.'/teams/1/tasks/101/completion', ['completed' => true]);
$comment = $call(2, 'POST', '/api/task/101/comments', ['body' => 'Real discussion', 'actor_id' => 1], 201)['id'];
$assert((int) DB::table('task_comments')->where('id', $comment)->value('actor_id') === 2, 'Comment actor comes from the authenticated session.');
$observer = $call(1, 'POST', $base.'/roles', ['name' => 'Advanced Observer', 'scope_type' => 'team', 'permissions' => ['tasks.view'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$observer.'/grants', ['user_id' => 4, 'scope_id' => 1, 'expected_version' => 1]);
$call(4, 'GET', '/api/task/101/details');
$call(4, 'POST', '/api/task/101/details', ['expected_version' => 2, 'attributes' => $attributes], 404);
$call(4, 'POST', '/api/task/101/comments/'.$comment.'/remove', [], 404);
$call(2, 'POST', '/api/task/101/details', ['expected_version' => 2, 'attributes' => array_replace($attributes, ['visibility' => 'assignee'])]);
$call(4, 'GET', '/api/task/101/details', [], 404);
$call(4, 'GET', $base.'/teams/1/tasks/101/edit', [], 404);
$call(4, 'GET', '/api/task/101/attachments', [], 404);
$assert(!collect($call(4, 'GET', $base.'/teams/1/tasks'))->contains('id', 101), 'Private task is hidden from the listing and calendar data source.');
$call(1, 'GET', '/api/task/101/details');
$template = $call(1, 'POST', '/api/task-resources/templates', ['workspace' => 1, 'team' => 1, 'name' => 'Bug report', 'expected_version' => 0, 'definition' => ['task_name' => 'Investigate bug', 'duration_hours' => 1, 'advanced' => ['tags' => ['bug']]]])['id'];
$assert(count($call(2, 'GET', '/api/task-resources?workspace=1&team=1')['templates']) === 1, 'Templates are available within the authorized scope.');
$form = $call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'name' => 'Bug intake', 'public_enabled' => false, 'expected_version' => 0, 'definition' => ['description' => 'Tell us what happened.', 'field_ids' => [$field]]])['id'];
$token = DB::table('task_request_forms')->where('id', $form)->value('public_token');
$call(5, 'GET', '/api/request-forms/'.$token, [], 404);
$public = $call(2, 'GET', '/api/request-forms/'.$token);
$assert($public['fields'][0]['name'] === 'Risk' && !isset($public['fields'][0]['owner_id']), 'Request form exposes only its safe published fields.');
$call(2, 'POST', '/api/request-forms/'.$token, ['version' => 1, 'task_name' => 'A problem', 'custom_values' => []], 422);
$request = $call(2, 'POST', '/api/request-forms/'.$token, ['version' => 1, 'task_name' => 'A problem', 'custom_values' => [(string) $field => 'High']], 201)['reference'];
$call(2, 'GET', '/api/task-forms/'.$form.'/submissions', [], 403);
$submissions = $call(1, 'GET', '/api/task-forms/'.$form.'/submissions');
$assert($submissions['total'] === 1 && $submissions['data'][0]['form_version'] === 1, 'Requests retain their original definition version.');
$call(1, 'POST', '/api/task-forms/'.$form.'/submissions/'.$request.'/review', ['status' => 'reviewed']);
$call(1, 'POST', '/api/task-forms/'.$form.'/submissions/'.$request.'/review', ['status' => 'dismissed'], 409);


$assert(DB::table('task')->count() === 3, 'Request submission does not bypass task assignment or scheduling.');
// Archived definitions retain existing values without allowing them to be rewritten.
$call(1, 'POST', '/api/task-resources/fields', ['workspace' => 1, 'team' => 1, 'id' => $field, 'expected_version' => 1, 'archive' => true]);
$archivedDetail = $call(2, 'GET', '/api/task/101/details');
$assert(count($archivedDetail['archived_fields']) === 1, 'Archived fields remain readable on existing tasks.');
$call(2, 'POST', '/api/task/101/details', ['expected_version' => $archivedDetail['version'], 'attributes' => ['instructions' => 'Preserve history', 'visibility' => 'assignee']]);
$preserved = $call(2, 'GET', '/api/task/101/details');
$assert($preserved['attributes']['custom_values'][(string) $field] === 'High', 'Saving another option preserves archived field values.');
$call(2, 'POST', '/api/task/101/details', ['expected_version' => $preserved['version'], 'attributes' => ['custom_values' => [(string) $field => 'Low']]], 422);
$call(2, 'POST', '/api/task/102/details', ['expected_version' => 0, 'attributes' => ['template_id' => $template, 'template_version' => 99]], 409);

// Uploads use a unique temporary private disk; no application files are touched.
$uploadRoot = sys_get_temp_dir().'/taskorbit-phase4-'.bin2hex(random_bytes(8));
config(['filesystems.disks.local.root' => $uploadRoot]);
\Illuminate\Support\Facades\Storage::forgetDisk('local');
$upload = function (int $client, $file, int $status = 201) use ($app, $kernel, &$cookies, &$checks) {
    $app['auth']->forgetGuards();
    // A fresh HTTP process does not inherit another client's in-memory session attributes.
    $app['session']->driver()->flush();
    $request = Request::create('/api/task/101/attachments', 'POST', [], $cookies[$client], ['file' => $file], ['HTTP_ACCEPT' => 'application/json', 'REMOTE_ADDR' => '127.0.0.'.$client]);
    $response = $kernel->handle($request);
    $kernel->terminate($request, $response);
    if ($response->getStatusCode() !== $status) throw new RuntimeException('Attachment upload expected '.$status.', got '.$response->getStatusCode().($response->exception ? ': '.$response->exception->getMessage() : ''));
    $checks++;
    return $response->getData(true)['data']['id'] ?? null;
};
try {
    $file1 = $upload(2, \Illuminate\Http\UploadedFile::fake()->createWithContent('evidence.txt', 'First evidence'));
    $file2 = $upload(2, \Illuminate\Http\UploadedFile::fake()->createWithContent('notes.txt', 'Second evidence'));
    $assert($file1 !== $file2 && count($call(2, 'GET', '/api/task/101/attachments')) === 2, 'Multiple validated files belong to the task.');
    $upload(4, \Illuminate\Http\UploadedFile::fake()->createWithContent('forbidden.txt', 'Denied'), 404);
    $upload(2, \Illuminate\Http\UploadedFile::fake()->createWithContent('script.php', '<?php echo 1;'), 422);
    $app['auth']->forgetGuards();
    // A fresh HTTP process does not inherit another client's in-memory session attributes.
    $app['session']->driver()->flush();
    $download = Request::create('/api/task/101/attachments/'.$file1, 'GET', [], $cookies[2], [], ['HTTP_ACCEPT' => 'application/json']);
    $response = $kernel->handle($download);
    $assert($response->getStatusCode() === 200 && $response->headers->get('X-Content-Type-Options') === 'nosniff', 'Authorized download is served from private storage.');
    $kernel->terminate($download, $response);
    $call(4, 'GET', '/api/task/101/attachments/'.$file1, [], 404);
    $deletedPath = DB::table('task_attachments')->where('id', $file2)->value('path');
    $call(2, 'DELETE', '/api/task/101/attachments/'.$file2);
    $assert(!DB::table('task_attachments')->where('id', $file2)->exists() && !\Illuminate\Support\Facades\Storage::disk('local')->exists($deletedPath), 'Attachment removal deletes authorized metadata and cleans up its private file after commit.');
    $assert(DB::table('workspace_events')->where('action', 'attachment_removed')->where('actor_id', 2)->exists(), 'Attachment removal records its authenticated actor.');

} finally {
    (new \Illuminate\Filesystem\Filesystem)->deleteDirectory($uploadRoot);
}

// Initial advanced fields are part of task creation, not a later partial write.
$personal = ['user_id' => 4, 'task_name' => 'Personal creation', 'hour' => 1, 'schedule_mode' => 'manual', 'start_date' => '2030-01-07', 'end_date' => '2030-01-07', 'start_time' => '09:00', 'end_time' => '10:00', 'status' => 1];
$taskCount = DB::table('task')->count(); $segmentCount = DB::table('task_segments')->count();
$call(4, 'POST', '/api/task', $personal + ['advanced' => ['custom_values' => ['999' => 'Not in this scope']]], 422);
$assert(DB::table('task')->count() === $taskCount && DB::table('task_segments')->count() === $segmentCount, 'Invalid personal advanced fields roll back task and segments together.');
$created = $call(4, 'POST', '/api/task', $personal + ['advanced' => ['instructions' => 'Persist on initial creation']], 201);
$assert($call(4, 'GET', '/api/task/'.$created['task']['id'].'/details')['attributes']['instructions'] === 'Persist on initial creation', 'Personal Create persists initial advanced fields.');
$teamPayload = ['task_name' => 'Team creation', 'assignee_id' => 2, 'estimated_minutes' => 60, 'schedule_mode' => 'manual', 'start_date' => '2030-01-08', 'end_date' => '2030-01-08', 'start_time' => '09:00', 'end_time' => '10:00'];
$taskCount = DB::table('task')->count(); $segmentCount = DB::table('task_segments')->count();
$call(1, 'POST', $base.'/teams/1/tasks', $teamPayload + ['advanced' => ['custom_values' => ['999' => 'Wrong scope']]], 422);
$assert(DB::table('task')->count() === $taskCount && DB::table('task_segments')->count() === $segmentCount, 'Invalid team advanced fields roll back task and segments together.');
$teamCreated = $call(1, 'POST', $base.'/teams/1/tasks', $teamPayload + ['advanced' => ['instructions' => 'Team initial instructions']], 201);
$assert($call(2, 'GET', '/api/task/'.$teamCreated['id'].'/details')['attributes']['instructions'] === 'Team initial instructions', 'Team Create persists advanced fields for the assignee.');

// External request intake is explicitly enabled, versioned and actor-safe.
$call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'name' => 'Public intake', 'expected_version' => 1, 'public_enabled' => true, 'definition' => ['description' => 'Public requests only', 'field_ids' => []]]);
$external = $call(null, 'GET', '/api/request-forms/'.$token);
$assert($external['version'] === 2 && $external['fields'] === [] && !isset($external['workspace_id']), 'Enabled external form exposes only the published safe definition.');
$call(null, 'POST', '/api/request-forms/'.$token, ['version' => 1, 'task_name' => 'Stale form', 'custom_values' => []], 409);
$externalId = $call(null, 'POST', '/api/request-forms/'.$token, ['version' => 2, 'task_name' => 'External request', 'custom_values' => [], 'submitted_by' => 1], 201)['reference'];
$assert(DB::table('task_form_submissions')->where('id', $externalId)->value('submitted_by') === null, 'External request cannot forge an authenticated submitter.');
$oldRequest = DB::table('task_form_submissions')->where('id', $request)->first();
$assert((int) $oldRequest->form_version === 1 && json_decode($oldRequest->definition_snapshot, true)['fields'][0]['name'] === 'Risk', 'Publishing a new form version preserves old request fields and version.');
$call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'name' => 'Closed external intake', 'expected_version' => 2, 'public_enabled' => false, 'definition' => ['field_ids' => []]]);
$call(null, 'GET', '/api/request-forms/'.$token, [], 404);
$call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'expected_version' => 3, 'archive' => true]);
$call(2, 'GET', '/api/request-forms/'.$token, [], 404);
$assert(DB::table('task_form_submissions')->where('form_id', $form)->count() === 2, 'Archiving an intake form retains submission history.');

$assert(count($call(1, 'GET', '/api/task-forms?workspace=1&team=1')) === 0, 'Archived forms leave the active list.');
$assert(count($call(1, 'GET', '/api/task-forms?workspace=1&team=1&archived=1')) === 1, 'Archived forms remain discoverable to managers.');
$call(2, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'name' => 'Bug intake', 'expected_version' => 4, 'restore' => true], 403);
$call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'name' => 'Bug intake', 'expected_version' => 3, 'restore' => true], 409);
$call(1, 'POST', '/api/task-resources/forms', ['workspace' => 1, 'team' => 1, 'id' => $form, 'name' => 'Bug intake', 'expected_version' => 4, 'restore' => true]);
$assert(count($call(1, 'GET', '/api/task-forms?workspace=1&team=1')) === 1, 'Restored forms return to the active list.');
$assert(DB::table('task_form_submissions')->where('form_id', $form)->count() === 2, 'Restore preserves request history.');

echo "PASS: {$checks} advanced task, privacy, dependency and request-form checks using SQLite :memory:.\n";
