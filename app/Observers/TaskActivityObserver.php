<?php

namespace App\Observers;

use App\Models\Task;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;

class TaskActivityObserver
{
    public function forceDeleting(Task $task): void
    {
        if (Schema::hasTable('task_attachments')) $task->setRelation('attachmentFilesToDelete', DB::table('task_attachments')->where('task_id', $task->id)->pluck('path')->all());
    }

    public function forceDeleted(Task $task): void
    {
        $paths = $task->relationLoaded('attachmentFilesToDelete') ? $task->getRelation('attachmentFilesToDelete') : [];
        if ($paths) DB::afterCommit(fn () => Storage::disk('local')->delete($paths));
    }
    private function record(Task $task, string $action, array $changes): void
    {
        $actor = auth()->id();
        if (!$actor) {
            throw new \RuntimeException('An authenticated actor is required to change tasks.');
        }
        DB::table('task_activities')->insert([
            'task_id' => $task->id,
            'owner_id' => $task->user_id,
            'actor_id' => $actor,
            'action' => $action,
            'changes' => json_encode($changes, JSON_THROW_ON_ERROR),
            'created_at' => now(),
        ]);
    }

    public function created(Task $task): void
    {
        $this->record($task, 'created', ['after' => $task->only(['task_name', 'due_date', 'hour', 'start_date', 'end_date', 'start_time', 'end_time', 'priority', 'status'])]);
    }

    public function updated(Task $task): void
    {
        $fields = ['task_name', 'description', 'due_date', 'hour', 'start_date', 'end_date', 'start_time', 'end_time', 'priority', 'status', 'completed_at'];
        $changed = array_intersect_key($task->getChanges(), array_flip($fields));
        if (!$changed) return;
        $before = array_intersect_key($task->getOriginal(), $changed);
        $action = array_key_exists('completed_at', $changed)
            ? ($task->completed_at ? 'completed' : 'reopened')
            : (array_intersect(array_keys($changed), ['hour', 'start_date', 'end_date', 'start_time', 'end_time']) ? 'schedule_updated' : 'updated');
        $this->record($task, $action, ['before' => $before, 'after' => $changed]);
        $notices = app(\App\Services\WorkspaceNotificationService::class);
        if (!array_key_exists('completed_at', $changed) && $notices->installed()) {
            $assignment = DB::table('workspace_task_assignments')->where('task_id', $task->id)->first();
            if ($assignment) {
                DB::table('workspace_task_workflows')->where('task_id', $task->id)->increment('version', 1, ['updated_at' => now()]);
                $notices->event($assignment->workspace_id, (int) auth()->id(), $task->id, $action === 'schedule_updated' ? 'task_schedule_updated' : 'task_updated', ['before' => $before, 'after' => $changed], array_key_exists('due_date', $changed) ? 'deadlines' : 'updates');
            }
        }

    }

    public function deleted(Task $task): void
    {
        $this->record($task, $task->isForceDeleting() ? 'permanently_deleted' : 'deleted', ['task_name' => $task->task_name]);
    }

    public function restored(Task $task): void
    {
        $this->record($task, 'restored', ['task_name' => $task->task_name]);
    }
}
