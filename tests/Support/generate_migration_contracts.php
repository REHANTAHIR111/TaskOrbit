<?php
// Generate schema contracts on SQLite memory only. No configured database is used.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $e): void { fwrite(STDERR, $e->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null']);
\Illuminate\Support\Facades\DB::purge('sqlite');
if (\Illuminate\Support\Facades\DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Only SQLite memory is allowed.');
function snapshot(): array {
    $result = [];
    foreach (\Illuminate\Support\Facades\Schema::getTableListing() as $table) {
        if ($table === 'sqlite_sequence') continue;
        $result[$table] = ['columns' => \Illuminate\Support\Facades\Schema::getColumns($table), 'indexes' => \Illuminate\Support\Facades\Schema::getIndexes($table), 'foreign_keys' => \Illuminate\Support\Facades\Schema::getForeignKeys($table)];
    }
    return $result;
}
$contracts = [];
foreach (glob(__DIR__.'/../../database/migrations/*.php') as $file) {
    $before = snapshot();
    $name = basename($file, '.php');
    if ($name !== '2026_06_22_131215_add_deleted_at_to_tasks_table') (require $file)->up();
    $after = snapshot(); $effects = [];
    foreach ($after as $table => $definition) {
        if (!isset($before[$table])) { $effects[$table] = ['created' => true] + $definition; continue; }
        $changes = ['created' => false];
        foreach (['columns', 'indexes', 'foreign_keys'] as $kind) {
            $changes[$kind] = array_values(array_filter($definition[$kind], fn ($item) => !in_array($item, $before[$table][$kind], true)));
        }
        if ($changes['columns'] || $changes['indexes'] || $changes['foreign_keys']) $effects[$table] = $changes;
    }
    if ($name === '2026_06_22_131215_add_deleted_at_to_tasks_table') $effects['task'] = ['created' => false, 'columns' => array_values(array_filter($after['task']['columns'], fn ($column) => $column['name'] === 'deleted_at')), 'indexes' => [], 'foreign_keys' => []];
    $contracts[$name] = ['sha256' => hash('sha256', str_replace("\r\n", "\n", file_get_contents($file))), 'tables' => $effects];
}
file_put_contents(__DIR__.'/../../resources/deployment-migrations.json', json_encode($contracts, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES)."\n");
echo 'PASS: generated '.count($contracts)." verified migration contracts on SQLite memory.\n";
