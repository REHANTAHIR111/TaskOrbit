<?php

namespace App\Observers;

use App\Models\Task;
use Illuminate\Support\Facades\DB;

class TaskActivityObserver
{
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
