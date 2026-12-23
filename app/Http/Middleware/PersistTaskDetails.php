<?php

namespace App\Http\Middleware;

use App\Services\TaskDetails;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\JsonResponse;

class PersistTaskDetails
{
    public function handle(Request $request, Closure $next)
    {
        $details = app(TaskDetails::class);
        if (!$request->isMethod('post') || !$request->is('api/task') || !$details->installed()) return $next($request);
        return DB::transaction(function () use ($request, $next, $details) {
            $response = $next($request);
            if ($response instanceof JsonResponse && $response->isSuccessful()) {
                $body = $response->getData(true);
                $id = $body['data']['task']['id'] ?? null;
                if (($body['success'] ?? false) && $id) $details->save((int) $id, (int) $request->user()->id, $request->input('advanced', []), 0, true);
            }
            return $response;
        });
    }
}
