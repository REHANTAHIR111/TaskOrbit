<?php

namespace App\Services;

use Carbon\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class WorkspaceDeadlineReminders
{
    private const RUNNER = 'workspace_deadlines';

    public function installed(): bool
    {
        return Schema::hasTable('workspace_scheduler_heartbeats') && Schema::hasTable('workspace_task_reminders') && Schema::hasTable('workspace_personal_reminders');
    }

    public function healthy(): bool
    {
        if (!$this->installed()) return false;
        $row = DB::table('workspace_scheduler_heartbeats')->where('runner', self::RUNNER)->first();
        if (!$row || !$row->verified_at) return false;
        $age = Carbon::now('UTC')->timestamp - Carbon::parse($row->last_tick, 'UTC')->timestamp;
        return $age >= 0 && $age <= 180;
    }

    /** Two observed minute ticks are required; browser requests never call this. */
    public function pulse(): bool
    {
        abort_unless($this->installed(), 503, 'Apply the deadline reminder migration.');
        return DB::transaction(function () {
            $now = Carbon::now('UTC');
            DB::table('workspace_scheduler_heartbeats')->insertOrIgnore(['runner' => self::RUNNER, 'last_tick' => $now, 'verified_at' => null]);
            $row = DB::table('workspace_scheduler_heartbeats')->where('runner', self::RUNNER)->lockForUpdate()->first();
            $age = $now->timestamp - Carbon::parse($row->last_tick, 'UTC')->timestamp;
            if ($age < 0 || $age >= 40) {
                DB::table('workspace_scheduler_heartbeats')->where('runner', self::RUNNER)->update(['last_tick' => $now, 'verified_at' => $age >= 40 && $age <= 130 ? ($row->verified_at ?? $now) : null]);
            }
            return $this->healthy();
        });
    }

    public function run(int $limit = 200): int
    {
        if (!$this->pulse()) return 0;
        $sent = 0;
        DB::table('task')->join('workspace_task_assignments as assignment', 'assignment.task_id', '=', 'task.id')
            ->whereNull('task.deleted_at')->whereNull('task.completed_at')->where('task.status', 1)->whereNotNull('task.due_date')
            ->where('task.due_date', '<=', Carbon::now('UTC')->addDay()->toDateString())
            ->whereNotExists(fn ($query) => $query->selectRaw('1')->from('workspace_task_reminders as sent')->whereColumn('sent.task_id', 'task.id')->whereColumn('sent.due_date', 'task.due_date')->where('sent.kind', 'overdue'))
            ->select(['task.id', 'assignment.workspace_id'])->orderBy('task.id')->chunkById(100, function ($rows) use (&$sent, $limit) {
                foreach ($rows as $row) {
                    $sent += DB::transaction(function () use ($row) {
                        if (!DB::table('workspaces')->where('id', $row->workspace_id)->lockForUpdate()->first()) return 0;
                        $task = DB::table('task')->where('id', $row->id)->whereNull('deleted_at')->whereNull('completed_at')->where('status', 1)->lockForUpdate()->first();
                        $assignment = DB::table('workspace_task_assignments')->where('task_id', $row->id)->where('workspace_id', $row->workspace_id)->first();
                        if (!$task || !$assignment || !$task->due_date || !in_array($assignment->timezone, timezone_identifiers_list(), true)) return 0;
                        $today = Carbon::now($assignment->timezone)->toDateString();
                        $due = substr($task->due_date, 0, 10);
                        if ($due > $today) return 0;
                        if ($due === $today) return 0; // Personal lead-time reminders handle upcoming deadlines.
                        $kind = 'overdue';
                        $key = ['task_id' => $task->id, 'kind' => $kind, 'due_date' => $due];
                        if (!DB::table('workspace_task_reminders')->insertOrIgnore($key + ['created_at' => now()])) return 0;
                        $event = app(WorkspaceNotificationService::class)->event($assignment->workspace_id, null, $task->id, $kind === 'upcoming' ? 'task_due_today' : 'task_overdue', ['system' => true, 'due_date' => $due, 'timezone' => $assignment->timezone], 'deadlines');
                        DB::table('workspace_task_reminders')->where($key)->update(['event_id' => $event]);
                        return 1;
                    });
                    if ($sent >= $limit) return false;
                }
                return true;
            }, 'task.id', 'id');
        return $sent + $this->runPersonal(max(0, $limit - $sent));
    }

    private function runPersonal(int $limit): int
    {
        if (!$limit || !Schema::hasTable('workspace_personal_reminders')) return 0;
        $sent = 0;
        DB::table('task')->join('workspace_task_assignments as assignment', 'assignment.task_id', '=', 'task.id')
            ->whereNull('task.deleted_at')->whereNull('task.completed_at')->where('task.status', 1)
            ->where(function ($query) {
                $from = Carbon::now('UTC')->subDays(2)->toDateString();
                $to = Carbon::now('UTC')->addDays(2)->toDateString();
                $query->whereBetween('task.due_date', [$from, $to])->orWhereExists(fn ($segments) => $segments->selectRaw('1')->from('task_segments')->whereColumn('task_segments.task_id', 'task.id')->whereBetween('task_segments.segment_date', [$from, $to]));
            })
            ->select(['task.id', 'task.task_name', 'task.due_date', 'assignment.workspace_id', 'assignment.assignee_id', 'assignment.timezone'])
            ->orderBy('task.id')->chunkById(100, function ($rows) use (&$sent, $limit) {
                foreach ($rows as $task) {
                    if (!in_array($task->timezone, timezone_identifiers_list(), true)) continue;
                    if (AccountAbsence::paused((int) $task->assignee_id)) continue;
                    $preference = DB::table('workspace_notification_preferences')->where('workspace_id', $task->workspace_id)->where('user_id', $task->assignee_id)->first();
                    $categories = $preference ? json_decode($preference->categories, true) ?: [] : [];
                    if (!($categories['deadlines'] ?? true)) continue;
                    $now = Carbon::now('UTC');
                    $targets = [];
                    if ($task->due_date) {
                        $due = Carbon::parse(substr($task->due_date, 0, 10).' 23:59:59', $task->timezone)->utc();
                        $clock = $categories['reminder_time'] ?? null;
                        $lead = (int) ($categories['reminder_minutes'] ?? 60);
                        $trigger = is_string($clock) && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $clock)
                            ? Carbon::parse(substr($task->due_date, 0, 10).' '.$clock, $task->timezone)->utc()
                            : $due->copy()->subMinutes(in_array($lead, [0, 15, 30, 60, 180, 1440], true) ? $lead : 60);
                        if ($now->betweenIncluded($trigger, $due)) $targets[] = ['due_soon', $due, 'task_due_soon', 'deadline_upcoming_'];
                    }
                    $last = DB::table('task_segments')->where('task_id', $task->id)->orderByDesc('segment_date')->orderByDesc('end_time')->first(['segment_date', 'end_time']);
                    if ($last) {
                        $end = Carbon::parse($last->segment_date.' '.$last->end_time, $task->timezone)->utc();
                        if ($now->betweenIncluded($end->copy()->subMinutes(15), $end)) $targets[] = ['end_soon', $end, 'task_end_soon', 'task_end_'];
                    }
                    foreach ($targets as [$kind, $target, $action, $toggle]) {
                        $channels = [];
                        foreach (['in_app', 'email'] as $channel) {
                            if (($preference && !$preference->{$channel}) || !($categories[$toggle.$channel] ?? true)) continue;
                            $channels[] = $channel;
                        }
                        if (!$channels || !app(WorkspaceNotificationService::class)->visible((int) $task->workspace_id, (int) $task->id, (int) $task->assignee_id)) continue;
                        $sent += DB::transaction(function () use ($task, $kind, $target, $action, $channels) {
                            $key = ['task_id' => $task->id, 'recipient_id' => $task->assignee_id, 'kind' => $kind, 'target_at' => $target->toDateTimeString()];
                            if (!DB::table('workspace_personal_reminders')->insertOrIgnore($key + ['created_at' => now(), 'updated_at' => now()])) return 0;
                            $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $task->workspace_id, 'actor_id' => null, 'action' => $action, 'details' => json_encode(['task_id' => $task->id, 'target_at' => $target->toIso8601String()], JSON_THROW_ON_ERROR), 'created_at' => now()]);
                            DB::table('workspace_personal_reminders')->where($key)->update(['event_id' => $event]);
                            foreach ($channels as $channel) DB::table('workspace_notifications')->insert(['workspace_id' => $task->workspace_id, 'event_id' => $event, 'task_id' => $task->id, 'recipient_id' => $task->assignee_id, 'channel' => $channel, 'category' => 'deadlines', 'title' => ($kind === 'end_soon' ? 'Scheduled work ending: ' : 'Deadline approaching: ').$task->task_name, 'data' => json_encode(['action' => $action, 'link' => '/workspaces?section=tasks&workspace='.$task->workspace_id.'&task='.$task->id, 'target_at' => $target->toIso8601String()], JSON_THROW_ON_ERROR), 'delivery_status' => $channel === 'in_app' ? 'ready' : 'pending', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
                            app(RealtimeUpdates::class)->publish([(int) $task->assignee_id], 'notifications.changed');
                            return 1;
                        });
                        if ($sent >= $limit) return false;
                    }
                }
                return true;
            }, 'task.id', 'id');
        return $sent;
    }
}
