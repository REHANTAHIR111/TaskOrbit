<?php

namespace App\Http\Middleware;

use App\Services\RealtimeUpdates;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class PublishRealtimeUpdates
{
    public function handle(Request $request, Closure $next): Response
    {
        $service = app(RealtimeUpdates::class);
        $notificationOnly = $request->is('api/notifications/*/read') || $request->is('api/workspaces/*/notification-preferences');
        $before = $request->user() && $service->enabled() && !$request->isMethodSafe() ? ($notificationOnly ? [(int) $request->user()->id] : $service->recipients((int) $request->user()->id)) : [];
        $response = $next($request);
        // Login may establish the actor inside the controller. Failed writes never invalidate.
        if ($request->user() && $service->enabled() && !$request->isMethodSafe() && $response->isSuccessful() && !str_contains($request->path(), 'preview')) {
            $body = $response instanceof \Illuminate\Http\JsonResponse ? $response->getData(true) : [];
            if (($body['success'] ?? true) !== false) {
                $recipients = $notificationOnly ? [(int) $request->user()->id] : array_merge($before, $service->recipients((int) $request->user()->id));
                $service->publish($recipients, $notificationOnly ? 'notifications.changed' : 'data.changed');
            }
        }
        return $response;
    }
}
