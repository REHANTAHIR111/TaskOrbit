<?php
// Transport-only helper. No models, schema changes, or persistent database writes.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
\Illuminate\Support\Facades\DB::purge('sqlite');
$updates = app(\App\Services\RealtimeUpdates::class);
if (!$updates->enabled()) throw new RuntimeException('Realtime test transport was not configured.');
if (($argv[1] ?? '') === 'rollback') {
    try { \Illuminate\Support\Facades\DB::transaction(function () use ($updates) { $updates->publish([1]); throw new RuntimeException('Rollback fixture'); }); } catch (RuntimeException $error) { if ($error->getMessage() !== 'Rollback fixture') throw $error; }
} else $updates->publish([1]);
