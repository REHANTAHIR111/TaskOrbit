<?php

namespace App\Http\Middleware;

use App\Services\WorkspaceNotificationService;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpFoundation\Response;

/** Free-host fallback: committed event emails drain after normal authenticated responses. */
class DeliverWorkspaceOutbox
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);
        if (!app()->runningInConsole() && $request->user() && $response->getStatusCode() < 500 && app(WorkspaceNotificationService::class)->installed()) {
            $due = DB::table('workspace_notifications')->where('channel', 'email')->whereIn('delivery_status', ['pending', 'processing'])->where('available_at', '<=', now())->exists();
            $request->attributes->set('workspace_outbox_due', $due);
        }
        return $response;
    }

    public function terminate(Request $request, Response $response): void
    {
        if (!$request->attributes->get('workspace_outbox_due') || !$request->user()) return;
        try { Artisan::call('workspace:deliver-notifications', ['--limit' => 3]); }
        catch (\Throwable $error) { Log::warning('Workspace outbox delivery deferred.', ['exception' => get_class($error)]); }
    }
}
