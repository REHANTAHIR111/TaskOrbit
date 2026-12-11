<?php

namespace App\Services;

use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schema;
use RuntimeException;

/** Reconcile only versioned, schema-verified effects; never guess that an old file ran. */
class DeploymentMigrator
{
    public function run(callable $write): int
    {
        $contracts = json_decode(file_get_contents(resource_path('deployment-migrations.json')), true, flags: JSON_THROW_ON_ERROR);
        $repository = app('migration.repository');
        if (!$repository->repositoryExists()) $repository->createRepository();
        $ran = array_fill_keys($repository->getRan(), true);
        foreach (app('migrator')->getMigrationFiles(database_path('migrations')) as $name => $file) {
            if (isset($ran[$name])) continue;
            $contract = $contracts[$name] ?? null;
            if ($contract && !hash_equals($contract['sha256'], hash('sha256', str_replace("\r\n", "\n", file_get_contents($file))))) throw new RuntimeException("Migration contract is out of date: {$name}");
            if ($contract && $this->reconcile($name, $contract['tables'])) {
                $repository->log($name, 0);
                $write("Verified existing schema and reconciled history: {$name}");
                continue;
            }
            // One file at a time: later duplicates are evaluated against the schema just created.
            $exit = Artisan::call('migrate', ['--force' => true, '--no-interaction' => true, '--path' => $file, '--realpath' => true]);
            $write(Artisan::output());
            if ($exit !== 0) return $exit;
            if ($contract && (str_contains($name, 'create_workspace_qa_workflows') || str_contains($name, 'create_workspace_deadline_reminders'))) $this->reconcile($name, $contract['tables']);
        }
        return 0;
    }

    private function reconcile(string $name, array $tables): bool
    {
        if (!$tables) return false;
        $present = false; $absent = false;
        foreach ($tables as $table => $effect) {
            if (!Schema::hasTable($table)) { $absent = true; continue; }
            $columns = collect(Schema::getColumns($table))->keyBy('name');
            foreach ($effect['columns'] as $expected) {
                $actual = $columns->get($expected['name']);
                if (!$actual) {
                    if ($effect['created']) throw new RuntimeException("Existing table {$table} is incomplete: missing {$expected['name']}. No history was adopted for {$name}.");
                    $absent = true;
                    continue;
                }
                $present = true;
                $actorColumn = $table === 'workspace_events' && $expected['name'] === 'actor_id';
                $systemActor = $actorColumn && !$expected['nullable'] && $actual['nullable'] && Schema::hasTable('workspace_scheduler_heartbeats') && Schema::hasTable('workspace_task_reminders');
                $pendingSystemActor = $actorColumn && $expected['nullable'] && !$actual['nullable'] && str_contains($name, 'create_workspace_deadline_reminders');
                if ($pendingSystemActor) $absent = true;
                if ($this->family($actual['type_name']) !== $this->family($expected['type_name']) || ((bool) $actual['nullable'] !== (bool) $expected['nullable'] && !$systemActor && !$pendingSystemActor)) throw new RuntimeException("Incompatible existing column {$table}.{$expected['name']}; no automatic conversion or data deletion is allowed.");
                if ($expected['default'] !== null && $this->defaultValue($actual['default']) !== $this->defaultValue($expected['default'])) throw new RuntimeException("Incompatible default on {$table}.{$expected['name']}.");
            }
        }
        if (!$present) return false;
        if ($absent) {
            if (str_contains($name, 'create_organization_workspaces') || str_contains($name, 'create_workspace_qa_workflows') || str_contains($name, 'create_workspace_deadline_reminders')) return false; // Original migration is explicitly resumable.
            $this->repairAdditions($name);
        }
        // Segment creation includes a real data backfill: always run its idempotent original up().
        if (str_contains($name, 'create_task_segments_table')) {
            foreach ($tables as $table => $effect) if (Schema::hasTable($table)) $this->ensureKeys($table, $effect);
            return false;
        }
        foreach ($tables as $table => $effect) {
            if (!Schema::hasTable($table)) throw new RuntimeException("Required table {$table} is still missing after reconciliation.");
            foreach ($effect['columns'] as $column) if (!Schema::hasColumn($table, $column['name'])) throw new RuntimeException("Required column {$table}.{$column['name']} is still missing.");
            $this->ensureKeys($table, $effect);
        }
        return true;
    }

