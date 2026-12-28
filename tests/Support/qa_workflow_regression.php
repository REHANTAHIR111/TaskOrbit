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
foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php', '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php', '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php', '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000004_create_task_attachments.php', '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php', '2026_12_10_000001_create_workspace_qa_workflows.php', '2026_12_24_000003_version_task_attachments.php'] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();
(require __DIR__.'/../../database/migrations/2026_12_16_000001_create_workspace_custom_roles.php')->up();
(require __DIR__.'/../../database/migrations/2026_12_16_000002_create_advanced_task_resources.php')->up();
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
$base = '/api/workspaces/1'; $task = $base.'/teams/1/tasks/100/workflow';
$call(null, 'GET', $base.'/qa', [], 401);
foreach ([1 => 'owner', 2 => 'developer', 3 => 'qa-lead', 4 => 'reviewer', 5 => 'outsider', 6 => 'teammate'] as $id => $name) $call($id, 'POST', '/api/account/login', ['email' => $name.'@example.test', 'password' => 'Example-pass-1']);
$call(5, 'GET', $base.'/qa', [], 404);
$call(2, 'POST', $base.'/teams/1/workflow', ['name' => 'Review', 'qa_team_id' => 2, 'completion_rule' => 'manual', 'expected_version' => 0], 403);
$call(1, 'POST', $base.'/teams/1/workflow', ['name' => 'Review', 'qa_team_id' => 3, 'completion_rule' => 'manual', 'expected_version' => 0], 422);
$config = $call(1, 'POST', $base.'/teams/1/workflow', ['name' => 'Development to QA', 'qa_team_id' => 2, 'completion_rule' => 'manual', 'expected_version' => 0], 201);
$check($config['version'] === 1, 'Workflow definition is versioned.');
$call(1, 'POST', $base.'/teams/1/workflow', ['name' => 'Stale', 'qa_team_id' => 2, 'completion_rule' => 'manual', 'expected_version' => 0], 409);
$state = $call(2, 'GET', $task);
$check($state['state'] === 'assigned' && $state['version'] === 0, 'Existing tasks receive an additive workflow without rescheduling.');
$call(4, 'GET', $task, [], 404); $call(6, 'GET', $task, [], 404);
$call(2, 'POST', $base.'/teams/1/tasks/100/completion', ['completed' => true], 422);
$transition = function (int $actor, string $target, ?string $feedback = null) use ($call, $task, &$state) { $state = $call($actor, 'POST', $task, ['state' => $target, 'expected_version' => $state['version'], 'feedback' => $feedback, 'actor_id' => 5]); return $state; };
$transition(2, 'in_progress');
$call(4, 'GET', '/api/task/100/attachments', [], 404);
$requirements = ['checklist' => [['id' => 'qa-check', 'text' => 'Review evidence', 'done' => false, 'required' => true]], 'qa_required_files' => 1];
$call(2, 'POST', '/api/task/100/details', ['expected_version' => 0, 'attributes' => $requirements]);
$call(2, 'POST', $task, ['state' => 'ready', 'expected_version' => $state['version']], 422);
$requirements['checklist'][0]['done'] = true;
$call(2, 'POST', '/api/task/100/details', ['expected_version' => 1, 'attributes' => $requirements]);
$call(2, 'POST', $task, ['state' => 'ready', 'expected_version' => $state['version']], 422);
DB::table('task_attachments')->insert(['task_id' => 100, 'uploaded_by' => 2, 'original_name' => 'qa-evidence.txt', 'path' => 'fixture-only/evidence.txt', 'mime_type' => 'text/plain', 'size' => 8, 'created_at' => now(), 'updated_at' => now()]);

