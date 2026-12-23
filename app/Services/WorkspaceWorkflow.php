<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Validation\ValidationException;

class WorkspaceWorkflow
{
    public const LABELS = ['backlog' => 'Backlog', 'assigned' => 'Assigned', 'in_progress' => 'In progress', 'blocked' => 'Blocked', 'ready' => 'Ready for QA', 'in_review' => 'In review', 'rejected' => 'Changes requested', 'approved' => 'Approved', 'completed' => 'Completed'];
    public const TRANSITIONS = ['backlog' => ['assigned'], 'assigned' => ['backlog', 'in_progress'], 'in_progress' => ['blocked', 'ready'], 'blocked' => ['in_progress'], 'ready' => ['in_progress', 'in_review'], 'in_review' => ['in_progress', 'rejected', 'approved'], 'rejected' => ['in_progress', 'ready'], 'approved' => ['in_progress', 'completed'], 'completed' => ['in_progress']];

    public function installed(): bool
    {
        return Schema::hasTable('workspace_workflows') && Schema::hasTable('workspace_task_reviews') && Schema::hasTable('workspace_task_workflows');
    }

    public function active(int $workspace, int $team): ?object
    {
        return $this->installed() ? DB::table('workspace_workflows')->where('workspace_id', $workspace)->where('team_id', $team)->where('active', true)->orderByDesc('version')->first() : null;
    }

    public function configure(int $workspace, int $team, int $actor, array $data): object
    {
        abort_unless($this->installed(), 503, 'Apply the Phase 3 migration before configuring workflows.');
        return DB::transaction(function () use ($workspace, $team, $actor, $data) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            abort_unless(app(WorkspaceTaskAccess::class)->team($workspace, $team, $actor)->can_manage, 403);
            $current = $this->active($workspace, $team);
            abort_unless((int) ($current->version ?? 0) === (int) $data['expected_version'], 409, 'The workflow configuration changed. Reload before publishing.');
            $qa = DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('teams.id', $data['qa_team_id'])->where('departments.workspace_id', $workspace)->where('teams.is_qa', true)->exists();
            if (!$qa) throw ValidationException::withMessages(['qa_team_id' => 'Choose a designated QA team in this workspace.']);
            $definition = ['states' => self::LABELS, 'transitions' => self::TRANSITIONS];
            // Labels are configurable while stable keys preserve the QA security contract.
            foreach ($data['labels'] ?? [] as $key => $label) {
                if (!array_key_exists($key, self::LABELS)) throw ValidationException::withMessages(['labels' => 'Unknown workflow state.']);
                $definition['states'][$key] = $label;
            }
            DB::table('workspace_workflows')->where('workspace_id', $workspace)->where('team_id', $team)->update(['active' => false]);
            $id = DB::table('workspace_workflows')->insertGetId(['workspace_id' => $workspace, 'team_id' => $team, 'version' => (int) ($current->version ?? 0) + 1, 'name' => $data['name'], 'qa_team_id' => $data['qa_team_id'], 'completion_rule' => $data['completion_rule'], 'definition' => json_encode($definition, JSON_THROW_ON_ERROR), 'active' => true, 'created_by' => $actor, 'created_at' => now(), 'updated_at' => now()]);
            foreach (Task::whereIn('id', DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->select('task_id'))->get() as $task) $this->initialize($workspace, $team, $task);
            DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'workflow_published', 'details' => json_encode(['team_id' => $team, 'workflow_id' => $id, 'version' => (int) ($current->version ?? 0) + 1], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return DB::table('workspace_workflows')->where('id', $id)->first();
        });
    }

    public function assertEditable(int $taskId): void
    {
        if (!$this->installed()) return;
        $state = DB::table('workspace_task_workflows')->where('task_id', $taskId)->value('state');
        abort_if(in_array($state, ['in_review', 'approved', 'completed'], true), 422, 'Return this task to development before changing its details, assignment or schedule.');
    }

    public function initialize(int $workspace, int $team, Task $task): void
    {
        $definition = $this->active($workspace, $team);
        if (!$definition) return;
        DB::table('workspace_task_workflows')->insertOrIgnore(['task_id' => $task->id, 'workflow_id' => $definition->id, 'state' => $task->completed_at ? 'completed' : 'assigned', 'version' => 0, 'created_at' => now(), 'updated_at' => now()]);
    }

