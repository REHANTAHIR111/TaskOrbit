<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class WorkspaceNotificationService
{
    public const CATEGORIES = ['assignment', 'updates', 'workflow', 'deadlines'];

    public function installed(): bool
    {
        return Schema::hasTable('workspace_notifications') && Schema::hasTable('workspace_notification_preferences');
    }

    public function visible(int $workspace, int $task, int $recipient): bool
    {
        try {
            app(WorkspaceWorkflow::class)->context($workspace, $task, $recipient);
            return true;
        } catch (HttpExceptionInterface|\Illuminate\Database\Eloquent\ModelNotFoundException $exception) {
            return false;
        }
    }

    public function event(int $workspace, ?int $actor, int $task, string $action, array $details, string $category = 'updates'): int
    {
        return DB::transaction(function () use ($workspace, $actor, $task, $action, $details, $category) {
            $details['task_id'] = $task;
            $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode($details, JSON_THROW_ON_ERROR), 'created_at' => now()]);
            $this->notify($event, $workspace, $actor, $task, $action, $details, $category);
            return $event;
        });
    }

    public function notify(int $event, int $workspace, ?int $actor, int $task, string $action, array $details, string $category): void
    {
        if (!$this->installed()) return;
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('task_id', $task)->first();
        $record = DB::table('task')->where('id', $task)->whereNull('deleted_at')->first();
        if (!$assignment || !$record) return;
        $recipients = [(int) $assignment->assignee_id, (int) $assignment->created_by];
        $recipients = array_merge($recipients, DB::table('team_memberships')->where('team_id', $assignment->team_id)->where('role', 'lead')->pluck('user_id')->all(), DB::table('department_memberships')->where('department_id', $assignment->department_id)->where('role', 'manager')->pluck('user_id')->all());
        $review = Schema::hasTable('workspace_task_reviews') ? DB::table('workspace_task_reviews')->where('task_id', $task)->orderByDesc('round')->first() : null;
        if ($review && $category === 'workflow') {
            if ($review->reviewer_id) $recipients[] = (int) $review->reviewer_id;
            $qaDepartment = DB::table('teams')->where('id', $review->qa_team_id)->value('department_id');
            $recipients = array_merge($recipients, DB::table('team_memberships')->where('team_id', $review->qa_team_id)->where('role', 'lead')->pluck('user_id')->all(), DB::table('department_memberships')->where('department_id', $qaDepartment)->where('role', 'manager')->pluck('user_id')->all(), DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('status', 'active')->whereIn('role', ['owner', 'admin'])->pluck('user_id')->all());
        }
        foreach (array_unique(array_map('intval', $recipients)) as $recipient) {
            if ($recipient === $actor || !$this->visible($workspace, $task, $recipient)) continue;
            $preference = DB::table('workspace_notification_preferences')->where('workspace_id', $workspace)->where('user_id', $recipient)->first();
            $categories = $preference ? json_decode($preference->categories, true, 512, JSON_THROW_ON_ERROR) : array_fill_keys(self::CATEGORIES, true);
            if (!($categories[$category] ?? true)) continue;
            $title = mb_substr(ucfirst(str_replace('_', ' ', $action)).': '.$record->task_name, 0, 180);
            $link = '/workspaces?section=qa&workspace='.$workspace.'&task='.$task;
            foreach (['in_app', 'email'] as $channel) {
                if ($preference && !$preference->{$channel}) continue;
                DB::table('workspace_notifications')->insertOrIgnore(['workspace_id' => $workspace, 'event_id' => $event, 'task_id' => $task, 'recipient_id' => $recipient, 'channel' => $channel, 'category' => $category, 'title' => $title, 'data' => json_encode(['task_name' => $record->task_name, 'action' => $action, 'actor_id' => $actor, 'link' => $link, 'changes' => $details], JSON_THROW_ON_ERROR), 'delivery_status' => $channel === 'in_app' ? 'ready' : 'pending', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
            }
        }
    }
}
