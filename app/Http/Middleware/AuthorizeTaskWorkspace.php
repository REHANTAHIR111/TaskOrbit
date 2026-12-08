<?php

namespace App\Http\Middleware;

use App\Models\Task;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class AuthorizeTaskWorkspace
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();
        if (!$user) {
            return response()->json(['success' => false, 'message' => 'Please sign in.'], 401);
        }

        $action = $request->route()->getActionMethod();
        $userId = (int) $user->getAuthIdentifier();
        $userRoutes = ['getTask', 'getDeletedData', 'getSlotSetting'];
        if (in_array($action, $userRoutes, true)) {
            if ((int) $request->route('id') !== $userId) {
                abort(404);
            }
            $request->merge(['id' => $userId, 'user_id' => $userId]);
        } else {
            $request->merge(['user_id' => $userId]);
        }

        $singleActions = ['edit', 'update', 'destroy', 'previewTaskSchedule', 'previewRestore', 'restoreData', 'taskDeletePermanant', 'setCompletion', 'moveCalendarTask'];
        if (in_array($action, $singleActions, true)) {
            $id = $request->route('task') ?? $request->route('id');
            if (!Task::withTrashed()->personal()->whereKey($id)->where('user_id', $userId)->exists()) {
                abort(404);
            }
        }

        if (in_array($action, ['multidelete', 'restoreMultiData', 'taskMultiDeletePermanant'], true)) {
            $ids = $request->input('id');
            $ids = is_string($ids) ? explode(',', $ids) : (array) $ids;
            foreach ($ids as $id) {
                if ((!is_string($id) && !is_int($id)) || !ctype_digit((string) $id) || (int) $id < 1) {
                    abort(422, 'Invalid task selection.');
                }
            }
            $ids = array_values(array_unique(array_map('intval', $ids)));
            if ($ids && Task::withTrashed()->personal()->where('user_id', $userId)->whereIn('id', $ids)->count() !== count($ids)) {
                abort(404);
            }
        }

        $schedulingActions = ['store', 'update', 'moveCalendarTask', 'destroy', 'multidelete', 'restoreData', 'restoreMultiData', 'taskDeletePermanant', 'taskMultiDeletePermanant', 'saveSlotSetting'];
        if (!in_array($action, $schedulingActions, true)) {
            return $next($request);
        }

        try {
            return DB::transaction(function () use ($request, $next, $userId) {
                DB::table('users')->where('id', $userId)->lockForUpdate()->first();
                $before = $this->schedules($userId);
                $response = $next($request);
                if ($response->getStatusCode() >= 400) {
                    throw new \Illuminate\Http\Exceptions\HttpResponseException($response);
                }
                $after = $this->schedules($userId);
                foreach (array_unique(array_merge(array_keys($before), array_keys($after))) as $taskId) {
                    $old = $before[$taskId] ?? [];
                    $new = $after[$taskId] ?? [];
                    if ($old === $new) continue;
                    DB::table('task_activities')->insert([
                        'task_id' => $taskId,
                        'owner_id' => $userId,
                        'actor_id' => $userId,
                        'action' => 'schedule_updated',
                        'changes' => json_encode(['before' => ['segments' => $old], 'after' => ['segments' => $new]], JSON_THROW_ON_ERROR),
                        'created_at' => now(),
                    ]);
                }
                return $response;
            });
        } catch (\Illuminate\Http\Exceptions\HttpResponseException $exception) {
            return $exception->getResponse();
        }
    }

    private function schedules(int $userId): array
    {
        return DB::table('task_segments as segment')
            ->join('task', 'task.id', '=', 'segment.task_id')
            ->where('task.user_id', $userId)
            ->orderBy('segment.task_id')->orderBy('segment.segment_date')->orderBy('segment.sequence')
            ->get(['segment.task_id', 'segment.segment_date', 'segment.start_time', 'segment.end_time', 'segment.allocated_minutes'])
            ->groupBy('task_id')
            ->map(fn ($segments) => $segments->map(fn ($segment) => [
                'date' => $segment->segment_date,
                'start' => $segment->start_time,
                'end' => $segment->end_time,
                'minutes' => $segment->allocated_minutes,
            ])->values()->all())
            ->all();
    }
}