    /** QA access is granted by an actual routed review, never a client-supplied QA team. */
    public function context(int $workspace, int $taskId, int $actor): array
    {
        $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('task_id', $taskId)->first();
        abort_unless($assignment, 404);
        $access = app(WorkspaceTaskAccess::class);
        $source = $access->team($workspace, $assignment->team_id, $actor);
        app(TaskDetails::class)->assertVisible($taskId, $actor, $source);
        $task = Task::whereKey($taskId)->firstOrFail();
        $state = $this->installed() ? DB::table('workspace_task_workflows')->where('task_id', $taskId)->first() : null;
        $definition = $state ? DB::table('workspace_workflows')->where('id', $state->workflow_id)->where('workspace_id', $workspace)->where('team_id', $assignment->team_id)->first() : $this->active($workspace, $assignment->team_id);
        $review = $this->installed() ? DB::table('workspace_task_reviews')->where('task_id', $taskId)->orderByDesc('round')->first() : null;
        $qa = $review ? $access->team($workspace, $review->qa_team_id, $actor) : null;
        $developer = $source->can_manage || ($source->is_member && (int) $assignment->assignee_id === $actor) || (bool) array_intersect(['qa.submit', 'tasks.edit', 'tasks.complete'], $source->permissions);
        $reviewer = $review && $review->status !== 'cancelled' && ($qa->is_member || in_array('qa.approve', $qa->permissions, true) || in_array('qa.reject', $qa->permissions, true)) && (int) $review->reviewer_id === $actor && $actor !== (int) $assignment->assignee_id && $actor !== (int) $review->submitted_by;
        abort_unless($developer || $reviewer || $source->can_view_all || ($qa && $review->status !== 'cancelled' && ($qa->can_manage || in_array('qa.assign', $qa->permissions, true))), 404);
        return compact('assignment', 'source', 'task', 'state', 'definition', 'review', 'qa', 'developer', 'reviewer', 'actor');
    }

    public function actions(array $context): array
    {
        ['task' => $task, 'state' => $saved, 'definition' => $definition, 'review' => $review, 'developer' => $developer, 'reviewer' => $reviewer] = $context;
        if (!$definition) return [];
        $state = $saved->state ?? ($task->completed_at ? 'completed' : 'assigned');
        $targets = [];
        $rules = json_decode($definition->definition, true, 512, JSON_THROW_ON_ERROR);
        foreach ($rules['transitions'][$state] ?? [] as $target) {
            if (in_array($target, ['approved', 'rejected'], true) ? $reviewer && in_array($review->status, ['assigned', 'in_progress'], true) : $developer) $targets[] = $target;
        }
        if ($state === 'in_review' && $reviewer && $review->status === 'assigned') $targets[] = 'in_review';
        $source = $context['source'];
        $ownsTask = $source->is_member && (int) $context['assignment']->assignee_id === (int) $context['actor'];
        if (!$source->can_manage && !$ownsTask) {
            $targets = array_values(array_filter($targets, function ($target) use ($source, $state, $context) {
                if (in_array($target, ['approved', 'rejected'], true) || ($target === 'in_review' && $context['reviewer'])) return true;
                $permission = ($target === 'completed' || $state === 'completed') ? 'tasks.complete' : (in_array($target, ['ready', 'in_review'], true) ? 'qa.submit' : 'tasks.edit');
                return in_array($permission, $source->permissions, true);
            }));
        }
        // Custom review grants do not imply the opposite decision permission.
        $qa = $context['qa'];
        if ($qa && !$qa->can_manage && !$qa->is_member) {
            $targets = array_values(array_filter($targets, fn ($target) => $target === 'approved' ? in_array('qa.approve', $qa->permissions, true) : ($target === 'rejected' ? in_array('qa.reject', $qa->permissions, true) : true)));
        }
        return $targets;
    }