    private function family(string $type): string
    {
        $type = strtolower($type);
        if (preg_match('/int|bool/', $type)) return 'integer';
        if (in_array($type, ['datetime', 'timestamp'], true)) return 'datetime';
        if (in_array($type, ['json', 'text', 'mediumtext', 'longtext'], true)) return 'text';
        if (in_array($type, ['varchar', 'char', 'string'], true)) return 'string';
        return $type;
    }

    private function defaultValue($value): string
    {
        return strtolower(trim(str_replace(['(', ')'], '', (string) $value), "'\" "));
    }

    private function repairAdditions(string $name): void
    {
        if (str_contains($name, 'add_task_completion_and_activity_history')) {
            if (!Schema::hasColumn('task', 'completed_at')) Schema::table('task', fn (Blueprint $t) => $t->timestamp('completed_at')->nullable()->index());
            if (!Schema::hasTable('task_activities')) Schema::create('task_activities', function (Blueprint $t) {
                $t->id(); $t->unsignedBigInteger('task_id')->index(); $t->unsignedBigInteger('owner_id')->index(); $t->unsignedBigInteger('actor_id')->index();
                $t->string('action', 40); $t->json('changes')->nullable(); $t->timestamp('created_at')->index(); $t->index(['owner_id', 'created_at']);
            });
            return;
        }
        $columns = match (true) {
            str_contains($name, 'add_deleted_at_to_tasks_table') => ['task', ['deleted_at' => 'timestamp']],
            str_contains($name, 'add_task_due_date') => ['task', ['due_date' => 'date']],
            str_contains($name, 'add_workspace_task_schedule_windows') => ['workspace_task_assignments', ['window_start_date' => 'date', 'window_end_date' => 'date']],
            str_contains($name, 'add_utc_context_to_task_segments') => ['task_segments', ['starts_at_utc' => 'dateTime', 'ends_at_utc' => 'dateTime', 'source_timezone' => 'string']],
            default => null,
        };
        if (!$columns) throw new RuntimeException("Partially installed migration {$name} needs explicit schema review. Existing data was preserved.");
        [$table, $definitions] = $columns;
        foreach ($definitions as $column => $type) if (!Schema::hasColumn($table, $column)) Schema::table($table, function (Blueprint $t) use ($column, $type) {
            ($type === 'string' ? $t->string($column, 64) : $t->{$type}($column))->nullable();
        });
    }

    private function ensureKeys(string $table, array $effect): void
    {
        $indexes = Schema::getIndexes($table);
        foreach ($effect['indexes'] as $expected) {
            $matches = array_filter($indexes, fn ($actual) => $actual['columns'] === $expected['columns'] && (bool) $actual['unique'] === (bool) $expected['unique'] && (bool) $actual['primary'] === (bool) $expected['primary']);
            if ($matches) continue;
            if ($expected['primary'] && array_filter($indexes, fn ($index) => $index['primary'])) throw new RuntimeException("Incompatible primary key on {$table}.");
            Schema::table($table, function (Blueprint $t) use ($expected) {
                if ($expected['primary']) $t->primary($expected['columns']);
                else $t->{$expected['unique'] ? 'unique' : 'index'}($expected['columns'], str_starts_with($expected['name'], 'sqlite_') ? null : $expected['name']);
            });
            $indexes = Schema::getIndexes($table);
        }
        $foreign = Schema::getForeignKeys($table);
        foreach ($effect['foreign_keys'] as $expected) {
            $matches = array_filter($foreign, fn ($actual) => $actual['columns'] === $expected['columns'] && $actual['foreign_table'] === $expected['foreign_table'] && $actual['foreign_columns'] === $expected['foreign_columns'] && $this->action($actual['on_delete']) === $this->action($expected['on_delete']) && $this->action($actual['on_update']) === $this->action($expected['on_update']));
            if ($matches) continue;
            if (array_filter($foreign, fn ($key) => $key['columns'] === $expected['columns'])) throw new RuntimeException("Incompatible foreign key on {$table}.");
            Schema::table($table, function (Blueprint $t) use ($expected) {
                $t->foreign($expected['columns'])->references($expected['foreign_columns'])->on($expected['foreign_table'])->onDelete($expected['on_delete'])->onUpdate($expected['on_update']);
            });
            $foreign = Schema::getForeignKeys($table);
        }
    }

    private function action(string $action): string
    {
        return str_replace('no action', 'restrict', strtolower($action));
    }
}