$count = DB::table('workspace_events')->count(); $notices = DB::table('workspace_notifications')->count();
$call(2, 'POST', $task, ['state' => 'ready', 'expected_version' => 0], 409);
$check(DB::table('workspace_events')->count() === $count && DB::table('workspace_notifications')->count() === $notices, 'Stale transition creates no history or alerts.');
$transition(2, 'blocked', 'Waiting for input'); $transition(2, 'in_progress'); $transition(2, 'ready'); $transition(2, 'in_review');
$check($state['review']['qa_team_id'] === 2 && $state['assignee_id'] === 2 && $state['review']['round'] === 1, 'QA routing preserves developer assignment.');
$call(2, 'POST', $task, ['state' => 'approved', 'expected_version' => $state['version']], 403);
$call(2, 'POST', $base.'/teams/1/tasks/100/update', ['task_name' => 'Changed during review'], 422);
$call(1, 'POST', $base.'/teams/1/tasks/100/reassign', ['assignee_id' => 6, 'expected_assignee_id' => 2], 422);
$review = $state['review']['id'];
$call(2, 'POST', $base.'/qa/reviews/'.$review.'/assign', ['reviewer_id' => 4, 'expected_version' => $state['version']], 403);
$call(3, 'POST', $base.'/qa/reviews/'.$review.'/assign', ['reviewer_id' => 2, 'expected_version' => $state['version']], 422);
$state = $call(3, 'POST', $base.'/qa/reviews/'.$review.'/assign', ['reviewer_id' => 4, 'expected_version' => $state['version']]);
$evidence = $call(4, 'GET', '/api/task/100/attachments');
$check(count($evidence) === 1 && $evidence[0]['original_name'] === 'qa-evidence.txt' && !isset($evidence[0]['path']), 'Routed QA reviewer can read evidence metadata without private storage paths.');
$call(4, 'DELETE', '/api/task/100/attachments/'.$evidence[0]['id'], [], 404);
$call(2, 'DELETE', '/api/task/100/attachments/'.$evidence[0]['id'], [], 422);
$check(DB::table('task_attachments')->where('id', $evidence[0]['id'])->exists(), 'Evidence cannot be removed while QA review is protected.');
$call(5, 'GET', '/api/task/100/attachments', [], 404);

$call(5, 'GET', $task, [], 404);

