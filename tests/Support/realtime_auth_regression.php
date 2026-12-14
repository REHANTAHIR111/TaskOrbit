<?php
// Reuses SQLite :memory: fixture. No live database, migrations or credentials are touched.
require __DIR__.'/qa_workflow_regression.php';
config(['broadcasting.default' => 'reverb', 'broadcasting.connections.reverb.key' => 'fixture-key', 'broadcasting.connections.reverb.secret' => 'fixture-secret', 'broadcasting.connections.reverb.app_id' => 'fixture']);
require __DIR__.'/../../routes/channels.php';
$call(2, 'POST', '/api/account/logout');
$call(null, 'GET', '/api/realtime/config', [], 401);
$call(null, 'POST', '/broadcasting/auth', ['socket_id' => '123.456', 'channel_name' => 'private-App.Models.User.2'], 401);
$call(2, 'POST', '/api/account/login', ['email' => 'developer@example.test', 'password' => 'Example-pass-1']);
$call(2, 'POST', '/broadcasting/auth', ['socket_id' => '123.456', 'channel_name' => 'private-App.Models.User.5'], 403);
$call(2, 'POST', '/broadcasting/auth', ['socket_id' => '123.456', 'channel_name' => 'private-App.Models.User.2']);
$recipients = app(\App\Services\RealtimeUpdates::class)->recipients(2);
$check(in_array(2, $recipients, true) && !in_array(5, $recipients, true), 'Recipients come from server membership, never client IDs.');
$app['auth']->forgetGuards();
$request = \Illuminate\Http\Request::create('/api/realtime/config', 'GET', [], $cookies[2], [], ['HTTP_ACCEPT' => 'application/json']);
$response = $kernel->handle($request);
$data = $response->getData(true);
$check($response->getStatusCode() === 200 && $data['user_id'] === 2 && !isset($data['secret']), 'Runtime configuration exposes only authenticated identity and public settings.');
echo "PASS: private-channel authentication, cross-user denial, recipient isolation and public configuration checks.\n";
