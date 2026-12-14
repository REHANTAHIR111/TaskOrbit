<?php
// Uses the real Laravel broadcaster/Pusher SDK with an in-memory HTTP transport. No live credentials/network/database writes.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null']);
\Illuminate\Support\Facades\DB::purge('sqlite');
$history = [];
$mock = new \GuzzleHttp\Handler\MockHandler([new \GuzzleHttp\Psr7\Response(200, [], '{}')]);
$stack = \GuzzleHttp\HandlerStack::create($mock);
$stack->push(\GuzzleHttp\Middleware::history($history));
config(['broadcasting.default' => 'pusher', 'broadcasting.connections.pusher.key' => 'fixture-key', 'broadcasting.connections.pusher.secret' => 'fixture-secret', 'broadcasting.connections.pusher.app_id' => '12345', 'broadcasting.connections.pusher.options.cluster' => 'ap2', 'broadcasting.connections.pusher.options.host' => 'api-ap2.pusher.com', 'broadcasting.connections.pusher.client_options.handler' => $stack]);
$service = app(\App\Services\RealtimeUpdates::class);
$check = function (bool $value, string $label) { if (!$value) throw new RuntimeException($label); };
$check($service->enabled(), 'Configured hosted Pusher must be enabled.');
$service->publish([1], 'notifications.changed');
$check(count($history) === 1, 'Hosted publish must use the configured Pusher SDK transport.');
$request = $history[0]['request'];
$check($request->getUri()->getScheme() === 'https' && $request->getUri()->getHost() === 'api-ap2.pusher.com', 'Hosted transport must use cluster HTTPS, never localhost.');
$body = json_decode((string) $request->getBody(), true, flags: JSON_THROW_ON_ERROR);
$check($body['name'] === 'notifications.changed' && ($body['channels'] ?? [$body['channel'] ?? null]) === ['private-App.Models.User.1'], 'Private channels and scoped notification events must be preserved.');
$data = json_decode($body['data'], true, flags: JSON_THROW_ON_ERROR);
$check(array_keys($data) === ['revision'] && !str_contains((string) $request->getBody(), 'fixture-secret'), 'Published payload contains only an invalidation revision, never the secret.');
$broadcaster = \Illuminate\Support\Facades\Broadcast::connection('pusher');
$broadcaster->channel('App.Models.User.{id}', fn ($user, $id) => (int) $user->id === (int) $id);
$authRequest = \Illuminate\Http\Request::create('/broadcasting/auth', 'POST', ['socket_id' => '123.456', 'channel_name' => 'private-App.Models.User.1']);
$authRequest->setUserResolver(fn () => (object) ['id' => 1]);
$auth = $broadcaster->auth($authRequest);
$check($auth['auth'] === 'fixture-key:'.hash_hmac('sha256', '123.456:private-App.Models.User.1', 'fixture-secret'), 'Private subscription must receive the expected signed authorization.');
$authRequest->merge(['channel_name' => 'private-App.Models.User.2']);
$denied = false;
try { $broadcaster->auth($authRequest); } catch (\Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException $error) { $denied = true; }
$check($denied, 'Hosted Pusher must reject another user private channel.');
config(['broadcasting.connections.pusher.secret' => null]);
$check(!$service->enabled(), 'Incomplete hosted credentials must report disabled.');
echo "PASS: 8 hosted Pusher configuration, TLS, publish, private scope, payload and incomplete-credential checks (mock HTTP transport).\n";
