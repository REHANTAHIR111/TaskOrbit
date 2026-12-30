<?php

namespace App\Services;

use App\Models\Task;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class TaskDetails
{
    public function installed(): bool { return Schema::hasTable('task_details'); }

    public function attributes(int $task): array
    {
        if (!$this->installed()) return [];
        $json = DB::table('task_details')->where('task_id', $task)->value('attributes');
        return $json ? json_decode($json, true, 512, JSON_THROW_ON_ERROR) : [];
    }

    public function assertVisible(int $task, int $actor, ?object $scope = null): void
    {
        if (!$this->installed() || ($scope?->can_manage ?? false)) return;
        if (($this->attributes($task)['visibility'] ?? 'scope') === 'assignee') {
            abort_unless((int) DB::table('task')->where('id', $task)->value('user_id') === $actor, 404);
        }
    }

    public function filterVisible($query, int $actor, string $task = 'task.id', string $owner = 'task.user_id'): void
    {
        if (!$this->installed()) return;
        $query->where(fn ($q) => $q->where($owner, $actor)->orWhereNotExists(fn ($private) => $private->selectRaw('1')->from('task_details as privacy')->whereColumn('privacy.task_id', $task)->where('privacy.attributes->visibility', 'assignee')));
    }

    public function authorize(int $task, int $actor, bool $edit = false): Task
    {
        $record = Task::whereKey($task)->firstOrFail();
        $assignment = DB::table('workspace_task_assignments')->where('task_id', $task)->first();
        if (!$assignment) { abort_unless((int) $record->user_id === $actor, 404); return $record; }
        $access = app(WorkspaceTaskAccess::class);
        $scope = $access->team($assignment->workspace_id, $assignment->team_id, $actor);
        $allowed = $access->allowed($scope, $actor, $assignment->assignee_id, $edit ? 'tasks.edit' : 'tasks.view');
        if (!$allowed && !$edit && app(WorkspaceWorkflow::class)->installed()) {
            $context = app(WorkspaceWorkflow::class)->context($assignment->workspace_id, $task, $actor);
            $allowed = $context['reviewer'] || ($context['qa'] && ($context['qa']->can_manage || in_array('qa.assign', $context['qa']->permissions, true)));
        }
        abort_unless($allowed, 404);
        $this->assertVisible($task, $actor, $scope);
        return $record;
    }

    public function scope(?int $workspace, ?int $team, int $actor, bool $manage = false): bool
    {
        if (!$workspace) { abort_if($team, 422); return true; }
        $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($membership, 404);
        $admin = in_array($membership->role, ['owner', 'admin'], true);
        if (!$team) { abort_if($manage && !$admin, 403); return $admin; }
        $access = app(WorkspaceTaskAccess::class)->team($workspace, $team, $actor);
        abort_unless($access->can_view_all || $access->is_member, 403);
        $allowed = $access->can_manage || in_array('tasks.configure', $access->permissions, true);
        abort_if($manage && !$allowed, 403);
        return $allowed;
    }

    public function definitions(?int $workspace, ?int $team, int $actor, bool $taskAuthorized = false)
    {
        if (!$taskAuthorized) $this->scope($workspace, $team, $actor);
        return DB::table('task_field_definitions')->where('workspace_id', $workspace)
            ->when(!$workspace, fn ($q) => $q->where('owner_id', $actor))
            ->where(fn ($q) => $q->whereNull('team_id')->when($team, fn ($q) => $q->orWhere('team_id', $team)))
            ->whereNull('archived_at')->orderBy('id')->get()->map(function ($field) { $field->options = json_decode($field->options ?? '[]', true); return $field; });
    }

    public function validateValues(array $values, $fields): array
    {
        $allowed = $fields->keyBy('id');
        foreach ($values as $id => $value) {
            if (!$allowed->has($id)) throw ValidationException::withMessages(['custom_values' => 'A custom field is unavailable or belongs to another scope.']);
        }
        foreach ($fields as $field) {
            $value = $values[$field->id] ?? null;
            if ($field->type === 'checkbox' && $value === null) { $value = false; $values[$field->id] = false; }
            $empty = $value === null || $value === '';
            if ($field->required && $empty) throw ValidationException::withMessages(['custom_values' => $field->name.' is required.']);
            if ($empty) continue;
            $valid = match ($field->type) {
                'text' => is_string($value) && mb_strlen($value) <= 2000,
                'number' => is_numeric($value) && is_finite((float) $value),
                'date' => is_string($value) && Validator::make(['date' => $value], ['date' => 'date_format:Y-m-d'])->passes(),
                'checkbox' => is_bool($value),
                'select' => in_array($value, is_array($field->options) ? $field->options : json_decode($field->options ?? '[]', true), true),
                default => false,
            };
            if (!$valid) throw ValidationException::withMessages(['custom_values' => 'Enter a valid value for '.$field->name.'.']);
        }
        return $values;
    }

    public function validated(array $input, ?int $workspace, ?int $team, int $actor): array
    {
        $data = Validator::make($input, [
            'instructions' => 'sometimes|nullable|string|max:20000', 'tags' => 'sometimes|array|max:20', 'tags.*' => 'required|string|max:40|distinct',
            'checklist' => 'sometimes|array|max:100', 'checklist.*.id' => 'required|string|max:80|distinct', 'checklist.*.text' => 'required|string|max:500', 'checklist.*.done' => 'required|boolean', 'checklist.*.required' => 'sometimes|boolean',
            'custom_values' => 'sometimes|array|max:100', 'depends_on' => 'sometimes|array|max:50', 'depends_on.*' => 'required|integer|min:1|distinct',
            'subtasks' => 'sometimes|array|max:50', 'subtasks.*' => 'required|integer|min:1|distinct',
            'visibility' => ['sometimes', Rule::in(['scope', 'assignee'])],
            'qa_required_files' => 'sometimes|integer|between:0,20', 'qa_checklist_required' => 'sometimes|boolean',
            'notifications' => 'sometimes|array:assignment,updates,workflow,deadlines', 'notifications.*' => 'boolean',
            'template_id' => 'sometimes|nullable|integer|min:1', 'template_version' => 'required_with:template_id|integer|min:1',
            'recurrence' => 'sometimes|array:enabled,frequency,interval,weekdays,starts_on,ends_on,window_days,max_occurrences',
            'recurrence.enabled' => 'required_with:recurrence|boolean',
            'recurrence.frequency' => ['required_if:recurrence.enabled,true', Rule::in(['daily', 'weekly', 'monthly'])],
            'recurrence.interval' => 'required_if:recurrence.enabled,true|integer|between:1,52',
            'recurrence.weekdays' => 'sometimes|array|max:7',
            'recurrence.weekdays.*' => 'integer|between:1,7|distinct',
            'recurrence.starts_on' => 'required_if:recurrence.enabled,true|date_format:Y-m-d',
            'recurrence.ends_on' => 'nullable|date_format:Y-m-d|after_or_equal:recurrence.starts_on',
            'recurrence.window_days' => 'sometimes|integer|between:1,30',
            'recurrence.max_occurrences' => 'nullable|integer|between:1,10000',
        ])->validate();
        $fields = $this->definitions($workspace, $team, $actor);
        $data['custom_values'] = $this->validateValues($data['custom_values'] ?? [], $fields);
        if (!empty($data['template_id'])) {
            $template = DB::table('task_templates')->where('id', $data['template_id'])->where('workspace_id', $workspace)
                ->when(!$workspace, fn ($q) => $q->where('owner_id', $actor))->whereNull('archived_at')->first();
            abort_unless($template && (!$template->team_id || (int) $template->team_id === $team), 404);
            abort_unless((int) $template->version === (int) $data['template_version'], 409, 'The template changed. Reload it before creating this task.');
        }
        foreach (['depends_on', 'subtasks'] as $key) $data[$key] = array_map('intval', $data[$key] ?? []);
        $data['tags'] = array_values(array_unique(array_map('trim', $data['tags'] ?? [])));
        return $data;
    }

    public function save(int $taskId, int $actor, array $input, int $expectedVersion, bool $creating = false): array
    {
        abort_unless($this->installed(), 503, 'Apply the advanced task migration.');
        return DB::transaction(function () use ($taskId, $actor, $input, $expectedVersion, $creating) {
            $assignment = DB::table('workspace_task_assignments')->where('task_id', $taskId)->first();
            if ($assignment) DB::table('workspaces')->where('id', $assignment->workspace_id)->lockForUpdate()->firstOrFail();
            if (!$assignment) DB::table('users')->where('id', $actor)->lockForUpdate()->firstOrFail();
            $task = Task::whereKey($taskId)->lockForUpdate()->firstOrFail();
            $initialAssignment = $creating && $assignment && (int) $assignment->created_by === $actor && app(WorkspaceTaskAccess::class)->team($assignment->workspace_id, $assignment->team_id, $actor)->can_assign;
            if (!$initialAssignment) $this->authorize($taskId, $actor, true);
            if ($assignment) app(WorkspaceWorkflow::class)->assertEditable($taskId);
            $previous = DB::table('task_details')->where('task_id', $taskId)->first();
            abort_unless((int) ($previous->version ?? 0) === $expectedVersion, 409, 'Task details changed. Reload before saving.');
            $activeFields = $this->definitions($assignment ? (int) $assignment->workspace_id : null, $assignment ? (int) $assignment->team_id : null, $actor)->pluck('id')->all();
            $preserved = [];
            foreach (($previous ? json_decode($previous->attributes, true)['custom_values'] ?? [] : []) as $id => $value) {
                if (in_array((int) $id, array_map('intval', $activeFields), true)) continue;
                if (array_key_exists($id, $input['custom_values'] ?? []) && $input['custom_values'][$id] !== $value) throw ValidationException::withMessages(['custom_values' => 'Archived field values are read-only.']);
                $preserved[$id] = $value;
                unset($input['custom_values'][$id]);
            }
            $data = $this->validated($input, $assignment ? (int) $assignment->workspace_id : null, $assignment ? (int) $assignment->team_id : null, $actor);
            if (!array_key_exists('recurrence', $data) && $previous) {
                $prior = json_decode($previous->attributes, true)['recurrence'] ?? null;
                if ($prior) $data['recurrence'] = $prior;
            }
            if (!empty($data['recurrence']['enabled']) && $data['recurrence']['frequency'] === 'weekly' && empty($data['recurrence']['weekdays'])) throw ValidationException::withMessages(['recurrence.weekdays' => 'Choose at least one weekday for weekly recurrence.']);
            $data['custom_values'] += $preserved;
            $beforeLinks = DB::table('task_links')->where('task_id', $taskId)->get();
            $canResolveUnavailable = !$assignment || app(WorkspaceTaskAccess::class)->team($assignment->workspace_id, $assignment->team_id, $actor)->can_manage;
            foreach ($beforeLinks as $link) {
                if (in_array((int) $link->related_task_id, $data[$link->type] ?? [], true) || $canResolveUnavailable) continue;
                try { $this->authorize($link->related_task_id, $actor); }
                catch (\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $error) { if (!in_array($error->getStatusCode(), [403, 404])) throw $error; throw ValidationException::withMessages(['links' => 'An existing related task is unavailable. Ask a manager to resolve it before replacing these relationships.']); }
            }
            foreach (['depends_on', 'subtasks'] as $type) {
                $ids = $data[$type] ?? [];
                foreach ($ids as $related) {
                    abort_if($related === $taskId, 422, 'A task cannot reference itself.');
                    $this->authorize($related, $actor, $type === 'subtasks');
                    $other = DB::table('workspace_task_assignments')->where('task_id', $related)->first();
                    abort_unless(($assignment?->workspace_id ?? null) === ($other?->workspace_id ?? null), 422, 'Related tasks must belong to the same workspace.');
                    if (!$assignment) abort_unless((int) Task::findOrFail($related)->user_id === $actor, 404);
                    if ($type === 'subtasks') abort_if(DB::table('task_links')->where('type', 'subtasks')->where('related_task_id', $related)->where('task_id', '<>', $taskId)->exists(), 422, 'This subtask already belongs to another parent.');
                    $pending = [$related]; $seen = [];
                    while ($pending) {
                        $id = array_pop($pending);
                        abort_if($id === $taskId, 422, 'This relationship would create a cycle.');
                        if (isset($seen[$id])) continue;
                        $seen[$id] = true;
                        $pending = array_merge($pending, DB::table('task_links')->where('type', $type)->where('task_id', $id)->pluck('related_task_id')->all());
                    }
                }
                DB::table('task_links')->where('task_id', $taskId)->where('type', $type)->delete();
                foreach ($ids as $related) DB::table('task_links')->insert(['task_id' => $taskId, 'related_task_id' => $related, 'type' => $type]);
                unset($data[$type]);
            }
            $version = $expectedVersion + 1;
            DB::table('task_details')->updateOrInsert(['task_id' => $taskId], ['attributes' => json_encode($data, JSON_THROW_ON_ERROR), 'version' => $version, 'created_at' => $previous->created_at ?? now(), 'updated_at' => now()]);
            if (Schema::hasTable('task_recurrence_rules') && isset($data['recurrence'])) app(TaskRecurrence::class)->sync($taskId, $actor, $data['recurrence'], $assignment);
            $this->audit($task, $actor, 'task_details_updated', ['before' => $previous ? json_decode($previous->attributes, true) : [], 'after' => $data, 'links_before' => $beforeLinks, 'links_after' => DB::table('task_links')->where('task_id', $taskId)->get()]);
            return ['version' => $version, 'attributes' => $data];
        });
    }

    public function addListDetails(\Illuminate\Support\Collection $tasks, \Illuminate\Support\Collection $fields): void
    {
        $ids = $tasks->pluck('id');
        $attributes = DB::table('task_details')->whereIn('task_id', $ids)->pluck('attributes', 'task_id');
        $allowedFields = array_fill_keys($fields->pluck('id')->all(), true);
        // Both ends must belong to the same authorized result set, even for cross-team links.
        $links = DB::table('task_links')->where('type', 'subtasks')
            ->whereIn('task_id', $ids)->whereIn('related_task_id', $ids)
            ->get(['task_id', 'related_task_id'])->groupBy('task_id');
        foreach ($tasks as $task) {
            $values = json_decode($attributes->get($task->id) ?: '{}', true)['custom_values'] ?? [];
            $task->custom_values = array_intersect_key($values, $allowedFields);
            $task->subtask_ids = $links->get($task->id)?->pluck('related_task_id')->all() ?? [];
        }
    }

    public function assertReady(int $taskId, bool $qa = false): void
    {
        if (!$this->installed()) return;
        $attributes = $this->attributes($taskId);
        if ($qa && ($attributes['visibility'] ?? 'scope') === 'assignee') throw ValidationException::withMessages(['visibility' => 'Share this private task with its team before QA handover.']);
        $pending = DB::table('task_links as link')->join('task as dependency', 'dependency.id', '=', 'link.related_task_id')->where('link.task_id', $taskId)->where('link.type', 'depends_on')->where(fn ($q) => $q->whereNull('dependency.completed_at')->orWhereNotNull('dependency.deleted_at'))->exists();
        if ($pending) throw ValidationException::withMessages(['depends_on' => 'Complete all prerequisite tasks before completing or handing over this task.']);
        if ($qa && collect($attributes['checklist'] ?? [])->contains(fn ($item) => (($attributes['qa_checklist_required'] ?? false) || ($item['required'] ?? false)) && !($item['done'] ?? false))) throw ValidationException::withMessages(['checklist' => 'Complete the required checklist before QA handover.']);
        if ($qa && DB::table('task_attachments')->where('task_id', $taskId)->where('is_current', true)->count() < ($attributes['qa_required_files'] ?? 0)) throw ValidationException::withMessages(['attachments' => 'Attach the required evidence files before QA handover.']);
    }

    public function audit(Task $task, int $actor, string $action, array $changes): void
    {
        $workspace = DB::table('workspace_task_assignments')->where('task_id', $task->id)->value('workspace_id');
        if ($workspace) DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode(['task_id' => $task->id] + $changes, JSON_THROW_ON_ERROR), 'created_at' => now()]);
        else DB::table('task_activities')->insert(['task_id' => $task->id, 'owner_id' => $task->user_id, 'actor_id' => $actor, 'action' => $action, 'changes' => json_encode($changes, JSON_THROW_ON_ERROR), 'created_at' => now()]);
    }
}
