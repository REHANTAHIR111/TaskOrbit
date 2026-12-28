<?php
// All schema and data changes in this regression are confined to SQLite memory.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $e): void { fwrite(STDERR, $e->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null']);
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use App\Services\DeploymentMigrator;
$fresh = function () {
    DB::purge('sqlite');
    if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing persistent database.');
};
$run = fn () => app(DeploymentMigrator::class)->run(function ($line) {});
$fresh();
$exit = \Illuminate\Support\Facades\Artisan::call('taskorbit:deploy-migrate', []);
if ($exit !== 0 || DB::table('migrations')->count() !== 30) throw new RuntimeException('Registered deployment command failed on the fresh full migration chain (exit '.$exit.', migrations '.DB::table('migrations')->count().'): '.\Illuminate\Support\Facades\Artisan::output());
DB::table('users')->insert(['id' => 1, 'first_name' => 'Preserve', 'last_name' => 'Me', 'email' => 'test@example.test', 'password' => 'unchanged']);
DB::table('task')->insert(['id' => 1, 'user_id' => 1, 'task_name' => 'Deleted task', 'deleted_at' => '2030-01-01 09:00:00']);
$before = DB::table('task')->get()->toJson();
// Simulate an imported live database whose schema exists but ledger rows are absent.
DB::table('migrations')->delete();
if ($run() !== 0 || DB::table('migrations')->count() !== 30 || DB::table('task')->get()->toJson() !== $before) throw new RuntimeException('Imported baseline was not adopted without data loss.');
if ($run() !== 0 || DB::table('migrations')->count() !== 30) throw new RuntimeException('Repeated reconciliation was not idempotent.');
// A timeout partway through Phase 3 DDL must resume rather than replay old schema.
DB::table('migrations')->where('migration', '2026_12_10_000001_create_workspace_qa_workflows')->delete();
Schema::drop('workspace_notifications');
Schema::drop('workspace_notification_preferences');
if ($run() !== 0 || !Schema::hasTable('workspace_notifications') || !Schema::hasTable('workspace_notification_preferences') || DB::table('task')->get()->toJson() !== $before) throw new RuntimeException('Partial Phase 3 migration did not resume without changing existing data.');

// Resume after a partial deadline migration without replaying the original actor contract.
DB::table('migrations')->where('migration', '2026_12_11_000001_create_workspace_deadline_reminders')->delete();
Schema::drop('workspace_task_reminders');
Schema::table('workspace_events', fn ($t) => $t->unsignedBigInteger('actor_id')->nullable(false)->change());
if ($run() !== 0 || !Schema::hasTable('workspace_task_reminders') || !collect(Schema::getColumns('workspace_events'))->firstWhere('name', 'actor_id')['nullable']) throw new RuntimeException('Partial deadline schema did not resume.');

$fresh();
(require database_path('migrations/2014_10_12_000000_create_users_table.php'))->up();
(require database_path('migrations/2026_06_17_132859_create_task_table.php'))->up();
Schema::table('task', fn ($t) => $t->timestamp('completed_at')->nullable());
DB::table('task')->insert(['id' => 1, 'task_name' => 'Keep completed value', 'completed_at' => '2030-01-01 12:00:00']);
if ($run() !== 0 || DB::table('task')->value('completed_at') !== '2030-01-01 12:00:00' || !Schema::hasTable('task_activities')) throw new RuntimeException('Partially applied completion migration was not resumed safely.');
$fresh();
Schema::create('users', fn ($t) => $t->id());
try { $run(); throw new RuntimeException('Incomplete table was silently accepted.'); }
catch (RuntimeException $e) { if (!str_contains($e->getMessage(), 'incomplete')) throw $e; }
if (DB::table('migrations')->count() !== 0) throw new RuntimeException('Incompatible schema was falsely recorded as complete.');
echo "PASS: all 30 migrations, imported history, repeated deployment, partial completion, and incompatible-schema refusal (SQLite memory).\n";