    public function describe(int $workspace, int $taskId, int $actor): array
    {
        $context = $this->context($workspace, $taskId, $actor);
        ['task' => $task, 'state' => $state, 'definition' => $definition, 'review' => $review, 'qa' => $qa] = $context;
        $history = DB::table('workspace_events as event')->leftJoin('users as actor', 'actor.id', '=', 'event.actor_id')->where('event.workspace_id', $workspace)->where('event.details->task_id', $taskId)->orderByDesc('event.id')->limit(100)->get(['event.id', 'event.action', 'event.details', 'event.created_at', DB::raw("COALESCE(actor.first_name, 'System') as first_name"), DB::raw("COALESCE(actor.last_name, '') as last_name")])->reverse()->values();
        $history->each(function ($event) { $event->created_at = \Carbon\Carbon::parse($event->created_at, config('app.timezone'))->toIso8601String(); });
        $reviewer = $review?->reviewer_id ? DB::table('users')->where('id', $review->reviewer_id)->first(['id', 'first_name', 'last_name']) : null;
        return ['enabled' => (bool) $definition, 'task_id' => $taskId, 'task_name' => $task->task_name, 'assignee_id' => $context['assignment']->assignee_id, 'assignee' => DB::table('users')->where('id', $context['assignment']->assignee_id)->first(['id', 'first_name', 'last_name']), 'state' => $state->state ?? ($task->completed_at ? 'completed' : 'assigned'), 'version' => (int) ($state->version ?? 0), 'definition' => $definition ? json_decode($definition->definition, true, 512, JSON_THROW_ON_ERROR) : null, 'definition_version' => $definition->version ?? null, 'completion_rule' => $definition->completion_rule ?? null, 'review' => $review, 'reviewer' => $reviewer, 'description' => $task->description, 'can_edit' => (bool) $context['developer'], 'reviewers' => ($qa && ($qa->can_manage || in_array('qa.assign', $qa->permissions, true))) && $review ? DB::table('team_memberships as member')->join('workspace_memberships as active', 'active.user_id', '=', 'member.user_id')->join('users', 'users.id', '=', 'member.user_id')->where('member.team_id', $review->qa_team_id)->where('active.workspace_id', $workspace)->where('active.status', 'active')->where('member.user_id', '<>', $context['assignment']->assignee_id)->where('member.user_id', '<>', $review->submitted_by)->get(['users.id', 'users.first_name', 'users.last_name']) : [], 'can_assign_review' => (bool) (($qa && ($qa->can_manage || in_array('qa.assign', $qa->permissions, true))) && $review && $review->status !== 'approved' && $review->status !== 'rejected' && $review->status !== 'cancelled'), 'allowed_transitions' => $this->actions($context), 'history' => $history];
    }

