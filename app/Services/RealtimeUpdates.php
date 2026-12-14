<?php

namespace App\Services;

use Illuminate\Support\Facades\Broadcast;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class RealtimeUpdates
{
    public function enabled(): bool
    {
        $driver = (string) config('broadcasting.default');
        $connection = config('broadcasting.connections.'.$driver, []);
        return in_array($driver, ['reverb', 'pusher'], true) && !empty($connection['key']) && !empty($connection['secret']) && !empty($connection['app_id']);
    }

    public function recipients(int $actor): array
    {
        if (!Schema::hasTable('workspace_memberships')) return [$actor];
        $workspaces = DB::table('workspace_memberships')->where('user_id', $actor)->whereIn('status', ['active', 'pending'])->pluck('workspace_id');
        return array_values(array_unique(array_merge([$actor], DB::table('workspace_memberships')->whereIn('workspace_id', $workspaces)->whereIn('status', ['active', 'pending'])->pluck('user_id')->map(fn ($id) => (int) $id)->all())));
    }

    /** Only invalidations leave the server; clients must refetch through authorized APIs. */
    public function publish(array $recipients, string $event = 'data.changed'): void
    {
        if (!$this->enabled()) return;
        if (!in_array($event, ['data.changed', 'notifications.changed'], true)) throw new \InvalidArgumentException('Unsupported realtime event.');
        $driver = (string) config('broadcasting.default');
        $send = function () use ($recipients, $event, $driver) {
            try {
                $channels = array_map(fn ($id) => 'private-App.Models.User.'.(int) $id, array_values(array_unique($recipients)));
                foreach (array_chunk($channels, 100) as $chunk) Broadcast::connection($driver)->broadcast($chunk, $event, ['revision' => (string) \Illuminate\Support\Str::uuid()]);
            } catch (\Throwable $error) {
                Log::warning('Realtime update deferred; clients will refresh on reconnect.', ['exception' => get_class($error)]);
            }
        };
        if (DB::transactionLevel() > 0) DB::afterCommit($send); else $send();
    }
}
