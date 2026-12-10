<?php

namespace App\Console\Commands;

use App\Services\DeploymentMigrator;
use Illuminate\Console\Command;

class DeployMigrate extends Command
{
    protected $signature = 'taskorbit:deploy-migrate';
    protected $description = 'Verify existing schema, reconcile known migration history, and apply missing changes safely';

    public function handle(DeploymentMigrator $migrator): int
    {
        return $migrator->run(fn ($line) => $this->line($line));
    }
}
