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
        return Schema::hasTable('workspace_scheduler_heartbeats') && Schema::hasTable('workspace_task_reminders');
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
                        $kind = $due === $today ? 'upcoming' : 'overdue';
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
        return $sent;
    }
}
