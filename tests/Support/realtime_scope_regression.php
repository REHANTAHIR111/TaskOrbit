<?php
// Middleware isolation only: no database, server or environment changes.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
$transport = new class extends \App\Services\RealtimeUpdates {
    public array $sent = [];
    public function enabled(): bool { return true; }
    public function recipients(int $actor): array { return [$actor, 2]; }
    public function publish(array $recipients, string $event = 'data.changed'): void { $this->sent[] = [array_values(array_unique($recipients)), $event]; }
};
$app->instance(\App\Services\RealtimeUpdates::class, $transport);
$middleware = new \App\Http\Middleware\PublishRealtimeUpdates;
$run = function (string $path, string $method = 'POST', int $status = 200, bool $success = true) use ($transport, $middleware) {
    $transport->sent = [];
    $request = \Illuminate\Http\Request::create($path, $method);
    $request->setUserResolver(fn () => (object) ['id' => 1]);
    $middleware->handle($request, fn () => new \Illuminate\Http\JsonResponse(['success' => $success], $status));
    return $transport->sent;
};
$check = function (bool $value) { if (!$value) throw new RuntimeException('Realtime refresh scope regression.'); };
$check($run('/api/notifications/9/read') === [[[1], 'notifications.changed']]);
$check($run('/api/workspaces/4/notification-preferences') === [[[1], 'notifications.changed']]);
$check($run('/api/workspaces/4/teams/2/tasks') === [[[1, 2], 'data.changed']]);
$check($run('/api/workspaces/4/teams/2/tasks/bulk-delete') === [[[1, 2], 'data.changed']]);
$check($run('/api/workspaces/4/teams/2/tasks', 'POST', 422, false) === []);
$check($run('/api/task/4/schedule-preview') === []);
$check($run('/api/workspaces/4', 'GET') === []);
echo "PASS: 7 notification/task invalidation scope checks; no database access.\n";
