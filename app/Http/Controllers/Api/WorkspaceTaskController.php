<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Task;
use App\Services\TaskSchedulingService;
use App\Services\TeamSchedulePolicy;
use App\Services\WorkspaceTaskAccess;
use App\Services\LocalTimeResolver;
use App\Services\ZonedTaskPlanner;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\Rule;

class WorkspaceTaskController extends Controller
{
    private function validLocalManualRange(string $startDate, string $startTime, string $endDate, string $endTime, string $timezone): bool
    {
        $resolver = new LocalTimeResolver();
        return $resolver->canRepresentRange($startDate, $startTime, $endDate, $endTime, $timezone);
    }

    private function requireUtcSchema(): void
    {
        if (!Schema::hasColumn('task_segments', 'starts_at_utc') || !Schema::hasColumn('task_segments', 'ends_at_utc') || !Schema::hasColumn('task_segments', 'source_timezone')) {
            abort(503, 'Apply the task segment UTC migration before scheduling in another timezone.');
        }
    }

    private function zonedSegments(int $assignee, array $schedule, array $policy, string $timezone, ?int $excludeTaskId = null): ?array
    {
        $this->requireUtcSchema();
        if ($schedule['mode'] === 'automatic' && !isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) {
            throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => 'Set team working hours or choose manual scheduling.']);
        }
        if ($schedule['mode'] === 'manual' && (empty($schedule['start_time']) || empty($schedule['end_time']))) {
            throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => 'Enter a start and end time.']);
        }
        $planner = app(ZonedTaskPlanner::class);
        try {
            $intervals = $schedule['mode'] === 'automatic'
                ? $planner->automatic($assignee, $schedule['start_date'], $schedule['end_date'], (int) $schedule['estimated_minutes'], $policy, $timezone, config('app.timezone'), $excludeTaskId, Carbon::now('UTC')->startOfMinute()->addMinute()->timestamp)
                : $planner->manual($assignee, $schedule['start_date'], $schedule['start_time'], $schedule['end_date'], $schedule['end_time'], (int) $schedule['estimated_minutes'], $timezone, config('app.timezone'), $excludeTaskId, $schedule['start_occurrence'] ?? null, $schedule['end_occurrence'] ?? null);
            return $intervals ? $planner->storageSegments($intervals, config('app.timezone'), $timezone) : null;
        } catch (\DomainException|\InvalidArgumentException $exception) {
            throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => $exception->getMessage()]);
        }
    }

    private function zonedExistingFits(array $segments, int $assignee, int $taskId, array $policy, string $timezone): bool
    {
        $this->requireUtcSchema();
        $planner = app(ZonedTaskPlanner::class);
        try {
            $intervals = $planner->utcIntervals($segments, config('app.timezone'));
            return !$planner->overlaps($intervals, $planner->occupied($assignee, config('app.timezone'), $taskId)) && $planner->fitsPolicy($intervals, $policy, $timezone);
        } catch (\DomainException|\InvalidArgumentException $exception) {
            throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => $exception->getMessage()]);
        }
    }
    private function scheduleHash(Task $task): string
    {
        $columns = ['segment_date', 'start_time', 'end_time', 'allocated_minutes', 'sequence'];
        $utcColumns = Schema::hasColumn('task_segments', 'starts_at_utc') ? ['starts_at_utc', 'ends_at_utc', 'source_timezone'] : [];
        $segments = $task->segments()->orderBy('segment_date')->orderBy('sequence')->get(array_merge($columns, $utcColumns))->toArray();
        $assignment = DB::table('workspace_task_assignments')->where('task_id', $task->id)->first(['workspace_id', 'department_id', 'team_id', 'assignee_id', 'estimated_minutes', 'schedule_mode', 'timezone', 'window_start_date', 'window_end_date']);
        abort_unless($assignment, 404);
        $policy = app(TeamSchedulePolicy::class)->resolve((int) $assignment->workspace_id, (int) $assignment->department_id, (int) $assignment->team_id, (int) $assignment->assignee_id)['settings'];
        $occupied = DB::table('task_segments as s')->join('task as t', 't.id', '=', 's.task_id')->where('t.user_id', $assignment->assignee_id)->whereNull('t.deleted_at')->where('t.id', '<>', $task->id)->orderBy('t.id')->orderBy('s.segment_date')->orderBy('s.sequence')->get(array_merge(['t.id', 's.segment_date', 's.start_time', 's.end_time', 's.allocated_minutes', 's.sequence'], array_map(fn ($column) => 's.'.$column, $utcColumns)));
        return hash_hmac('sha256', json_encode(['segments' => $segments, 'assignment' => $assignment, 'policy' => $policy, 'occupied' => $occupied, 'task_constraints' => ['due_date' => $task->due_date, 'completed_at' => $task->completed_at, 'priority' => $task->priority]], JSON_THROW_ON_ERROR), (string) config('app.key'));
    }
    private function scopedTask(int $workspace, int $team, int $taskId, int $actor, WorkspaceTaskAccess $access, string $permission = 'tasks.view'): Task
    {
        $scope = $access->team($workspace, $team, $actor);
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->first();
        abort_unless($assignment && $access->allowed($scope, $actor, (int) $assignment->assignee_id, $permission), 404);
        app(\App\Services\TaskDetails::class)->assertVisible($taskId, $actor, $scope);
        return Task::with('segments')->whereKey($taskId)->firstOrFail();
    }

    /** Lock before any consistent read so MySQL's repeatable-read snapshot sees the last assignee write. */
    private function lockTaskAssignee(int $workspace, int $team, int $taskId): object
    {
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->lockForUpdate()->first();
        abort_unless($assignment, 404);
        abort_unless(DB::table('users')->where('id', $assignment->assignee_id)->lockForUpdate()->first(), 404);
        return $assignment;
    }

    public function edit(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access)
    {
        $task = $this->scopedTask($workspace, $team, $taskId, (int) $request->user()->id, $access);
        $scope = $access->team($workspace, $team, (int) $request->user()->id);
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->first(['window_start_date', 'window_end_date', 'schedule_mode', 'timezone']);
        $currentPolicy = app(TeamSchedulePolicy::class)->resolve($workspace, $scope->department_id, $team, (int) $task->user_id)['settings'];
        $currentTimezone = $currentPolicy['timezone'] ?? config('app.timezone');
        $members = $scope->can_assign ? DB::table('team_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.team_id', $team)->get(['u.id', 'u.first_name', 'u.last_name', 'u.email']) : [];
        $segments = app(ZonedTaskPlanner::class)->displaySegments($task->segments->toArray(), $assignment->timezone ?? config('app.timezone'));
        $edit = $task->toArray();
        if (!empty($segments[0]['display_start_time'])) {
            $edit['start_time'] = $segments[0]['display_start_time'];
            $edit['end_time'] = $segments[count($segments) - 1]['display_end_time'];
        }
        return response()->json(['success' => true, 'editdata' => $edit, 'segments' => $segments, 'schedule_timezone' => $currentTimezone, 'saved_timezone' => $assignment->timezone ?? config('app.timezone'), 'total_allocated_minutes' => $task->segments->sum('allocated_minutes'), 'schedule_hash' => $this->scheduleHash($task), 'schedule_window' => $assignment, 'can_manage' => $scope->can_manage, 'can_assign' => $scope->can_assign, 'can_edit' => $access->allowed($scope, (int) $request->user()->id, (int) $task->user_id, 'tasks.edit'), 'can_schedule' => $access->allowed($scope, (int) $request->user()->id, (int) $task->user_id, 'schedule.manage'), 'can_complete' => $access->allowed($scope, (int) $request->user()->id, (int) $task->user_id, 'tasks.complete'), 'permissions' => $scope->permissions, 'self_member_id' => $scope->is_member ? (int) $request->user()->id : null, 'team_members' => $members, 'workflow_enabled' => app(\App\Services\WorkspaceWorkflow::class)->installed() && DB::table('workspace_task_workflows')->where('task_id', $taskId)->exists(), 'workflow_state' => app(\App\Services\WorkspaceWorkflow::class)->installed() ? DB::table('workspace_task_workflows')->where('task_id', $taskId)->value('state') : null]);
    }

    public function update(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        $data = $request->validate(['task_name' => 'required|string|max:255', 'description' => 'nullable|string', 'priority' => 'nullable|string|max:100', 'due_date' => 'nullable|date_format:Y-m-d', 'schedule' => 'sometimes|array', 'schedule.mode' => 'required_with:schedule|in:automatic,manual', 'schedule.start_date' => 'required_with:schedule|date_format:Y-m-d', 'schedule.end_date' => 'required_with:schedule|date_format:Y-m-d|after_or_equal:schedule.start_date', 'schedule.start_time' => 'nullable|date_format:H:i', 'schedule.end_time' => 'nullable|date_format:H:i', 'schedule.estimated_minutes' => 'required_with:schedule|integer|min:1|max:10080', 'schedule.expected_hash' => 'required_with:schedule|string|size:64', 'schedule.start_occurrence' => 'nullable|in:first,second', 'schedule.end_occurrence' => 'nullable|in:first,second', 'schedule.timezone' => 'sometimes|timezone']);
        return DB::transaction(function () use ($request, $workspace, $team, $taskId, $access, $data, $policies, $scheduler) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = $this->lockTaskAssignee($workspace, $team, $taskId);
            $task = $this->scopedTask($workspace, $team, $taskId, (int) $request->user()->id, $access, 'tasks.edit');
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            app(\App\Services\WorkspaceWorkflow::class)->assertEditable($taskId);
            if (isset($data['schedule'])) {
                $scheduleScope = $access->team($workspace, $team, (int) $request->user()->id);
                abort_unless($access->allowed($scheduleScope, (int) $request->user()->id, (int) $assignment->assignee_id, 'schedule.manage'), 403, 'Your role cannot change task schedules.');
                $schedule = $data['schedule'];
                if ($task->completed_at) return response()->json(['success' => false, 'message' => 'Reopen this task before rescheduling it.'], 422);
                if (!hash_equals($this->scheduleHash($task), $schedule['expected_hash'])) return response()->json(['success' => false, 'message' => 'The schedule changed. Reload the task before editing it.'], 409);
                $deadline = array_key_exists('due_date', $data) ? $data['due_date'] : $task->due_date;
                if ($deadline && $schedule['end_date'] > Carbon::parse($deadline)->format('Y-m-d')) return response()->json(['success' => false, 'message' => 'The scheduling window must end by the task deadline.'], 422);
                $scope = $access->team($workspace, $team, (int) $request->user()->id);
                $policy = $policies->resolve($workspace, $scope->department_id, $team, (int) $task->user_id)['settings'];
                $timezone = $policy['timezone'] ?? config('app.timezone');
                $savedTimezone = DB::table('workspace_task_assignments')->where('task_id', $taskId)->value('timezone') ?? config('app.timezone');
                if ($savedTimezone !== $timezone && ($schedule['timezone'] ?? null) !== $timezone) return response()->json(['success' => false, 'message' => 'The team timezone changed. Reload and confirm the timezone before rescheduling.'], 409);
                if (isset($schedule['timezone']) && $schedule['timezone'] !== $timezone) return response()->json(['success' => false, 'message' => 'The team timezone changed. Reload before rescheduling.'], 409);
                if ($timezone !== config('app.timezone')) {
                    $segments = $this->zonedSegments((int) $task->user_id, $schedule, $policy, $timezone, $taskId);
                } elseif ($schedule['mode'] === 'automatic') {
                    if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) return response()->json(['success' => false, 'message' => 'Set team working hours or choose manual scheduling.'], 422);
                    $breakStart = $policy['start_break_time'] ?? null; $breakEnd = $policy['end_break_time'] ?? null;
                    if (!isset($policy['weekly_hours']) && ($policy['start_work_time'] >= $policy['end_work_time'] || (($breakStart === null) !== ($breakEnd === null)) || ($breakStart !== null && ($breakStart < $policy['start_work_time'] || $breakEnd > $policy['end_work_time'] || $breakStart >= $breakEnd)))) return response()->json(['success' => false, 'message' => 'Check the inherited team working hours and break.'], 422);
                    $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null, 'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null, 'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
                    $segments = $scheduler->allocate((int) $task->user_id, Carbon::parse($schedule['start_date']), Carbon::parse($schedule['end_date']), $schedule['estimated_minutes'], $setting, $taskId, Carbon::now()->startOfMinute()->addMinute());
                } else {
                    if (empty($schedule['start_time']) || empty($schedule['end_time'])) return response()->json(['success' => false, 'message' => 'Enter a start and end time.'], 422);
                    if (!$this->validLocalManualRange($schedule['start_date'], $schedule['start_time'], $schedule['end_date'], $schedule['end_time'], config('app.timezone'))) return response()->json(['success' => false, 'message' => 'Choose unambiguous local times outside the daylight-saving transition.'], 422);
                    $setting = (object) ['working_days' => '1,2,3,4,5,6,7', 'start_work_time' => '00:00:00', 'end_work_time' => '23:59:59', 'start_break_time' => null, 'end_break_time' => null, 'holidays' => collect()];
                    $segments = $scheduler->allocateManual((int) $task->user_id, Carbon::parse($schedule['start_date'].' '.$schedule['start_time']), Carbon::parse($schedule['end_date'].' '.$schedule['end_time']), $schedule['estimated_minutes'], $setting, $taskId);
                }
                if (!$segments) return response()->json(['success' => false, 'message' => $this->scheduleFailureMessage($schedule, $policy, $timezone)], 422);
                $summary = $scheduler->summarize($segments);
                $task->segments()->delete();
                $scheduler->writeSegments($task, $segments);
                $task->fill(['hour' => (int) ceil($schedule['estimated_minutes'] / 60), 'start_date' => $summary['start_date'], 'end_date' => $summary['end_date'], 'start_time' => $summary['start_time'], 'end_time' => $summary['end_time']]);
                DB::table('workspace_task_assignments')->where('task_id', $taskId)->update(['estimated_minutes' => $schedule['estimated_minutes'], 'schedule_mode' => $schedule['mode'], 'timezone' => $timezone, 'window_start_date' => $schedule['start_date'], 'window_end_date' => $schedule['end_date'], 'updated_at' => now()]);
            }
            $task->fill(collect($data)->only(['task_name', 'description', 'priority', 'due_date'])->all())->save();
            return response()->json(['success' => true, 'message' => 'Task details saved.']);
        });
    }

    /** Simulate the same locked update used by commit, then roll back every write. */
    public function previewSchedule(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        $request->validate(['schedule' => 'required|array']);
        DB::beginTransaction();
        try {
            $response = $this->update($request, $workspace, $team, $taskId, $access, $policies, $scheduler);
            if ($response->getStatusCode() >= 400) return $response;
            $task = $this->scopedTask($workspace, $team, $taskId, (int) $request->user()->id, $access, 'tasks.edit');
            $timezone = DB::table('workspace_task_assignments')->where('task_id', $taskId)->value('timezone') ?? config('app.timezone');
            return response()->json(['success' => true, 'segments' => app(ZonedTaskPlanner::class)->displaySegments($task->segments->toArray(), $timezone), 'schedule_timezone' => $timezone, 'message' => 'Other task schedules will remain unchanged.']);
        } finally {
            DB::rollBack();
        }
    }

    public function completion(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access)
    {
        $workflow = app(\App\Services\WorkspaceWorkflow::class);
        if ($workflow->active($workspace, $team) || ($workflow->installed() && DB::table('workspace_task_workflows')->where('task_id', $taskId)->exists())) {
            $data = $request->validate(['completed' => 'required|boolean', 'expected_version' => 'required|integer|min:0']);
            return response()->json(['success' => true, 'data' => $workflow->transition($workspace, $team, $taskId, (int) $request->user()->id, ['state' => $data['completed'] ? 'completed' : 'in_progress', 'expected_version' => $data['expected_version']])]);
        }
        $data = $request->validate(['completed' => 'required|boolean']);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $taskId, $data, $actor, $access) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $scope = $access->team($workspace, $team, $actor);
            $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->lockForUpdate()->first();
            abort_unless($assignment && $access->allowed($scope, $actor, (int) $assignment->assignee_id, 'tasks.complete'), 404);
            app(\App\Services\TaskDetails::class)->assertVisible($taskId, $actor, $scope);
            $task = Task::whereKey($taskId)->lockForUpdate()->firstOrFail();
            if ((bool) $task->completed_at !== $data['completed']) {
                if ($data['completed']) app(\App\Services\TaskDetails::class)->assertReady($taskId);
                $task->completed_at = $data['completed'] ? now() : null;
                $task->save();
                app(\App\Services\WorkspaceNotificationService::class)->event($workspace, $actor, $taskId, $data['completed'] ? 'task_completed' : 'task_reopened', [], 'updates');
            }
            return response()->json(['success' => true]);
        });
    }

    public function trash(Request $request, int $workspace, int $team, WorkspaceTaskAccess $access)
    {
        $actor = (int) $request->user()->id;
        $scope = $access->team($workspace, $team, $actor);
        abort_unless($scope->can_view_all || $scope->is_member, 403);
        $query = DB::table('workspace_task_assignments as assignment')->join('task', 'task.id', '=', 'assignment.task_id')->where('assignment.workspace_id', $workspace)->where('assignment.team_id', $team)->whereNotNull('task.deleted_at');
        if (!$scope->can_manage) app(\App\Services\TaskDetails::class)->filterVisible($query, $actor);
        if (!$scope->can_view_all) $query->where('assignment.assignee_id', $actor);
        return response()->json(['success' => true, 'data' => $query->orderByDesc('task.deleted_at')->get(['task.id', 'task.task_name', 'task.deleted_at', 'assignment.assignee_id'])]);
    }

    /** Soft-delete the entire authorized selection atomically, preserving other schedules. */
    public function bulkRemove(Request $request, int $workspace, int $team, WorkspaceTaskAccess $access)
    {
        $data = $request->validate(['ids' => 'required|array|min:1|max:100', 'ids.*' => 'required|integer|min:1|distinct']);
        $ids = array_map('intval', $data['ids']);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $access, $ids, $actor) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $scope = $access->team($workspace, $team, $actor);
            abort_unless($scope->can_view_all || $scope->is_member, 403);
            $assignments = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)
                ->whereIn('task_id', $ids)->orderBy('assignee_id')->orderBy('task_id')->lockForUpdate()->get();
            abort_unless($assignments->count() === count($ids), 404);
            $tasks = [];
            foreach ($assignments as $assignment) {
                $locked = $this->lockTaskAssignee($workspace, $team, (int) $assignment->task_id);
                $task = $this->scopedTask($workspace, $team, (int) $assignment->task_id, $actor, $access, 'tasks.delete');
                abort_unless((int) $task->user_id === (int) $locked->assignee_id, 409);
                $tasks[] = $task;
            }
            foreach ($tasks as $task) {
                $task->delete();
                DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'task_trashed', 'details' => json_encode(['task_id' => $task->id, 'bulk' => true], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            }
            return response()->json(['success' => true, 'message' => count($tasks).' tasks moved to the team recycle bin. Other schedules remain unchanged.']);
        });
    }

    public function remove(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access)
    {
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $taskId, $actor, $access) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = $this->lockTaskAssignee($workspace, $team, $taskId);
            $task = $this->scopedTask($workspace, $team, $taskId, $actor, $access, 'tasks.delete');
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            $task->delete();
            DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'task_trashed', 'details' => json_encode(['task_id' => $taskId], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return response()->json(['success' => true, 'message' => 'Task moved to the team recycle bin. Other schedules remain unchanged.']);
        });
    }

    /** Called under the workspace and assignee locks; preview runs in an outer rollback transaction. */
    private function zonedReflow(Request $request, Task $task, object $assignment, array $policy, string $timezone, bool $restore, bool $preview, array $data, TaskSchedulingService $scheduler)
    {
        $this->requireUtcSchema();
        $planner = app(ZonedTaskPlanner::class);
        $appTimezone = config('app.timezone');
        $taskId = (int) $task->id; $assignee = (int) $task->user_id;
        try {
            $original = $planner->utcIntervals($task->segments->toArray(), $appTimezone);
            if (!$original) throw new \DomainException('This task has no valid saved schedule to reflow.');
            if ($restore && $assignment->schedule_mode === 'automatic' && !$planner->fitsPolicy($original, $policy, $timezone)) throw new \DomainException('The saved schedule is outside current availability.');
            $occupied = $planner->occupiedByTask($assignee, $appTimezone, $taskId);
            $rows = DB::table('workspace_task_assignments as a')->join('task as t', 't.id', '=', 'a.task_id')
                ->where('a.workspace_id', $assignment->workspace_id)->where('a.team_id', $assignment->team_id)->where('a.assignee_id', $assignee)
                ->where('a.schedule_mode', 'automatic')->where('a.timezone', $timezone)->whereNotNull('a.window_start_date')->whereNotNull('a.window_end_date')
                ->whereNull('t.deleted_at')->whereNull('t.completed_at')->where('t.id', '<>', $taskId)->orderBy('t.id')
                ->get(['t.id', 't.task_name', 't.due_date', 'a.estimated_minutes', 'a.window_start_date', 'a.window_end_date']);
            $candidates = [];
            foreach ($rows as $row) {
                $candidate = Task::with('segments')->findOrFail($row->id);
                $before = $candidate->segments->toArray();
                $intervals = $planner->utcIntervals($before, $appTimezone);
                if (!$intervals) continue;
                if ((int) $row->estimated_minutes !== array_sum(array_column($before, 'allocated_minutes'))) throw new \DomainException('An eligible task has inconsistent duration information. No changes were made.');
                $candidates[(int) $row->id] = ['row' => (array) $row, 'before' => $before, 'intervals' => $intervals, 'start' => min(array_column($intervals, 'start')), 'end' => max(array_column($intervals, 'end'))];
            }
            if ($restore) {
                $conflicts = [];
                foreach ($occupied as $id => $intervals) if ($planner->overlaps($original, $intervals)) $conflicts[] = (int) $id;
                foreach ($conflicts as $id) if (!isset($candidates[$id])) throw new \DomainException('A conflicting personal, manual, completed, other timezone, or other team task cannot be moved.');
                if ($conflicts) {
                    $first = min(array_map(fn ($id) => $candidates[$id]['start'], $conflicts));
                    $candidates = array_filter($candidates, fn ($candidate) => $candidate['start'] >= $first);
                } else $candidates = [];
            } else {
                $anchor = min(array_column($original, 'start'));
                $candidates = array_filter($candidates, fn ($candidate) => $candidate['start'] > $anchor);
            }
            uasort($candidates, fn ($a, $b) => [$a['start'], $a['row']['id']] <=> [$b['start'], $b['row']['id']]);
            $now = Carbon::now()->startOfMinute()->addMinute()->timestamp;
            $hash = hash_hmac('sha256', json_encode(['schedule' => $this->scheduleHash($task), 'candidates' => $candidates, 'minute' => $now], JSON_THROW_ON_ERROR), (string) config('app.key'));
            if (!$preview && !hash_equals($hash, $data['expected_hash'])) return response()->json(['success' => false, 'message' => 'The schedule changed. Preview the changes again.'], 409);
            if ($restore) {
                foreach ($candidates as $id => $candidate) Task::findOrFail($id)->segments()->delete();
                $task->restore();
                $cursor = max($now, max(array_column($original, 'end')));
            } else {
                $task->delete();
                $cursor = max($now, $anchor);
            }
            $moved = [];
            foreach ($candidates as $id => $candidate) {
                $row = $candidate['row'];
                $model = Task::findOrFail($id);
                if ($restore && $candidate['start'] >= $cursor && !$planner->overlaps($candidate['intervals'], $planner->occupied($assignee, $appTimezone, $id))) {
                    foreach ($candidate['before'] as $segment) $model->segments()->create($segment);
                    $cursor = $candidate['end'];
                    continue;
                }
                if (!$restore && $candidate['start'] <= $cursor) { $cursor = max($cursor, $candidate['end']); continue; }
                if ($restore) $cursor = max($cursor, $candidate['start']);
                $limit = $row['window_end_date'];
                if ($row['due_date'] && $row['due_date'] < $limit) $limit = $row['due_date'];
                $intervals = $planner->automatic($assignee, $row['window_start_date'], $limit, (int) $row['estimated_minutes'], $policy, $timezone, $appTimezone, $id, $cursor);
                if (!$intervals || (!$restore && $intervals[0]['start'] >= $candidate['start'])) {
                    if ($restore) throw new \DomainException('Conflicting work cannot fit within its scheduling window. No changes were made.');
                    $cursor = max($cursor, $candidate['end']);
                    continue;
                }
                $segments = $planner->storageSegments($intervals, $appTimezone, $timezone);
                $summary = $scheduler->summarize($segments);
                if (!$restore) $model->segments()->delete();
                $scheduler->writeSegments($model, $segments);
                $model->fill(['start_date' => $summary['start_date'], 'start_time' => $summary['start_time'], 'end_date' => $summary['end_date'], 'end_time' => $summary['end_time']])->save();
                $moved[] = ['id' => $id, 'task_name' => $model->task_name, 'before' => $planner->displaySegments($candidate['before'], $timezone), 'after' => $planner->displaySegments($segments, $timezone)];
                $cursor = max(array_column($intervals, 'end'));
            }
            if (!$preview) DB::table('workspace_events')->insert(['workspace_id' => $assignment->workspace_id, 'actor_id' => (int) $request->user()->id, 'action' => $restore ? 'task_restored' : 'task_trashed', 'details' => json_encode(['task_id' => $taskId, 'reflowed_task_ids' => array_column($moved, 'id')], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return response()->json(['success' => true, 'data' => ['expected_hash' => $hash, 'moved' => $moved, 'timezone' => $timezone]]);
        } catch (\DomainException|\InvalidArgumentException $exception) {
            throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => $exception->getMessage()]);
        }
    }

    private function deletionReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler, bool $preview)
    {
        $data = $request->validate($preview ? [] : ['expected_hash' => 'required|string|size:64']);
        return DB::transaction(function () use ($request, $workspace, $team, $taskId, $access, $policies, $scheduler, $preview, $data) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = $this->lockTaskAssignee($workspace, $team, $taskId);
            $task = $this->scopedTask($workspace, $team, $taskId, (int) $request->user()->id, $access, 'tasks.delete');
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            $scope = $access->team($workspace, $team, (int) $request->user()->id);
            $policy = $policies->resolve($workspace, $scope->department_id, $team, (int) $task->user_id)['settings'];
            if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) return response()->json(['success' => false, 'message' => 'Set team working hours before using reflow.'], 422);
            $timezone = $policy['timezone'] ?? config('app.timezone');
            if ($timezone !== config('app.timezone')) {
                return $this->zonedReflow($request, $task, $assignment, $policy, $timezone, false, $preview, $data, $scheduler);
            }
            $candidates = DB::table('workspace_task_assignments as a')->join('task as t', 't.id', '=', 'a.task_id')
                ->where('a.workspace_id', $workspace)->where('a.team_id', $team)->where('a.assignee_id', $task->user_id)
                ->where('a.schedule_mode', 'automatic')->where('a.timezone', config('app.timezone'))->whereNotNull('a.window_start_date')->whereNotNull('a.window_end_date')
                ->whereNull('t.deleted_at')->whereNull('t.completed_at')->where('t.id', '<>', $taskId)
                ->orderBy('t.id')->get(['t.id', 't.task_name', 't.start_date', 't.start_time', 't.end_date', 't.end_time', 't.due_date', 'a.estimated_minutes', 'a.window_start_date', 'a.window_end_date']);
            // Schedule from the next whole minute so preview and commit never place work in the past.
            $now = Carbon::now()->startOfMinute()->addMinute();
            $hash = hash_hmac('sha256', json_encode(['schedule' => $this->scheduleHash($task), 'candidates' => $candidates, 'minute' => $now->toIso8601String()], JSON_THROW_ON_ERROR), (string) config('app.key'));
            if (!$preview && !hash_equals($hash, $data['expected_hash'])) return response()->json(['success' => false, 'message' => 'The schedule changed. Preview the deletion again.'], 409);
            $original = $task->segments()->orderBy('segment_date')->orderBy('start_time')->first();
            $anchor = $original ? Carbon::parse(Carbon::parse($original->segment_date)->format('Y-m-d').' '.$original->start_time) : null;
            $task->delete();
            $moved = [];
            if ($anchor) {
                $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null, 'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null, 'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
                $ordered = $candidates->sortBy(fn ($row) => $row->start_date.' '.$row->start_time)->values();
                $cursor = $anchor->greaterThan($now) ? $anchor : $now;
                foreach ($ordered as $row) {
                    $old = Carbon::parse($row->start_date.' '.$row->start_time);
                    if ($old->lessThanOrEqualTo($anchor)) continue;
                    $oldEnd = Carbon::parse($row->end_date.' '.$row->end_time);
                    if ($old->lessThanOrEqualTo($cursor) || (int) $row->estimated_minutes < 1) { if ($oldEnd->gt($cursor)) $cursor = $oldEnd; continue; }
                    $start = Carbon::parse($row->window_start_date)->startOfDay();
                    if ($cursor->copy()->startOfDay()->gt($start)) $start = $cursor->copy()->startOfDay();
                    $limit = Carbon::parse($row->window_end_date)->startOfDay();
                    if ($row->due_date && Carbon::parse($row->due_date)->startOfDay()->lt($limit)) $limit = Carbon::parse($row->due_date)->startOfDay();
                    $segments = $scheduler->allocate((int) $task->user_id, $start, $limit, (int) $row->estimated_minutes, $setting, (int) $row->id, $cursor);
                    if (!$segments) { if ($oldEnd->gt($cursor)) $cursor = $oldEnd; continue; }
                    $summary = $scheduler->summarize($segments);
                    $newStart = Carbon::parse($summary['start_date'].' '.$summary['start_time']);
                    if (!$newStart->lt($old)) { if ($oldEnd->gt($cursor)) $cursor = $oldEnd; continue; }
                    $candidate = Task::with('segments')->findOrFail($row->id);
                    $before = $candidate->segments->toArray();
                    $candidate->segments()->delete();
                    $scheduler->writeSegments($candidate, $segments);
                    $candidate->fill(['start_date' => $summary['start_date'], 'start_time' => $summary['start_time'], 'end_date' => $summary['end_date'], 'end_time' => $summary['end_time']])->save();
                    $moved[] = ['id' => (int) $row->id, 'task_name' => $candidate->task_name, 'before' => $before, 'after' => $segments];
                    $cursor = Carbon::parse($summary['end_date'].' '.$summary['end_time']);
                }
            }
            if (!$preview) DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => (int) $request->user()->id, 'action' => 'task_trashed', 'details' => json_encode(['task_id' => $taskId, 'reflowed_task_ids' => array_column($moved, 'id')], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            $response = response()->json(['success' => true, 'data' => ['expected_hash' => $hash, 'moved' => $moved]]);
            return $response;
        });
    }

    public function previewDeletionReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        DB::beginTransaction();
        try {
            return $this->deletionReflow($request, $workspace, $team, $taskId, $access, $policies, $scheduler, true);
        } finally {
            DB::rollBack();
        }
    }

    public function commitDeletionReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        return $this->deletionReflow($request, $workspace, $team, $taskId, $access, $policies, $scheduler, false);
    }

    public function restore(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $taskId, $actor, $access, $policies, $scheduler) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = $this->lockTaskAssignee($workspace, $team, $taskId);
            $scope = $access->team($workspace, $team, $actor);
            abort_unless($assignment && $access->allowed($scope, $actor, (int) $assignment->assignee_id, 'tasks.restore'), 404);
            app(\App\Services\TaskDetails::class)->assertVisible($taskId, $actor, $scope);
            $access->requireEligibleAssignee($workspace, $team, (int) $assignment->assignee_id);
            $task = Task::onlyTrashed()->with('segments')->whereKey($taskId)->lockForUpdate()->firstOrFail();
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            $segments = $task->segments->map(fn ($segment) => $segment->toArray())->all();
            if ($scheduler->hasOverlap((int) $task->user_id, $segments, $taskId)) return response()->json(['success' => false, 'message' => 'The saved time is no longer available. The task remains in the recycle bin.'], 422);
            if ($assignment->schedule_mode === 'automatic' && $segments) {
                $policy = $policies->resolve($workspace, $scope->department_id, $team, (int) $task->user_id)['settings'];
                if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) return response()->json(['success' => false, 'message' => 'Set team working hours before restoring this automatic task.'], 422);
                $timezone = $policy['timezone'] ?? config('app.timezone');
                if ($timezone !== config('app.timezone')) {
                    $fits = $this->zonedExistingFits($segments, (int) $task->user_id, $taskId, $policy, $timezone);
                } else {
                    $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null, 'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null, 'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
                    $fits = $scheduler->fitsWorkingHours($segments, $setting);
                }
                if (!$fits) return response()->json(['success' => false, 'message' => 'The saved time is outside the member’s current availability. The task remains in the recycle bin.'], 422);
            }
            $task->restore();
            DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'task_restored', 'details' => json_encode(['task_id' => $taskId], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return response()->json(['success' => true, 'message' => 'Task restored at its saved times.']);
        });
    }

    private function restoreWithReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler, bool $preview)
    {
        $data = $request->validate($preview ? [] : ['expected_hash' => 'required|string|size:64']);
        return DB::transaction(function () use ($request, $workspace, $team, $taskId, $access, $policies, $scheduler, $preview, $data) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $actor = (int) $request->user()->id;
            $assignment = $this->lockTaskAssignee($workspace, $team, $taskId);
            $scope = $access->team($workspace, $team, $actor);
            abort_unless($assignment && $access->allowed($scope, $actor, (int) $assignment->assignee_id, 'tasks.restore'), 404);
            app(\App\Services\TaskDetails::class)->assertVisible($taskId, $actor, $scope);
            $access->requireEligibleAssignee($workspace, $team, (int) $assignment->assignee_id);
            $task = Task::onlyTrashed()->with('segments')->whereKey($taskId)->lockForUpdate()->firstOrFail();
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            $original = $task->segments->map(function ($segment) {
                $data = $segment->toArray();
                $data['segment_date'] = Carbon::parse($segment->segment_date)->format('Y-m-d');
                return $data;
            })->all();
            if (!$original || $scheduler->hasInternalOverlap($original)) return response()->json(['success' => false, 'message' => 'The saved schedule cannot be restored with reflow.'], 422);
            $policy = $policies->resolve($workspace, $scope->department_id, $team, (int) $task->user_id)['settings'];
            if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) return response()->json(['success' => false, 'message' => 'Set team working hours before using reflow.'], 422);
            $timezone = $policy['timezone'] ?? config('app.timezone');
            if ($timezone !== config('app.timezone')) return $this->zonedReflow($request, $task, $assignment, $policy, $timezone, true, $preview, $data, $scheduler);
            $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null, 'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null, 'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
            if ($assignment->schedule_mode === 'automatic' && !$scheduler->fitsWorkingHours($original, $setting)) return response()->json(['success' => false, 'message' => 'The saved schedule is outside current availability.'], 422);
            $conflictIds = [];
            foreach ($original as $segment) {
                $ids = DB::table('task_segments as s')->join('task as t', 't.id', '=', 's.task_id')->where('t.user_id', $task->user_id)->whereNull('t.deleted_at')->whereDate('s.segment_date', Carbon::parse($segment['segment_date'])->format('Y-m-d'))->where('s.start_time', '<', $segment['end_time'])->where('s.end_time', '>', $segment['start_time'])->pluck('t.id');
                foreach ($ids as $id) $conflictIds[(int) $id] = (int) $id;
            }
            $rows = DB::table('workspace_task_assignments as a')->join('task as t', 't.id', '=', 'a.task_id')->whereIn('t.id', array_values($conflictIds))->where('a.workspace_id', $workspace)->where('a.team_id', $team)->where('a.assignee_id', $task->user_id)->where('a.schedule_mode', 'automatic')->where('a.timezone', config('app.timezone'))->whereNotNull('a.window_start_date')->whereNotNull('a.window_end_date')->whereNull('t.completed_at')->orderBy('t.id')->get(['t.id', 't.task_name', 't.start_date', 't.start_time', 't.end_date', 't.end_time', 't.due_date', 'a.estimated_minutes', 'a.window_start_date', 'a.window_end_date']);
            if ($rows->count() !== count($conflictIds)) return response()->json(['success' => false, 'message' => 'A conflicting personal, manual, completed, or other team task cannot be moved.'], 422);
            if ($rows->isNotEmpty()) {
                $first = $rows->sortBy(fn ($row) => $row->start_date.' '.$row->start_time)->first();
                $firstStart = $first->start_date.' '.$first->start_time;
                $rows = DB::table('workspace_task_assignments as a')->join('task as t', 't.id', '=', 'a.task_id')
                    ->where('a.workspace_id', $workspace)->where('a.team_id', $team)->where('a.assignee_id', $task->user_id)
                    ->where('a.schedule_mode', 'automatic')->where('a.timezone', config('app.timezone'))->whereNotNull('a.window_start_date')->whereNotNull('a.window_end_date')
                    ->whereNull('t.deleted_at')->whereNull('t.completed_at')->whereNotNull('t.start_date')->whereNotNull('t.start_time')
                    ->orderBy('t.id')->get(['t.id', 't.task_name', 't.start_date', 't.start_time', 't.end_date', 't.end_time', 't.due_date', 'a.estimated_minutes', 'a.window_start_date', 'a.window_end_date'])
                    ->filter(fn ($row) => $row->start_date.' '.$row->start_time >= $firstStart)->values();
            }
            $now = Carbon::now()->startOfMinute()->addMinute();
            $hash = hash_hmac('sha256', json_encode(['schedule' => $this->scheduleHash($task), 'conflicts' => $rows, 'minute' => $now->toIso8601String()], JSON_THROW_ON_ERROR), (string) config('app.key'));
            if (!$preview && !hash_equals($hash, $data['expected_hash'])) return response()->json(['success' => false, 'message' => 'The schedule changed. Preview the restore again.'], 409);
            $plans = [];
            foreach ($rows as $row) {
                $candidate = Task::with('segments')->findOrFail($row->id);
                $plans[$row->id] = $candidate->segments->toArray();
                $candidate->segments()->delete();
            }
            $task->restore();
            $summary = $scheduler->summarize($original);
            $cursor = Carbon::parse($summary['end_date'].' '.$summary['end_time']);
            if ($now->gt($cursor)) $cursor = $now;
            $moved = [];
            foreach ($rows->sortBy(fn ($row) => $row->start_date.' '.$row->start_time)->values() as $row) {
                $previous = array_map(function ($segment) {
                    $segment['segment_date'] = Carbon::parse($segment['segment_date'])->format('Y-m-d');
                    return array_intersect_key($segment, array_flip(['id', 'segment_date', 'start_time', 'end_time', 'allocated_minutes', 'sequence', 'created_at', 'updated_at']));
                }, $plans[$row->id]);
                $oldStart = Carbon::parse($row->start_date.' '.$row->start_time);
                if ($previous && $oldStart->greaterThanOrEqualTo($cursor) && !$scheduler->hasOverlap((int) $task->user_id, $previous, (int) $row->id)) {
                    $candidate = Task::findOrFail($row->id);
                    $scheduler->writeSegments($candidate, $previous);
                    $oldSummary = $scheduler->summarize($previous);
                    $cursor = Carbon::parse($oldSummary['end_date'].' '.$oldSummary['end_time']);
                    continue;
                }
                if ($oldStart->gt($cursor)) $cursor = $oldStart;
                $start = Carbon::parse($row->window_start_date)->startOfDay();
                if ($cursor->copy()->startOfDay()->gt($start)) $start = $cursor->copy()->startOfDay();
                $limit = Carbon::parse($row->window_end_date)->startOfDay();
                if ($row->due_date && Carbon::parse($row->due_date)->startOfDay()->lt($limit)) $limit = Carbon::parse($row->due_date)->startOfDay();
                $segments = $scheduler->allocate((int) $task->user_id, $start, $limit, (int) $row->estimated_minutes, $setting, (int) $row->id, $cursor);
                if (!$segments) throw \Illuminate\Validation\ValidationException::withMessages(['schedule' => 'Conflicting work cannot fit within its scheduling window. No changes were made.']);
                $candidate = Task::findOrFail($row->id);
                $new = $scheduler->summarize($segments);
                $scheduler->writeSegments($candidate, $segments);
                $candidate->fill(['start_date' => $new['start_date'], 'start_time' => $new['start_time'], 'end_date' => $new['end_date'], 'end_time' => $new['end_time']])->save();
                $moved[] = ['id' => (int) $row->id, 'task_name' => $candidate->task_name, 'before' => $plans[$row->id], 'after' => $segments];
                $cursor = Carbon::parse($new['end_date'].' '.$new['end_time']);
            }
            if (!$preview) DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'task_restored', 'details' => json_encode(['task_id' => $taskId, 'reflowed_task_ids' => array_column($moved, 'id')], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return response()->json(['success' => true, 'data' => ['expected_hash' => $hash, 'moved' => $moved]]);
        });
    }

    public function previewRestoreReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        DB::beginTransaction();
        try { return $this->restoreWithReflow($request, $workspace, $team, $taskId, $access, $policies, $scheduler, true); }
        finally { DB::rollBack(); }
    }

    public function commitRestoreReflow(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        return $this->restoreWithReflow($request, $workspace, $team, $taskId, $access, $policies, $scheduler, false);
    }

    public function reassign(Request $request, int $workspace, int $team, int $taskId, WorkspaceTaskAccess $access, TaskSchedulingService $scheduler, TeamSchedulePolicy $policies)
    {
        $data = $request->validate(['assignee_id' => 'required|integer|min:1', 'expected_assignee_id' => 'required|integer|min:1']);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $taskId, $data, $actor, $access, $scheduler, $policies) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->lockForUpdate()->first();
            abort_unless($assignment, 404);
            $assignee = (int) $data['assignee_id'];
            DB::table('users')->whereIn('id', array_unique([(int) $assignment->assignee_id, $assignee]))->orderBy('id')->lockForUpdate()->get();
            $teamScope = $access->team($workspace, $team, $actor);
            abort_unless($teamScope->can_assign, 403);
            app(\App\Services\TaskDetails::class)->assertVisible($taskId, $actor, $teamScope);
            if ((int) $assignment->assignee_id !== (int) $data['expected_assignee_id']) {
                return response()->json(['success' => false, 'message' => 'The assignment changed. Refresh and try again.'], 409);
            }
            $access->requireEligibleAssignee($workspace, $team, $assignee);
            $task = Task::whereKey($taskId)->lockForUpdate()->firstOrFail();
            abort_unless((int) $task->user_id === (int) $assignment->assignee_id, 409);
            if ($assignee !== (int) $assignment->assignee_id) app(\App\Services\WorkspaceWorkflow::class)->assertEditable($taskId);
            $segments = DB::table('task_segments')->where('task_id', $taskId)->get()->map(fn ($segment) => (array) $segment)->all();
            if ($scheduler->hasOverlap($assignee, $segments, $taskId)) {
                return response()->json(['success' => false, 'message' => 'The selected member is unavailable during this task.'], 422);
            }
            if ($assignment->schedule_mode === 'automatic' && $assignee !== (int) $assignment->assignee_id) {
                $policy = $policies->resolve($workspace, $teamScope->department_id, $team, $assignee)['settings'];
                if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) return response()->json(['success' => false, 'message' => 'The selected member has no working hours.'], 422);
                $timezone = $policy['timezone'] ?? config('app.timezone');
                if ($timezone !== config('app.timezone')) {
                    $fits = $this->zonedExistingFits($segments, $assignee, $taskId, $policy, $timezone);
                } else {
                    $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null, 'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null, 'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
                    $fits = $scheduler->fitsWorkingHours($segments, $setting);
                }
                if (!$fits) return response()->json(['success' => false, 'message' => 'The task does not fit the selected member’s working hours.'], 422);
            }
            if ($assignee !== (int) $assignment->assignee_id) {
                $task->user_id = $assignee;
                $task->save();
                DB::table('workspace_task_assignments')->where('task_id', $taskId)->update(['assignee_id' => $assignee, 'updated_at' => now()]);
                if (app(\App\Services\WorkspaceWorkflow::class)->installed()) DB::table('workspace_task_workflows')->where('task_id', $taskId)->increment('version', 1, ['updated_at' => now()]);
                app(\App\Services\WorkspaceNotificationService::class)->event($workspace, $actor, $taskId, 'task_reassigned', ['before_assignee_id' => (int) $assignment->assignee_id, 'assignee_id' => $assignee], 'assignment');
            }
            return response()->json(['success' => true]);
        });
    }

    public function activity(Request $request, int $workspace, int $team, WorkspaceTaskAccess $access)
    {
        $actor = (int) $request->user()->id;
        $scope = $access->team($workspace, $team, $actor);
        abort_unless($scope->can_view_all || $scope->is_member, 403);
        $data = $request->validate(['assignee' => 'sometimes|integer|min:1']);
        $query = DB::table('workspace_task_assignments as assignment')->join('task', 'task.id', '=', 'assignment.task_id')
            ->where('assignment.workspace_id', $workspace)->where('assignment.team_id', $team)->whereNull('task.deleted_at');
        if (!$scope->can_manage) app(\App\Services\TaskDetails::class)->filterVisible($query, $actor);
        if (!$scope->can_view_all) $query->where('assignment.assignee_id', $actor);
        if (isset($data['assignee'])) $query->where('assignment.assignee_id', $data['assignee']);
        $names = $query->pluck('task.task_name', 'task.id');
        $ids = $names->keys();
        $events = DB::table('workspace_events as e')->leftJoin('users as u', 'u.id', '=', 'e.actor_id')
            ->where('e.workspace_id', $workspace)->whereIn('e.details->task_id', $ids)
            ->orderByDesc('e.id')->limit(20)->get(['e.id', 'e.action', 'e.created_at', 'e.details', DB::raw("COALESCE(u.first_name, 'System') as first_name"), DB::raw("COALESCE(u.last_name, '') as last_name")]);
        $events->each(function ($event) use ($names, $team) {
            $taskId = (int) (json_decode($event->details, true)['task_id'] ?? 0);
            $event->task_id = $taskId;
            $event->team_id = $team;
            $event->task_name = $names->get($taskId);
            unset($event->details);
        });
        return response()->json(['success' => true, 'data' => $events]);
    }

    public function combinedCapacity(Request $request, int $workspace, int $department, int $member, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies)
    {
        $actor = (int) $request->user()->id;
        $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($membership, 404);
        abort_unless(DB::table('departments')->where('workspace_id', $workspace)->where('id', $department)->exists(), 404);
        $canReport = in_array($membership->role, ['owner', 'admin'], true)
            || DB::table('department_memberships')->where('department_id', $department)->where('user_id', $actor)->where('role', 'manager')->exists()
            || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, 'department', $department, $actor, 'reports.view');
        abort_unless($canReport || $actor === $member, 403);
        $data = $request->validate(['start_date' => 'required|date_format:Y-m-d', 'end_date' => 'required|date_format:Y-m-d|after_or_equal:start_date']);
        abort_if(\Carbon\CarbonImmutable::parse($data['start_date'])->diffInDays(\Carbon\CarbonImmutable::parse($data['end_date'])) > 31, 422, 'Choose a range of at most 32 days.');
        $teams = DB::table('team_memberships as tm')->join('teams as t', 't.id', '=', 'tm.team_id')->where('t.department_id', $department)->where('tm.user_id', $member)->pluck('t.id');
        abort_if($teams->isEmpty(), 404);
        $windows = []; $timezones = []; $configured = true; $scheduledMinutes = 0;
        try {
            foreach ($teams as $team) {
                $access->requireEligibleAssignee($workspace, (int) $team, $member);
                $policy = $policies->resolve($workspace, $department, (int) $team, $member)['settings'];
                $timezone = $policy['timezone'] ?? config('app.timezone');
                $timezones[] = $timezone;
                $configured = $configured && (isset($policy['weekly_hours']) || (!empty($policy['working_days']) && !empty($policy['start_work_time']) && !empty($policy['end_work_time'])));
                $windows = array_merge($windows, app(\App\Services\ZonedAvailability::class)->intervals($data['start_date'], $data['end_date'], $policy, $timezone));
                $start = \Carbon\CarbonImmutable::parse($data['start_date'], $timezone)->startOfDay()->getTimestamp();
                $end = \Carbon\CarbonImmutable::parse($data['end_date'], $timezone)->addDay()->startOfDay()->getTimestamp();
                $segments = DB::table('task_segments as s')->join('task as t', 't.id', '=', 's.task_id')->join('workspace_task_assignments as a', 'a.task_id', '=', 't.id')->where('a.workspace_id', $workspace)->where('a.team_id', $team)->where('a.assignee_id', $member)->whereNull('t.deleted_at')->get(['s.segment_date', 's.start_time', 's.end_time', 's.allocated_minutes', 's.starts_at_utc', 's.ends_at_utc']);
                foreach (app(\App\Services\ZonedTaskPlanner::class)->utcIntervals($segments, config('app.timezone')) as $interval) $scheduledMinutes += max(0, min($end, $interval['end']) - max($start, $interval['start'])) / 60;
            }
            $occupied = app(\App\Services\ZonedTaskPlanner::class)->occupied($member, config('app.timezone'));
            $totals = app(\App\Services\WorkloadIntervals::class)->summarize($windows, $occupied);
        } catch (\DomainException $exception) {
            return response()->json(['success' => false, 'message' => 'Capacity is unavailable because an existing schedule requires review.'], 409);
        }
        $report = array_merge($totals, ['scheduled_minutes' => $scheduledMinutes, 'timezone' => count(array_unique($timezones)) === 1 ? $timezones[0] : 'Team timezones', 'start_date' => $data['start_date'], 'end_date' => $data['end_date'], 'schedule_configured' => $configured]);
        if ($request->query('format') === 'csv') {
            return response()->streamDownload(function () use ($report) {
                $stream = fopen('php://output', 'w');
                fputcsv($stream, array_keys($report));
                fputcsv($stream, array_values($report));
                fclose($stream);
            }, 'department-member-capacity.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
        }
        return response()->json(['success' => true, 'data' => $report]);
    }

    public function capacity(Request $request, int $workspace, int $team, int $member, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        $scope = $access->team($workspace, $team, (int) $request->user()->id);
        abort_unless($scope->can_manage || ($scope->is_member && (int) $request->user()->id === $member) || in_array('reports.view', $scope->permissions, true), 403);
        $access->requireEligibleAssignee($workspace, $team, $member);
        $data = $request->validate(['start_date' => 'required|date_format:Y-m-d', 'end_date' => 'required|date_format:Y-m-d|after_or_equal:start_date']);
        $start = \Carbon\CarbonImmutable::parse($data['start_date']);
        $end = \Carbon\CarbonImmutable::parse($data['end_date']);
        abort_if($start->diffInDays($end) > 31, 422, 'Choose a range of at most 32 days.');
        $policy = $policies->resolve($workspace, $scope->department_id, $team, $member)['settings'];
        $timezone = $policy['timezone'] ?? config('app.timezone');
        try {
            $windows = app(\App\Services\ZonedAvailability::class)->intervals($data['start_date'], $data['end_date'], $policy, $timezone);
            $busy = app(\App\Services\ZonedTaskPlanner::class)->occupied($member, config('app.timezone'));
            $totals = app(\App\Services\WorkloadIntervals::class)->summarize($windows, $busy);
            $rangeStart = \Carbon\CarbonImmutable::parse($data['start_date'], $timezone)->startOfDay()->getTimestamp();
            $rangeEnd = \Carbon\CarbonImmutable::parse($data['end_date'], $timezone)->addDay()->startOfDay()->getTimestamp();
            $segments = DB::table('task_segments as s')->join('task as t', 't.id', '=', 's.task_id')
                ->join('workspace_task_assignments as a', 'a.task_id', '=', 't.id')
                ->where('a.workspace_id', $workspace)->where('a.team_id', $team)->where('a.assignee_id', $member)
                ->whereNull('t.deleted_at')->get(['s.segment_date', 's.start_time', 's.end_time', 's.allocated_minutes', 's.starts_at_utc', 's.ends_at_utc']);
            $scheduled = app(\App\Services\ZonedTaskPlanner::class)->utcIntervals($segments, config('app.timezone'));
            $totals['scheduled_minutes'] = array_sum(array_map(fn ($interval) => max(0, min($rangeEnd, $interval['end']) - max($rangeStart, $interval['start'])) / 60, $scheduled));
        } catch (\DomainException $exception) {
            return response()->json(['success' => false, 'message' => 'Capacity is unavailable because an existing schedule requires review.'], 409);
        }
        $report = array_merge($totals, ['timezone' => $timezone, 'start_date' => $data['start_date'], 'end_date' => $data['end_date'], 'schedule_configured' => isset($policy['weekly_hours']) || (!empty($policy['working_days']) && !empty($policy['start_work_time']) && !empty($policy['end_work_time']))]);
        if ($request->query('format') === 'csv') {
            return response()->streamDownload(function () use ($report) {
                $stream = fopen('php://output', 'w');
                fputcsv($stream, array_keys($report));
                fputcsv($stream, array_values($report));
                fclose($stream);
            }, 'working-capacity.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
        }
        return response()->json(['success' => true, 'data' => $report]);
    }

    public function index(Request $request, int $workspace, int $team, WorkspaceTaskAccess $access)
    {
        $actor = (int) $request->user()->id;
        $teamScope = $access->team($workspace, $team, $actor);
        abort_unless($teamScope->can_view_all || $teamScope->is_member, 403);
        $query = DB::table('workspace_task_assignments as assignment')
            ->join('task', 'task.id', '=', 'assignment.task_id')
            ->where('assignment.workspace_id', $workspace)->where('assignment.team_id', $team)
            ->whereNull('task.deleted_at');
        if (!$teamScope->can_manage) app(\App\Services\TaskDetails::class)->filterVisible($query, $actor);
        if (!$teamScope->can_view_all) $query->where('assignment.assignee_id', $actor);
        $tasks = $query->orderByDesc('task.id')->get(['task.id', 'task.task_name', 'task.description', 'task.priority', 'task.due_date', 'task.completed_at', 'assignment.assignee_id', 'assignment.estimated_minutes', 'assignment.schedule_mode', 'assignment.timezone']);
        $segments = DB::table('task_segments')->whereIn('task_id', $tasks->pluck('id'))->orderBy('segment_date')->orderBy('sequence')->get()->groupBy('task_id');
        $tasks->each(fn ($task) => $task->segments = app(ZonedTaskPlanner::class)->displaySegments($segments->get($task->id, collect())->values(), $task->timezone ?? config('app.timezone')));
        if (app(\App\Services\WorkspaceWorkflow::class)->installed()) {
            $states = DB::table('workspace_task_workflows')->whereIn('task_id', $tasks->pluck('id'))->get()->keyBy('task_id');
            $tasks->each(function ($task) use ($states) { $state = $states->get($task->id); $task->workflow_enabled = (bool) $state; $task->workflow_state = $state->state ?? null; $task->workflow_version = $state->version ?? null; });
        }
        $fields = collect();
        $details = app(\App\Services\TaskDetails::class);
        if ($details->installed()) {
            $fields = $details->definitions($workspace, $team, $actor);
            $attributes = DB::table('task_details')->whereIn('task_id', $tasks->pluck('id'))->pluck('attributes', 'task_id');
            $allowedFields = array_fill_keys($fields->pluck('id')->map(fn ($id) => (string) $id)->all(), true);
            $tasks->each(fn ($task) => $task->custom_values = array_intersect_key(json_decode($attributes->get($task->id) ?: '{}', true)['custom_values'] ?? [], $allowedFields));
        }
        if ($request->query('format') === 'csv') {
            $assignee = $request->validate(['assignee' => 'sometimes|integer|min:1'])['assignee'] ?? null;
            if ($assignee !== null) $tasks = $tasks->where('assignee_id', (int) $assignee)->values();
            return response()->streamDownload(function () use ($tasks) {
                $stream = fopen('php://output', 'w');
                fputcsv($stream, ['task_id', 'task_name', 'assignee_id', 'priority', 'due_date', 'completed_at', 'estimated_minutes', 'scheduled_minutes', 'completed_scheduled_minutes', 'workflow_state']);
                foreach ($tasks as $task) {
                    $scheduled = collect($task->segments)->sum('allocated_minutes');
                    $row = [$task->id, $task->task_name, $task->assignee_id, $task->priority, $task->due_date, $task->completed_at, $task->estimated_minutes, $scheduled, $task->completed_at ? $scheduled : 0, $task->workflow_state ?? ''];
                    $row = array_map(fn ($value) => is_string($value) && preg_match('/^[\s]*[=+@\-\t\r]/u', $value) ? "'".$value : $value, $row);
                    fputcsv($stream, $row);
                }
                fclose($stream);
            }, 'team-tasks.csv', ['Content-Type' => 'text/csv; charset=UTF-8', 'Cache-Control' => 'private, no-store']);
        }
        return response()->json(['success' => true, 'data' => $tasks, 'fields' => $fields]);
    }

    public function store(Request $request, int $workspace, int $team, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies, TaskSchedulingService $scheduler)
    {
        $data = $request->validate([
            'task_name' => 'required|string|max:255', 'description' => 'nullable|string', 'assignee_id' => 'required|integer|min:1',
            'estimated_minutes' => 'required|integer|min:1|max:10080', 'priority' => 'nullable|string|max:100', 'due_date' => 'nullable|date_format:Y-m-d',
            'schedule_mode' => ['required', Rule::in(['automatic', 'manual'])], 'start_date' => 'required|date_format:Y-m-d',
            'end_date' => 'required|date_format:Y-m-d|after_or_equal:start_date', 'start_time' => 'nullable|date_format:H:i', 'end_time' => 'nullable|date_format:H:i', 'expected_timezone' => 'sometimes|timezone', 'start_occurrence' => 'nullable|in:first,second', 'end_occurrence' => 'nullable|in:first,second',
        ]);
        if (!empty($data['due_date']) && $data['end_date'] > $data['due_date']) {
            return response()->json(['success' => false, 'message' => 'The scheduling window must end by the task deadline.'], 422);
        }
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($data, $workspace, $team, $actor, $access, $policies, $scheduler, $request) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignee = (int) $data['assignee_id'];
            abort_unless(DB::table('users')->where('id', $assignee)->lockForUpdate()->first(), 422);
            $teamScope = $access->team($workspace, $team, $actor);
            abort_unless($teamScope->can_assign || ($teamScope->is_member && $assignee === $actor) || ($assignee === $actor && in_array('tasks.create', $teamScope->permissions, true)), 403);
            $access->requireEligibleAssignee($workspace, $team, $assignee);
            $policy = $policies->resolve($workspace, $teamScope->department_id, $team, $assignee)['settings'];
            $timezone = $policy['timezone'] ?? config('app.timezone');
            if (isset($data['expected_timezone']) && $data['expected_timezone'] !== $timezone) return response()->json(['success' => false, 'message' => 'The assignee timezone changed. Review the updated timezone and try again.'], 409);
            if ($timezone !== config('app.timezone')) {
                $schedule = ['mode' => $data['schedule_mode'], 'start_date' => $data['start_date'], 'end_date' => $data['end_date'], 'start_time' => $data['start_time'] ?? null, 'end_time' => $data['end_time'] ?? null, 'estimated_minutes' => $data['estimated_minutes'], 'start_occurrence' => $data['start_occurrence'] ?? null, 'end_occurrence' => $data['end_occurrence'] ?? null];
                $segments = $this->zonedSegments($assignee, $schedule, $policy, $timezone);
            } elseif ($data['schedule_mode'] === 'automatic') {
                if (!isset($policy['weekly_hours']) && (empty($policy['working_days']) || empty($policy['start_work_time']) || empty($policy['end_work_time']))) {
                    return response()->json(['success' => false, 'message' => 'Set team working hours or choose manual scheduling.'], 422);
                }
                $breakStart = $policy['start_break_time'] ?? null;
                $breakEnd = $policy['end_break_time'] ?? null;
                if (!isset($policy['weekly_hours']) && ($policy['start_work_time'] >= $policy['end_work_time'] || (($breakStart === null) !== ($breakEnd === null))
                    || ($breakStart !== null && ($breakStart < $policy['start_work_time'] || $breakEnd > $policy['end_work_time'] || $breakStart >= $breakEnd)))) {
                    return response()->json(['success' => false, 'message' => 'Check the inherited team working hours and break.'], 422);
                }
                $setting = (object) ['unavailable_periods' => $policy['unavailable_periods'] ?? [], 'weekly_hours' => $policy['weekly_hours'] ?? null, 'working_days' => implode(',', $policy['working_days'] ?? []), 'start_work_time' => $policy['start_work_time'] ?? null, 'end_work_time' => $policy['end_work_time'] ?? null,
                    'start_break_time' => $policy['start_break_time'] ?? null, 'end_break_time' => $policy['end_break_time'] ?? null,
                    'holidays' => collect($policy['holidays'] ?? [])->map(fn ($date) => (object) ['holiday_date' => $date])];
                $segments = $scheduler->allocate($assignee, Carbon::parse($data['start_date']), Carbon::parse($data['end_date']), $data['estimated_minutes'], $setting, null, Carbon::now()->startOfMinute()->addMinute());
            } else {
                if (empty($data['start_time']) || empty($data['end_time'])) return response()->json(['success' => false, 'message' => 'Enter a start and end time.'], 422);
                if (!$this->validLocalManualRange($data['start_date'], $data['start_time'], $data['end_date'], $data['end_time'], config('app.timezone'))) return response()->json(['success' => false, 'message' => 'Choose unambiguous local times outside the daylight-saving transition.'], 422);
                $setting = (object) ['working_days' => '1,2,3,4,5,6,7', 'start_work_time' => '00:00:00', 'end_work_time' => '23:59:59', 'start_break_time' => null, 'end_break_time' => null, 'holidays' => collect()];
                $segments = $scheduler->allocateManual($assignee, Carbon::parse($data['start_date'].' '.$data['start_time']), Carbon::parse($data['end_date'].' '.$data['end_time']), $data['estimated_minutes'], $setting);
            }
            if (!$segments) return response()->json(['success' => false, 'message' => $this->scheduleFailureMessage(['mode' => $data['schedule_mode']] + $data, $policy, $timezone)], 422);
            $summary = $scheduler->summarize($segments);
            $task = Task::create(['user_id' => $assignee, 'task_name' => $data['task_name'], 'description' => $data['description'] ?? null,
                'hour' => (int) ceil($data['estimated_minutes'] / 60), 'priority' => $data['priority'] ?? null, 'due_date' => $data['due_date'] ?? null, 'status' => 1,
                'start_date' => $summary['start_date'], 'end_date' => $summary['end_date'], 'start_time' => $summary['start_time'], 'end_time' => $summary['end_time']]);
            DB::table('workspace_task_assignments')->insert(['task_id' => $task->id, 'workspace_id' => $workspace, 'department_id' => $teamScope->department_id, 'team_id' => $team,
                'assignee_id' => $assignee, 'created_by' => $actor, 'estimated_minutes' => $data['estimated_minutes'], 'schedule_mode' => $data['schedule_mode'], 'timezone' => $timezone, 'window_start_date' => $data['start_date'], 'window_end_date' => $data['end_date'], 'created_at' => now(), 'updated_at' => now()]);
            $scheduler->writeSegments($task, $segments);
            app(\App\Services\WorkspaceWorkflow::class)->initialize($workspace, $team, $task);
            if (app(\App\Services\TaskDetails::class)->installed()) app(\App\Services\TaskDetails::class)->save($task->id, $actor, $request->input('advanced', []), 0, true);
            app(\App\Services\WorkspaceNotificationService::class)->event($workspace, $actor, $task->id, 'task_assigned', ['assignee_id' => $assignee], 'assignment');
            return response()->json(['success' => true, 'data' => ['id' => $task->id]], 201);
        });
    }

    private function scheduleFailureMessage(array $schedule, array $policy, string $timezone): string
    {
        if ($schedule['mode'] === 'manual') return 'The selected time range cannot fit the full task or overlaps another task for this assignee. Choose a free time range long enough for the task duration.';
        $start = Carbon::parse($schedule['start_date'], $timezone);
        $range = $start->format('d M Y').' to '.Carbon::parse($schedule['end_date'], $timezone)->format('d M Y');
        if ($schedule['start_date'] === $schedule['end_date']) {
            $day = isset($policy['weekly_hours']) ? collect($policy['weekly_hours'])->first(fn ($row) => (int) $row['day'] === $start->dayOfWeekIso) : null;
            $working = isset($policy['weekly_hours']) ? !empty($day['start']) && !empty($day['end']) : in_array($start->dayOfWeekIso, array_map('intval', $policy['working_days'] ?? []), true);
            if (!$working) return $start->format('l, d M Y')." is not a working day in the assignee's effective schedule (".$timezone.'). Choose a working date or extend the end date to include the next working day.';
            if (in_array($schedule['start_date'], $policy['holidays'] ?? [], true)) return $start->format('d M Y')." is a holiday in the assignee's effective schedule. Choose another date or extend the end date.";
        }
        return 'No free working time can fit the full '.$schedule['estimated_minutes'].'-minute task between '.$range.' ('.$timezone.'). Working hours may have passed, availability may be blocked, or other tasks may occupy the remaining time. Extend the end date, reduce the duration, or review the assignee working hours. Automatic scheduling stays within your selected dates.';
    }
}
