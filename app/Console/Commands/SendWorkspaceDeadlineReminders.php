<?php

namespace App\Console\Commands;

use App\Services\WorkspaceDeadlineReminders;
use Illuminate\Console\Command;

class SendWorkspaceDeadlineReminders extends Command
{
    protected $signature = 'workspace:deadline-reminders {--limit=200}';
    protected $description = 'Emit timezone-aware due-today and overdue notices after verified scheduler ticks';

    public function handle(WorkspaceDeadlineReminders $reminders): int
    {
        if (!$reminders->installed()) { $this->error('Apply the deadline reminder migration.'); return self::FAILURE; }
        $count = $reminders->run(max(1, min(1000, (int) $this->option('limit'))));
        $this->info($reminders->healthy() ? "Recorded {$count} deadline reminder events." : 'Scheduler verification is warming up. No timed reminders were emitted.');
        return self::SUCCESS;
    }
}
