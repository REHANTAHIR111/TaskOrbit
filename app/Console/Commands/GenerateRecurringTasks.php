<?php

namespace App\Console\Commands;

use App\Services\TaskRecurrence;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Schema;

class GenerateRecurringTasks extends Command
{
    protected $signature = 'task:generate-recurring {--limit=100}';
    protected $description = 'Create due recurring tasks once per occurrence';

    public function handle(TaskRecurrence $recurrence): int
    {
        if (!Schema::hasTable('task_recurrence_rules')) { $this->error('Apply the task recurrence migration.'); return self::FAILURE; }
        $limit = max(1, min(500, (int) $this->option('limit')));
        $result = $recurrence->run($limit);
        $this->info("Created {$result['created']} recurring tasks; {$result['failed']} need review.");
        return $result['failed'] ? self::FAILURE : self::SUCCESS;
    }
}
