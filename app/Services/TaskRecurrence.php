<?php

namespace App\Services;

use App\Http\Controllers\Api\TaskController;
use App\Http\Controllers\Api\WorkspaceTaskController;
use App\Models\Task;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class TaskRecurrence
{
    public function nextOn(array $rule, string $after): ?string
    {
        $start = CarbonImmutable::parse($rule['starts_on'], 'UTC')->startOfDay();
        $candidate = CarbonImmutable::parse($after, 'UTC')->startOfDay()->addDay();
        if ($candidate->lessThan($start)) $candidate = $start;
        $end = !empty($rule['ends_on']) ? CarbonImmutable::parse($rule['ends_on'], 'UTC')->startOfDay() : null;
        $interval = max(1, (int) $rule['interval']);
        for ($days = 0; $days < 36600; $days++, $candidate = $candidate->addDay()) {
            if ($end && $candidate->greaterThan($end)) return null;
            if ($rule['frequency'] === 'daily' && (int) $start->diffInDays($candidate) % $interval === 0) return $candidate->toDateString();
            if ($rule['frequency'] === 'weekly') {
                $week = (int) $start->startOfWeek()->diffInWeeks($candidate->startOfWeek());
                $weekdays = is_array($rule['weekdays']) ? $rule['weekdays'] : json_decode($rule['weekdays'] ?: '[]', true);
                if ($week % $interval === 0 && in_array($candidate->dayOfWeekIso, $weekdays, true)) return $candidate->toDateString();
            }
            if ($rule['frequency'] === 'monthly') {
                $months = ($candidate->year - $start->year) * 12 + $candidate->month - $start->month;
                if ($months % $interval === 0 && $candidate->day === min($start->day, $candidate->daysInMonth)) return $candidate->toDateString();
            }
        }
        return null;
    }

    public function sync(int $task, int $actor, array $config, ?object $assignment): void
    {
        $existing = DB::table('task_recurrence_rules')->where('task_id', $task)->lockForUpdate()->first();
        if (empty($config['enabled'])) {
            if ($existing) DB::table('task_recurrence_rules')->where('task_id', $task)->update(['status' => 'stopped', 'next_on' => null, 'updated_at' => now()]);
            return;
        }
        $timezone = $assignment ? (app(TeamSchedulePolicy::class)->resolve((int) $assignment->workspace_id, (int) $assignment->department_id, (int) $assignment->team_id, (int) $assignment->assignee_id)['settings']['timezone'] ?? config('app.timezone')) : config('app.timezone');
        $today = CarbonImmutable::now($timezone)->toDateString();
        $last = DB::table('task_recurrence_occurrences')->where('source_task_id', $task)->max('occurrence_on');
        $after = $last && $last >= $today ? $last : CarbonImmutable::parse($today, 'UTC')->subDay()->toDateString();
        $rule = [
            'starts_on' => $config['starts_on'], 'ends_on' => $config['ends_on'] ?? null,
            'frequency' => $config['frequency'], 'interval' => (int) $config['interval'], 'weekdays' => $config['weekdays'] ?? [],
        ];
        $next = $this->nextOn($rule, $after);
        $count = (int) ($existing->generated_count ?? 0);
        $status = $next && (empty($config['max_occurrences']) || $count < (int) $config['max_occurrences']) ? 'active' : 'stopped';
        DB::table('task_recurrence_rules')->updateOrInsert(['task_id' => $task], [
            'actor_id' => $actor, 'workspace_id' => $assignment?->workspace_id, 'team_id' => $assignment?->team_id,
            'timezone' => $timezone, 'frequency' => $rule['frequency'], 'interval' => $rule['interval'], 'weekdays' => json_encode($rule['weekdays'], JSON_THROW_ON_ERROR),
            'starts_on' => $rule['starts_on'], 'ends_on' => $rule['ends_on'], 'window_days' => (int) ($config['window_days'] ?? 7),
            'max_occurrences' => $config['max_occurrences'] ?? null, 'next_on' => $next, 'status' => $status,
            'generated_count' => $count, 'last_error' => null, 'created_at' => $existing->created_at ?? now(), 'updated_at' => now(),
        ]);
    }

    public function skip(int $task, ?string $on = null): ?string
    {
        return DB::transaction(function () use ($task, $on) {
            $rule = DB::table('task_recurrence_rules')->where('task_id', $task)->lockForUpdate()->first();
            abort_unless($rule && $rule->status === 'active' && $rule->next_on, 422, 'No upcoming occurrence is available to skip.');
            $date = $on ?? $rule->next_on;
            $today = CarbonImmutable::now($rule->timezone)->toDateString();
            abort_if($date < $today || $date < $rule->next_on, 422, 'Choose an upcoming occurrence.');
            abort_unless($this->nextOn((array) $rule, CarbonImmutable::parse($date, 'UTC')->subDay()->toDateString()) === $date, 422, 'That date is not in this repeat series.');
            $existing = DB::table('task_recurrence_occurrences')->where('source_task_id', $task)->where('occurrence_on', $date)->first();
            abort_if($existing && $existing->status !== 'skipped', 422, 'This occurrence has already been created.');
            if (!$existing) DB::table('task_recurrence_occurrences')->insert(['source_task_id' => $task, 'occurrence_on' => $date, 'status' => 'skipped', 'created_at' => now(), 'updated_at' => now()]);
            if ($date !== $rule->next_on) return $rule->next_on;
            $next = $this->nextOn((array) $rule, $date);
            while ($next && DB::table('task_recurrence_occurrences')->where('source_task_id', $task)->where('occurrence_on', $next)->where('status', 'skipped')->exists()) $next = $this->nextOn((array) $rule, $next);
            DB::table('task_recurrence_rules')->where('task_id', $task)->update(['next_on' => $next, 'status' => $next ? 'active' : 'stopped', 'updated_at' => now()]);
            return $next;
        });
    }

    public function run(int $limit = 100): array
    {
        $made = 0; $failed = 0; $processed = 0;
        // A date can already be due east of UTC while it is still tomorrow in UTC.
        // Scan past entries that are not due in their own timezone so they cannot
        // use the run limit and delay due tasks with the same calendar date.
        $cutoff = CarbonImmutable::now('UTC')->addDay()->toDateString();
        $rules = DB::table('task_recurrence_rules')->where('status', 'active')->whereNotNull('next_on')->where('next_on', '<=', $cutoff)->orderBy('next_on')->orderBy('task_id')->cursor();
        foreach ($rules as $candidate) {
            if ($processed >= $limit) break;
            $taskId = $candidate->task_id;
            try {
                DB::transaction(function () use ($taskId, &$made, &$processed) {
                    $rule = DB::table('task_recurrence_rules')->where('task_id', $taskId)->lockForUpdate()->first();
                    if (!$rule || $rule->status !== 'active' || !$rule->next_on) return;
                    $assignment = $rule->workspace_id ? DB::table('workspace_task_assignments')->where('task_id', $taskId)->first() : null;
                    if ($rule->workspace_id && (!$assignment || (int) $assignment->workspace_id !== (int) $rule->workspace_id)) throw new \DomainException('Source task assignment changed.');
                    $timezone = $assignment ? (app(TeamSchedulePolicy::class)->resolve((int) $assignment->workspace_id, (int) $assignment->department_id, (int) $assignment->team_id, (int) $assignment->assignee_id)['settings']['timezone'] ?? config('app.timezone')) : config('app.timezone');
                    if ($timezone !== $rule->timezone) { DB::table('task_recurrence_rules')->where('task_id', $taskId)->update(['timezone' => $timezone, 'updated_at' => now()]); $rule->timezone = $timezone; }
                    if ($rule->next_on > CarbonImmutable::now($rule->timezone)->toDateString()) return;
                    $processed++;
                    $source = Task::whereKey($taskId)->first();
                    if (!$source || $source->deleted_at) { DB::table('task_recurrence_rules')->where('task_id', $taskId)->update(['status' => 'stopped', 'next_on' => null, 'updated_at' => now()]); return; }
                    if (DB::table('task_recurrence_occurrences')->where('source_task_id', $taskId)->where('occurrence_on', $rule->next_on)->exists()) {
                        $next = $this->nextOn((array) $rule, $rule->next_on);
                        DB::table('task_recurrence_rules')->where('task_id', $taskId)->update(['next_on' => $next, 'status' => $next ? 'active' : 'stopped', 'updated_at' => now()]); return;
                    }
                    $actor = User::findOrFail($rule->actor_id);
                    $on = CarbonImmutable::parse($rule->next_on, $rule->timezone);
                    $until = $on->addDays((int) $rule->window_days - 1)->toDateString();
                    $payload = ['task_name' => $source->task_name, 'description' => $source->description, 'priority' => $source->priority,
                        'start_date' => $on->toDateString(), 'end_date' => $until, 'schedule_mode' => 'automatic'];
                    $details = app(TaskDetails::class);
                    $attributes = $details->attributes((int) $taskId);
                    $advanced = array_intersect_key($attributes, array_flip(['instructions', 'tags', 'checklist', 'visibility', 'qa_required_files', 'qa_checklist_required', 'notifications']));
                    if (isset($advanced['checklist'])) $advanced['checklist'] = array_map(fn ($item) => array_replace($item, ['done' => false]), $advanced['checklist']);
                    $activeFieldIds = $details->definitions($rule->workspace_id ? (int) $rule->workspace_id : null, $rule->team_id ? (int) $rule->team_id : null, (int) $actor->id, true)->pluck('id')->all();
                    $customValues = array_intersect_key($attributes['custom_values'] ?? [], array_flip($activeFieldIds));
                    if ($customValues) $advanced['custom_values'] = $customValues;
                    $payload['advanced'] = $advanced;
                    if ($rule->workspace_id) {
                        $payload += ['assignee_id' => (int) $assignment->assignee_id, 'estimated_minutes' => (int) $assignment->estimated_minutes, 'expected_timezone' => $rule->timezone];
                    } else $payload += ['user_id' => (int) $source->user_id, 'hour' => (float) $source->hour];
                    $request = Request::create('/api/task', 'POST', $payload);
                    $request->setUserResolver(fn () => $actor);
                    $response = $rule->workspace_id
                        ? app()->call([app(WorkspaceTaskController::class), 'store'], ['request' => $request, 'workspace' => (int) $rule->workspace_id, 'team' => (int) $rule->team_id])
                        : app(TaskController::class)->store($request);
                    $result = $response->getData(true);
                    if ($response->getStatusCode() !== 201 || empty($result['success'])) throw new \DomainException($result['message'] ?? 'Recurring task could not be scheduled.');
                    $created = (int) ($rule->workspace_id ? $result['data']['id'] : $result['data']['task']['id']);
                    if (!$rule->workspace_id && $advanced) app(TaskDetails::class)->save($created, (int) $actor->id, $advanced, 0, true);
                    if (!$rule->workspace_id) app(RealtimeUpdates::class)->publish([(int) $source->user_id]);
                    DB::table('task_recurrence_occurrences')->insert(['source_task_id' => $taskId, 'occurrence_on' => $rule->next_on, 'created_task_id' => $created, 'status' => 'created', 'created_at' => now(), 'updated_at' => now()]);
                    $count = (int) $rule->generated_count + 1;
                    $next = $this->nextOn((array) $rule, $rule->next_on);
                    $active = $next && (!$rule->max_occurrences || $count < (int) $rule->max_occurrences);
                    DB::table('task_recurrence_rules')->where('task_id', $taskId)->update(['generated_count' => $count, 'next_on' => $active ? $next : null, 'status' => $active ? 'active' : 'stopped', 'last_error' => null, 'updated_at' => now()]);
                    $made++;
                });
            } catch (\Throwable $error) {
                $failed++;
                DB::table('task_recurrence_rules')->where('task_id', $taskId)->update(['last_error' => mb_substr($error->getMessage(), 0, 500), 'updated_at' => now()]);
            }
        }
        return ['created' => $made, 'failed' => $failed];
    }
}