$coordinator = $call(1, 'POST', $base.'/roles', ['name' => 'QA Coordinator', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'qa.assign'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$coordinator.'/grants', ['user_id' => 6, 'scope_id' => 2, 'expected_version' => 1]);
$call(6, 'POST', $base.'/qa/reviews/'.$review.'/assign', ['reviewer_id' => 4, 'expected_version' => $state['version']]);
$call(6, 'POST', $task, ['state' => 'approved', 'expected_version' => $state['version']], 403);
$call(1, 'POST', $base.'/roles/'.$coordinator.'/grants', ['user_id' => 6, 'scope_id' => 2, 'expected_version' => 1, 'revoke' => true]);
$call(6, 'POST', $base.'/qa/reviews/'.$review.'/assign', ['reviewer_id' => 4, 'expected_version' => $state['version']], 404);
$queue = $call(4, 'GET', $base.'/qa'); $check($queue['total'] === 1, 'Reviewer sees formally assigned QA work.');
$transition(4, 'in_review');
$call(4, 'POST', $task, ['state' => 'rejected', 'expected_version' => $state['version'], 'feedback' => '   '], 422);
$transition(4, 'rejected', 'Cover the empty input case.');
$check($state['review']['feedback'] === 'Cover the empty input case.', 'Rejection feedback is durable.');
$transition(2, 'in_progress'); $transition(2, 'ready'); $transition(2, 'in_review');
$check($state['review']['round'] === 2 && $state['review']['reviewer_id'] === null, 'Resubmission creates a new independent review round.');
$state = $call(3, 'POST', $base.'/qa/reviews/'.$state['review']['id'].'/assign', ['reviewer_id' => 4, 'expected_version' => $state['version']]);
$transition(4, 'approved', 'Verified the fix.');
$submitter = $call(1, 'POST', $base.'/roles', ['name' => 'Submission Coordinator', 'scope_type' => 'team', 'permissions' => ['tasks.view', 'qa.submit'], 'expected_version' => 0])['id'];
$call(1, 'POST', $base.'/roles/'.$submitter.'/grants', ['user_id' => 6, 'scope_id' => 1, 'expected_version' => 1]);
$call(6, 'POST', $task, ['state' => 'completed', 'expected_version' => $state['version']], 403);
$call(1, 'POST', $base.'/roles/'.$submitter.'/grants', ['user_id' => 6, 'scope_id' => 1, 'expected_version' => 1, 'revoke' => true]);

$check(DB::table('task')->where('id', 100)->value('completed_at') === null, 'Manual completion rule keeps approval separate from completion.');
$transition(2, 'completed');
$check(DB::table('task')->where('id', 100)->value('completed_at') !== null, 'Approved work can be completed.');
$transition(2, 'in_progress');
$check(DB::table('task')->where('id', 100)->value('completed_at') === null, 'Reopening clears completion without erasing review history.');
$check(DB::table('workspace_task_reviews')->where('task_id', 100)->count() === 2, 'Review rounds remain durable.');
$check(DB::table('workspace_events')->where('action', 'workflow_transitioned')->where('actor_id', 5)->count() === 0, 'Client actor ID is never trusted.');
$service = app(WorkspaceNotificationService::class);
$event = DB::table('workspace_events')->where('action', 'workflow_transitioned')->orderByDesc('id')->first();
$before = DB::table('workspace_notifications')->count();
$service->notify($event->id, 1, $event->actor_id, 100, $event->action, json_decode($event->details, true), 'workflow');
$check(DB::table('workspace_notifications')->count() === $before, 'Repeated delivery planning is deduplicated by recipient and channel.');
$eventCount = DB::table('workspace_events')->count();
try { DB::transaction(function () use ($service) { $service->event(1, 1, 100, 'rollback_probe', [], 'updates'); throw new RuntimeException('rollback'); }); } catch (RuntimeException $error) { if ($error->getMessage() !== 'rollback') throw $error; }
$check(DB::table('workspace_events')->count() === $eventCount && DB::table('workspace_notifications')->count() === $before, 'Rolled-back actions cannot leave alerts.');
$inbox = $call(4, 'GET', '/api/notifications');
$check($inbox['total'] > 0 && $inbox['unread_count'] > 0, 'Reviewer inbox contains real transaction-backed notices.');
$id = $inbox['items'][0]['id']; $call(2, 'POST', '/api/notifications/'.$id.'/read', ['read' => true], 404);
$call(4, 'POST', '/api/notifications/'.$id.'/read', ['read' => true]);
DB::table('team_memberships')->where('team_id', 2)->where('user_id', 4)->delete();
$call(4, 'POST', '/api/notifications/'.$id.'/read', ['read' => false], 404);
$check($call(4, 'GET', '/api/notifications')['total'] === 0, 'Revocation removes task notifications from the inbox.');
$preferences = $call(2, 'POST', $base.'/notification-preferences', ['in_app' => true, 'email' => false, 'user_id' => 1, 'categories' => ['assignment' => true, 'updates' => false, 'workflow' => true, 'deadlines' => true]]);
$check($preferences['email'] === false && DB::table('workspace_notification_preferences')->where('user_id', 1)->count() === 0, 'Notification preferences belong to the authenticated recipient.');
$check((array) DB::table('task')->where('id', 101)->first() === (array) $private, 'Private task data is unchanged.');

// Versioned definitions remain immutable; new tasks can opt into approval completion.
DB::table('team_memberships')->insert(['team_id' => 2, 'user_id' => 4, 'role' => 'member']);
DB::table('task')->insert(['id' => 102, 'user_id' => 2, 'task_name' => 'Automatic approval completion']);
DB::table('workspace_task_assignments')->insert(['task_id' => 102, 'workspace_id' => 1, 'department_id' => 1, 'team_id' => 1, 'assignee_id' => 2, 'created_by' => 1, 'estimated_minutes' => 30, 'schedule_mode' => 'manual', 'timezone' => 'Asia/Karachi']);
$definition2 = $call(1, 'POST', $base.'/teams/1/workflow', ['name' => 'QA completes', 'qa_team_id' => 2, 'completion_rule' => 'on_approval', 'expected_version' => 1, 'labels' => ['ready' => 'Ready for review']], 201);
$check($definition2['version'] === 2 && DB::table('workspace_task_workflows')->where('task_id', 100)->value('workflow_id') === $config['id'], 'Publishing preserves the definition of existing work.');
$second = $base.'/teams/1/tasks/102/workflow'; $new = $call(2, 'GET', $second);
foreach (['backlog', 'assigned', 'in_progress', 'ready', 'in_review'] as $target) $new = $call(2, 'POST', $second, ['state' => $target, 'expected_version' => $new['version']]);
$new = $call(3, 'POST', $base.'/qa/reviews/'.$new['review']['id'].'/assign', ['reviewer_id' => 4, 'expected_version' => $new['version']]);
$new = $call(4, 'POST', $second, ['state' => 'approved', 'expected_version' => $new['version'], 'feedback' => 'Approved']);
$check($new['state'] === 'completed' && DB::table('task')->where('id', 102)->value('completed_at') !== null, 'Approval completion rule completes atomically.');
$check($call(2, 'GET', $base.'/qa?task_id=102')['total'] === 1 && $call(6, 'GET', $base.'/qa?task_id=102')['total'] === 0, 'Notification deep links retain task-level queue authorization.');
$check($call(2, 'GET', $base.'/qa?task_id=102&assignee_id=2')['total'] === 1, 'Dashboard assignee filter retains matching authorized work.');
$sorted = $call(2, 'GET', $base.'/qa?sort=task_name&direction=asc&per_page=10');
$check($sorted['per_page'] === 10 && $sorted['total'] > 0, 'QA sorting and page size preserve authorized results.');
$check((int) collect($sorted['data'])->firstWhere('id', 100)['estimated_minutes'] === 60, 'QA grouped listing receives task duration totals.');
$secondary = $call(2, 'GET', $base.'/qa?sort=state&direction=asc&secondary_sort=task_name&secondary_direction=desc');
$check($secondary['total'] === $sorted['total'], 'QA secondary sort preserves authorized results.');
$call(2, 'GET', $base.'/qa?sort=task.deleted_at', [], 422);
$call(2, 'GET', $base.'/qa?secondary_sort=task.deleted_at', [], 422);
$call(2, 'GET', $base.'/qa?per_page=1000', [], 422);
$qaRules = rawurlencode(json_encode([['field' => 'name', 'operator' => 'contains', 'value' => 'Automatic'], ['field' => 'progress', 'operator' => 'equals', 'value' => 'completed']]));
$check($call(2, 'GET', $base.'/qa?task_id=102&rules='.$qaRules.'&rule_mode=all')['total'] === 1, 'QA AND filters retain matching authorized tasks.');
$qaRules = rawurlencode(json_encode([['field' => 'name', 'operator' => 'contains', 'value' => 'No match'], ['field' => 'progress', 'operator' => 'equals', 'value' => 'completed']]));
$check($call(2, 'GET', $base.'/qa?task_id=102&rules='.$qaRules.'&rule_mode=any')['total'] === 1 && $call(2, 'GET', $base.'/qa?task_id=102&rules='.$qaRules.'&rule_mode=all')['total'] === 0, 'QA OR filters do not broaden the authorized task scope.');
$call(2, 'GET', $base.'/qa?rules='.rawurlencode(json_encode([['field' => 'state', 'operator' => 'contains', 'value' => 'ready']])), [], 422);
$check($call(2, 'GET', $base.'/qa?task_id=102&assignee_id=999')['total'] === 0, 'Dashboard assignee filter excludes other people.');
$check($call(6, 'GET', $base.'/qa?task_id=102&assignee_id=2')['total'] === 0, 'Dashboard filters cannot grant access to another person.');
$check($call(2, 'GET', $base.'/qa?department_id=999')['total'] === 0 && $call(2, 'GET', $base.'/qa?team_id=999')['total'] === 0, 'Department and team filters narrow the authorized QA query.');
$call(2, 'POST', $base.'/teams/1/tasks/102/completion', ['completed' => true, 'expected_version' => $new['version']], 403);
$call(4, 'GET', $base.'/teams/2/tasks/102/workflow', [], 404);
// Mock the SMTP boundary: the delivery worker uses real persisted, leased outbox rows.
$transport = new class extends \Illuminate\Mail\Transport\ArrayTransport {
    public bool $fail = false;
    public function send(\Symfony\Component\Mime\RawMessage $message, ?\Symfony\Component\Mailer\Envelope $envelope = null): ?\Symfony\Component\Mailer\SentMessage
    {
        if ($this->fail) throw new RuntimeException('Fixture transport failure');
        return parent::send($message, $envelope);
    }
};
config(['mail.default' => 'phase3-fixture', 'mail.mailers.phase3-fixture' => ['transport' => 'phase3-fixture'], 'mail.from.address' => 'taskorbit@example.test', 'mail.from.name' => 'TaskOrbit test']);
\Illuminate\Support\Facades\Mail::extend('phase3-fixture', fn () => $transport);
\Illuminate\Support\Facades\Artisan::call('workspace:deliver-notifications', ['--limit' => 500]);
$delivered = $transport->messages()->map(fn ($message) => ['body' => $message->getOriginalMessage()->getTextBody(), 'to' => $message->getOriginalMessage()->getTo()[0]->getAddress()])->all();
$sent = DB::table('workspace_notifications')->where('channel', 'email')->where('delivery_status', 'sent')->count();
$check($sent === count($delivered) && $sent > 0, 'Delivery worker sends only persisted email rows through the mocked mail transport.');
$check(!array_filter($delivered, fn ($mail) => $mail['to'] === 'developer@example.test'), 'Disabled email preferences are rechecked at delivery.');
\Illuminate\Support\Facades\Artisan::call('workspace:deliver-notifications', ['--limit' => 500]);
$check($transport->messages()->count() === $sent, 'A second delivery pass does not resend sent rows.');
$check(!DB::table('workspace_notifications')->where('delivery_status', 'processing')->exists(), 'Delivery does not leave claimed rows indefinitely leased.');


$transport->fail = true;
$service->event(1, 2, 102, 'review_retry_fixture', [], 'workflow');
\Illuminate\Support\Facades\Artisan::call('workspace:deliver-notifications', ['--limit' => 500]);
$retryRows = DB::table('workspace_notifications')->where('channel', 'email')->where('delivery_status', 'pending')->where('attempts', 1)->get();
$check($retryRows->isNotEmpty(), 'Transport failure retains retryable outbox rows.');
$beforeRetry = $transport->messages()->count();
\Illuminate\Support\Facades\Artisan::call('workspace:deliver-notifications', ['--limit' => 500]);
$check($transport->messages()->count() === $beforeRetry, 'Retry backoff prevents immediate resending.');
$transport->fail = false;
\Carbon\Carbon::setTestNow(now()->addMinutes(3));
\Illuminate\Support\Facades\Artisan::call('workspace:deliver-notifications', ['--limit' => 500]);
$check(DB::table('workspace_notifications')->whereIn('id', $retryRows->pluck('id'))->where('delivery_status', 'sent')->count() === $retryRows->count(), 'Retry recovers the original outbox rows without creating replacements.');
\Carbon\Carbon::setTestNow();



$created = $call(1, 'POST', $base.'/teams/1/tasks', ['task_name' => 'New assignment notification', 'assignee_id' => 6, 'estimated_minutes' => 30, 'schedule_mode' => 'manual', 'start_date' => '2031-01-06', 'end_date' => '2031-01-06', 'start_time' => '09:00', 'end_time' => '09:30'], 201);
$createdId = $created['id'];
$check(DB::table('workspace_notifications')->where('task_id', $createdId)->where('recipient_id', 6)->where('category', 'assignment')->where('channel', 'in_app')->count() === 1, 'Task creation emits a real assignee notification.');
$initialWorkflow = $call(6, 'GET', $base.'/teams/1/tasks/'.$createdId.'/workflow');
$call(1, 'POST', $base.'/teams/1/tasks/'.$createdId.'/reassign', ['assignee_id' => 2, 'expected_assignee_id' => 6]);
$call(6, 'GET', $base.'/teams/1/tasks/'.$createdId.'/workflow', [], 404);
$call(1, 'POST', $base.'/teams/1/tasks/'.$createdId.'/workflow', ['state' => 'in_progress', 'expected_version' => $initialWorkflow['version']], 409);
$check(DB::table('workspace_notifications')->where('task_id', $createdId)->where('recipient_id', 2)->where('category', 'assignment')->where('channel', 'in_app')->count() === 1, 'Reassignment notifies the new assignee and invalidates old workflow versions.');
$new = $call(2, 'POST', $second, ['state' => 'in_progress', 'expected_version' => $new['version']]);
$new = $call(2, 'POST', $second, ['state' => 'ready', 'expected_version' => $new['version']]);
$new = $call(2, 'POST', $second, ['state' => 'in_review', 'expected_version' => $new['version']]);
$new = $call(3, 'POST', $base.'/qa/reviews/'.$new['review']['id'].'/assign', ['reviewer_id' => 4, 'expected_version' => $new['version']]);
$countBeforeNoop = DB::table('workspace_events')->count();
$unchanged = $call(3, 'POST', $base.'/qa/reviews/'.$new['review']['id'].'/assign', ['reviewer_id' => 4, 'expected_version' => $new['version']]);
$check($unchanged['version'] === $new['version'] && DB::table('workspace_events')->count() === $countBeforeNoop, 'Repeated assignment to the same reviewer is a no-op.');
$new = $call(2, 'POST', $second, ['state' => 'in_progress', 'expected_version' => $new['version']]);
$call(4, 'GET', $second, [], 404);
$check($call(4, 'GET', $base.'/qa?task_id=102')['total'] === 0, 'Withdrawal revokes the cancelled QA route.');
// Move this test task back through approval for the subsequent reopen assertion.
$new = $call(2, 'POST', $second, ['state' => 'ready', 'expected_version' => $new['version']]);
$new = $call(2, 'POST', $second, ['state' => 'in_review', 'expected_version' => $new['version']]);
$new = $call(3, 'POST', $base.'/qa/reviews/'.$new['review']['id'].'/assign', ['reviewer_id' => 4, 'expected_version' => $new['version']]);
$new = $call(4, 'POST', $second, ['state' => 'approved', 'expected_version' => $new['version']]);

// Exercise the free-host post-response path through the real HTTP kernel.
$consoleFlag = new ReflectionProperty($app, 'isRunningInConsole');
$previousConsoleFlag = $consoleFlag->getValue($app);
$consoleFlag->setValue($app, false);
try {
    $beforeHttpMail = $transport->messages()->count();
    $beforeAttempts = (int) DB::table('workspace_notifications')->where('channel', 'email')->sum('attempts');
    ob_start();
    try {
        $new = $call(2, 'POST', $second, ['state' => 'in_progress', 'expected_version' => $new['version']]);
        $processed = (int) DB::table('workspace_notifications')->where('channel', 'email')->sum('attempts') - $beforeAttempts;
        $check($processed === 1 && $transport->messages()->count() - $beforeHttpMail <= 1, 'HTTP termination processes one row, including cancellation of a revoked recipient.');
        $call(2, 'GET', '/api/notifications');
        $check($transport->messages()->count() > $beforeHttpMail, 'A subsequent authenticated response delivers an eligible committed message.');
    } finally { $terminationOutput = ob_get_clean(); }
    $check($terminationOutput === '', 'HTTP notification delivery never appends console output to a JSON response.');
} finally { $consoleFlag->setValue($app, $previousConsoleFlag); }

echo "PASS: {$checks} authenticated QA workflow and notification checks using SQLite :memory:.\n";