    public function transition(int $workspace, int $team, int $taskId, int $actor, array $data): array
    {
        abort_unless($this->installed(), 503, 'Apply the Phase 3 migration.');
        return DB::transaction(function () use ($workspace, $team, $taskId, $actor, $data) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $assignment = DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->lockForUpdate()->first();
            abort_unless($assignment, 404);
            abort_unless(DB::table('users')->where('id', $assignment->assignee_id)->lockForUpdate()->first(), 404);
            Task::whereKey($taskId)->lockForUpdate()->firstOrFail();
            $context = $this->context($workspace, $taskId, $actor);
            abort_unless($context['definition'], 422, 'Configure a QA workflow for this team first.');
            $state = $context['state'];
            abort_unless((int) ($state->version ?? 0) === (int) $data['expected_version'], 409, 'This task changed. Reload before changing its workflow.');
            $before = $state->state ?? ($context['task']->completed_at ? 'completed' : 'assigned');
            $target = $data['state'];
            if (in_array($target, ['ready', 'in_review', 'completed'], true)) app(TaskDetails::class)->assertReady($taskId, $target !== 'completed');
            abort_unless(in_array($target, $this->actions($context), true), 403, 'You cannot perform this workflow transition.');
            if ($target === 'rejected' && trim($data['feedback'] ?? '') === '') throw ValidationException::withMessages(['feedback' => 'Explain what needs to change before returning this task.']);
            $review = $context['review'];
            if ($target === 'in_review' && $before !== 'in_review') {
                app(WorkspaceTaskAccess::class)->requireEligibleAssignee($workspace, $team, $assignment->assignee_id);
                $qaTeam = DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('teams.id', $context['definition']->qa_team_id)->where('departments.workspace_id', $workspace)->where('teams.is_qa', true)->exists();
                abort_unless($qaTeam, 422, 'The designated QA route is unavailable. Ask a manager to update the workflow.');
                DB::table('workspace_task_reviews')->insert(['task_id' => $taskId, 'qa_team_id' => $context['definition']->qa_team_id, 'submitted_by' => $actor, 'round' => (int) ($review->round ?? 0) + 1, 'status' => 'pending', 'created_at' => now(), 'updated_at' => now()]);
            } elseif ($before === 'in_review' && $review) {
                $status = $target === 'in_review' ? 'in_progress' : ($target === 'in_progress' ? 'cancelled' : $target);
                DB::table('workspace_task_reviews')->where('id', $review->id)->update(['status' => $status, 'feedback' => $data['feedback'] ?? null, 'updated_at' => now()]);
            }
            if ($target === 'approved' && $context['definition']->completion_rule === 'on_approval') $target = 'completed';
            $task = $context['task'];
            $completed = $target === 'completed';
            if ((bool) $task->completed_at !== $completed) { $task->completed_at = $completed ? now() : null; $task->save(); }
            DB::table('workspace_task_workflows')->updateOrInsert(['task_id' => $taskId], ['workflow_id' => $context['definition']->id, 'state' => $target, 'version' => (int) ($state->version ?? 0) + 1, 'created_at' => $state->created_at ?? now(), 'updated_at' => now()]);
            app(WorkspaceNotificationService::class)->event($workspace, $actor, $taskId, $before === $target ? 'review_started' : 'workflow_transitioned', ['before' => $before, 'after' => $target, 'requested_state' => $data['state'], 'feedback' => $data['feedback'] ?? null, 'version' => (int) ($state->version ?? 0) + 1], 'workflow');
            return $this->describe($workspace, $taskId, $actor);
        });
    }

    public function assignReview(int $workspace, int $reviewId, int $actor, array $data): array
    {
        return DB::transaction(function () use ($workspace, $reviewId, $actor, $data) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $review = DB::table('workspace_task_reviews')->where('id', $reviewId)->lockForUpdate()->first();
            abort_unless($review, 404);
            $context = $this->context($workspace, $review->task_id, $actor);
            abort_unless((int) ($context['review']->id ?? 0) === $reviewId && ($context['qa'] && ($context['qa']->can_manage || in_array('qa.assign', $context['qa']->permissions, true))), 403);
            abort_unless((int) ($context['state']->version ?? 0) === (int) $data['expected_version'], 409, 'This review changed. Reload before assigning.');
            abort_unless($context['state']?->state === 'in_review' && in_array($review->status, ['pending', 'assigned', 'in_progress'], true), 422, 'This review is no longer awaiting QA.');
            app(WorkspaceTaskAccess::class)->requireEligibleAssignee($workspace, $review->qa_team_id, $data['reviewer_id']);
            abort_if((int) $data['reviewer_id'] === (int) $context['assignment']->assignee_id || (int) $data['reviewer_id'] === (int) $review->submitted_by, 422, 'Choose an independent reviewer.');
            if ((int) $review->reviewer_id === (int) $data['reviewer_id'] && in_array($review->status, ['assigned', 'in_progress'], true)) return $this->describe($workspace, $review->task_id, $actor);
            DB::table('workspace_task_reviews')->where('id', $reviewId)->update(['reviewer_id' => $data['reviewer_id'], 'status' => 'assigned', 'updated_at' => now()]);
            DB::table('workspace_task_workflows')->where('task_id', $review->task_id)->increment('version', 1, ['updated_at' => now()]);
            app(WorkspaceNotificationService::class)->event($workspace, $actor, $review->task_id, 'review_assigned', ['review_id' => $reviewId, 'before_reviewer_id' => $review->reviewer_id, 'reviewer_id' => $data['reviewer_id']], 'workflow');
            return $this->describe($workspace, $review->task_id, $actor);
        });
    }
}
