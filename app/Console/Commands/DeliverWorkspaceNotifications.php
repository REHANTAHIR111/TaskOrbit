<?php

namespace App\Console\Commands;

use App\Services\WorkspaceNotificationService;
use Illuminate\Console\Command;

class DeliverWorkspaceNotifications extends Command
{
    protected $signature = 'workspace:deliver-notifications {--limit=100 : Maximum committed outbox messages per run}';
    protected $description = 'Deliver committed workspace notification emails with visibility checks and retry leases';

    public function handle(WorkspaceNotificationService $service): int
    {
        if (!$service->installed()) { $this->error('Apply the Phase 3 migration before running notification delivery.'); return self::FAILURE; }
        ['sent' => $sent, 'retry' => $retry, 'skipped' => $skipped] = $service->deliverEmails((int) $this->option('limit'));
        $digests = $service->deliverDigests((int) $this->option('limit'));
        $this->info("Delivered {$sent} emails and {$digests['sent']} digests; retry/failed ".($retry + $digests['retry'])."; skipped ".($skipped + $digests['skipped']).'.');
        return $retry || $digests['retry'] ? self::FAILURE : self::SUCCESS;
    }
}
