<?php
// Must be launched by test-isolated-mariadb.ps1; never uses the configured application database.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';
set_exception_handler(function (Throwable $e): void { fwrite(STDERR, $e->getMessage()."\n"); exit(1); });
$directory = getenv('TASKORBIT_MYSQL_RACE_DIR'); $port = (int) getenv('TASKORBIT_MYSQL_RACE_PORT');
if (!$directory || !is_dir($directory) || realpath(dirname($directory)) !== realpath(sys_get_temp_dir()) || !str_starts_with(basename($directory), 'taskorbit-mysql-') || $port < 1024 || $port > 65535) throw new RuntimeException('Refusing unverified server.');
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $e): void { fwrite(STDERR, $e->getMessage()."\n"); exit(1); });
config(['logging.default' => 'null', 'database.default' => 'mysql', 'database.connections.mysql.url' => null, 'database.connections.mysql.host' => '127.0.0.1', 'database.connections.mysql.port' => $port, 'database.connections.mysql.database' => null, 'database.connections.mysql.username' => 'root', 'database.connections.mysql.password' => '', 'database.connections.mysql.unix_socket' => '', 'database.connections.mysql.options' => []]);
use Illuminate\Support\Facades\DB;
DB::purge('mysql');
$server = DB::selectOne('SELECT @@port AS port, @@datadir AS datadir');
if ((int) $server->port !== $port || strcasecmp(rtrim(str_replace('\\', '/', realpath($server->datadir)), '/'), rtrim(str_replace('\\', '/', realpath($directory)), '/')) !== 0) throw new RuntimeException('Temporary server directory mismatch.');
DB::statement('CREATE DATABASE taskorbit_deployment_regression CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
config(['database.connections.mysql.database' => 'taskorbit_deployment_regression']); DB::purge('mysql');
$run = fn () => app(\App\Services\DeploymentMigrator::class)->run(fn ($line) => fwrite(STDERR, $line."\n"));
if ($run() !== 0 || DB::table('migrations')->count() !== 18) throw new RuntimeException('Fresh MariaDB migration chain failed.');
DB::table('users')->insert(['id' => 1, 'first_name' => 'Preserve', 'last_name' => 'User', 'password' => 'unchanged']);
DB::table('task')->insert(['id' => 1, 'user_id' => 1, 'task_name' => 'Preserve deleted work', 'deleted_at' => '2030-01-01 12:00:00']);
$before = DB::table('task')->get()->toJson();
DB::table('migrations')->delete();
if ($run() !== 0 || DB::table('migrations')->count() !== 18 || DB::table('task')->get()->toJson() !== $before) throw new RuntimeException('MariaDB history reconciliation failed to preserve data.');
if ($run() !== 0 || DB::table('migrations')->count() !== 18) throw new RuntimeException('MariaDB repeated deployment failed.');
echo "PASS: full 18-migration chain and imported-history reconciliation preserve data on isolated MariaDB.\n";
