<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Task;
use App\Services\TaskDetails;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

class TaskDetailsController extends Controller
{
    public function show(Request $request, int $task, TaskDetails $details)
    {
        $actor = (int) $request->user()->id;
        $record = $details->authorize($task, $actor);
        abort_unless($details->installed(), 503, 'Apply the advanced task migration.');
        $assignment = DB::table('workspace_task_assignments')->where('task_id', $task)->first();
        $saved = DB::table('task_details')->where('task_id', $task)->first();
        $editable = true;
        try { $details->authorize($task, $actor, true); if ($assignment) app(\App\Services\WorkspaceWorkflow::class)->assertEditable($task); } catch (HttpExceptionInterface $error) { if (!in_array($error->getStatusCode(), [403, 404, 422])) throw $error; $editable = false; }
        $links = DB::table('task_links')->where('task_id', $task)->get();
        $related = [];
        foreach ($links as $link) {
            try {
                $linked = $details->authorize($link->related_task_id, $actor);
                $linkedAssignment = DB::table('workspace_task_assignments')->where('task_id', $linked->id)->first();
                $related[] = ['workspace_id' => $linkedAssignment?->workspace_id, 'team_id' => $linkedAssignment?->team_id, 'id' => $linked->id, 'task_name' => $linked->task_name, 'completed' => (bool) $linked->completed_at, 'type' => $link->type];
            } catch (HttpExceptionInterface $error) {
                if (!in_array($error->getStatusCode(), [403, 404])) throw $error;
                $related[] = ['id' => null, 'task_name' => 'Unavailable task', 'type' => $link->type, 'completed' => false];
            }
        }
        $storedValues = $saved ? json_decode($saved->attributes, true)['custom_values'] ?? [] : [];
        $archived = DB::table('task_field_definitions')->whereIn('id', array_keys($storedValues))->whereNotNull('archived_at')->where('workspace_id', $assignment?->workspace_id)->when(!$assignment, fn ($q) => $q->where('owner_id', $actor))->get(['id', 'name']);
        $comments = DB::table('task_comments as c')->join('users as u', 'u.id', '=', 'c.actor_id')->where('c.task_id', $task)->whereNull('c.deleted_at')->orderBy('c.id')->limit(200)->get(['c.id', 'c.parent_id', 'c.actor_id', 'c.body', 'c.created_at', 'u.first_name', 'u.last_name']);
        $comments->each(fn ($comment) => $comment->can_delete = $editable || (int) $comment->actor_id === $actor);
        $follow = $assignment ? DB::table('task_followers')->where('task_id', $task)->where('user_id', $actor)->first() : null;
        $following = (bool) $follow;
        $followers = $assignment ? DB::table('task_followers')->where('task_id', $task)->count() : 0;
        $recurrence = Schema::hasTable('task_recurrence_rules') ? DB::table('task_recurrence_rules')->where('task_id', $task)->first(['next_on', 'status', 'generated_count', 'last_error', 'timezone']) : null;
        $mentionable = $assignment ? DB::table('workspace_memberships as wm')->join('users as u', 'u.id', '=', 'wm.user_id')
            ->where('wm.workspace_id', $assignment->workspace_id)->where('wm.status', 'active')->where('u.id', '<>', $actor)
            ->orderBy('u.first_name')->limit(200)->get(['u.id', 'u.first_name', 'u.last_name'])
            ->filter(fn ($user) => app(\App\Services\WorkspaceNotificationService::class)->visible((int) $assignment->workspace_id, $task, (int) $user->id))->values() : [];
        return response()->json(['success' => true, 'data' => ['attributes' => $saved ? json_decode($saved->attributes, true) : [], 'version' => $saved->version ?? 0, 'can_edit' => $editable, 'fields' => $details->definitions($assignment ? (int) $assignment->workspace_id : null, $assignment ? (int) $assignment->team_id : null, $actor, true), 'archived_fields' => $archived, 'links' => $related, 'comments' => $comments, 'can_follow' => (bool) $assignment, 'following' => $following, 'digest_mode' => $follow->digest_mode ?? 'instant', 'follower_count' => $followers, 'recurrence' => $recurrence, 'mentionable' => $mentionable]]);
    }

    public function save(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['expected_version' => 'required|integer|min:0', 'attributes' => 'required|array']);
        return response()->json(['success' => true, 'data' => $details->save($task, (int) $request->user()->id, $data['attributes'], $data['expected_version'])]);
    }

    public function rename(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['task_name' => 'required|string|max:255', 'expected_name' => 'present|nullable|string|max:255']);
        abort_if(trim($data['task_name']) === '', 422, 'Enter a task name.');
        return DB::transaction(function () use ($request, $task, $details, $data) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $record = Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $details->authorize($task, (int) $request->user()->id, true);
            if ($workspace) app(\App\Services\WorkspaceWorkflow::class)->assertEditable($task);
            abort_unless((string) $record->task_name === (string) ($data['expected_name'] ?? ''), 409, 'This task was renamed elsewhere. Reload its current name before saving.');
            $record->task_name = trim($data['task_name']);
            $record->save();
            return response()->json(['success' => true, 'data' => ['task_name' => $record->task_name]]);
        });
    }

    public function comment(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['body' => 'required|string|max:5000', 'parent_id' => 'nullable|integer|min:1', 'mentions' => 'sometimes|array|max:20', 'mentions.*' => 'integer|min:1|distinct']);
        return DB::transaction(function () use ($request, $task, $details, $data) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $record = $details->authorize($task, (int) $request->user()->id);
            $parent = isset($data['parent_id']) ? DB::table('task_comments')->where('id', $data['parent_id'])->where('task_id', $task)->whereNull('deleted_at')->first() : null;
            abort_if(isset($data['parent_id']) && !$parent, 422, 'Reply to a comment on this task.');
            $mentions = array_map('intval', $data['mentions'] ?? []);
            abort_if($mentions && !$workspace, 422, 'Mentions are available in team tasks.');
            foreach ($mentions as $mentioned) abort_unless(app(\App\Services\WorkspaceNotificationService::class)->visible((int) $workspace, $task, $mentioned), 422, 'A mentioned teammate no longer has task access.');
            $id = DB::table('task_comments')->insertGetId(['task_id' => $task, 'parent_id' => $parent?->id, 'actor_id' => $request->user()->id, 'body' => $data['body'], 'created_at' => now(), 'updated_at' => now()]);
            foreach ($mentions as $mentioned) DB::table('task_comment_mentions')->insert(['comment_id' => $id, 'user_id' => $mentioned]);
            if ($workspace) app(\App\Services\WorkspaceNotificationService::class)->event((int) $workspace, (int) $request->user()->id, $task, $parent ? 'comment_replied' : 'comment_added', ['comment_id' => $id, 'parent_id' => $parent?->id, 'mentions' => $mentions], 'updates');
            else $details->audit($record, (int) $request->user()->id, 'comment_added', ['comment_id' => $id, 'parent_id' => $parent?->id]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
    }

    public function follow(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['following' => 'required|boolean', 'digest_mode' => 'sometimes|in:instant,daily']);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($task, $actor, $data, $details) {
            $assignment = DB::table('workspace_task_assignments')->where('task_id', $task)->first();
            abort_unless($assignment, 422, 'Following is available for team tasks.');
            DB::table('workspaces')->where('id', $assignment->workspace_id)->lockForUpdate()->firstOrFail();
            Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $details->authorize($task, $actor);
            if ($data['following']) {
                DB::table('task_followers')->insertOrIgnore(['task_id' => $task, 'user_id' => $actor, 'digest_mode' => $data['digest_mode'] ?? 'instant', 'created_at' => now()]);
                if (isset($data['digest_mode'])) DB::table('task_followers')->where('task_id', $task)->where('user_id', $actor)->update(['digest_mode' => $data['digest_mode']]);
            } else DB::table('task_followers')->where('task_id', $task)->where('user_id', $actor)->delete();
            app(\App\Services\RealtimeUpdates::class)->publish(DB::table('workspace_memberships')->where('workspace_id', $assignment->workspace_id)->where('status', 'active')->pluck('user_id')->all());
            return response()->json(['success' => true, 'data' => ['following' => (bool) $data['following'], 'digest_mode' => $data['following'] ? DB::table('task_followers')->where('task_id', $task)->where('user_id', $actor)->value('digest_mode') : 'instant', 'follower_count' => DB::table('task_followers')->where('task_id', $task)->count()]]);
        });
    }

    public function skipRecurrence(Request $request, int $task, TaskDetails $details)
    {
        abort_unless(Schema::hasTable('task_recurrence_rules'), 503, 'Apply the task recurrence migration.');
        $data = $request->validate(['on' => 'sometimes|required|date_format:Y-m-d']);
        return DB::transaction(function () use ($request, $task, $details, $data) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $details->authorize($task, (int) $request->user()->id, true);
            $next = app(\App\Services\TaskRecurrence::class)->skip($task, $data['on'] ?? null);
            return response()->json(['success' => true, 'data' => ['next_on' => $next]]);
        });
    }

    public function removeComment(Request $request, int $task, int $comment, TaskDetails $details)
    {
        return DB::transaction(function () use ($request, $task, $comment, $details) {
            $actor = (int) $request->user()->id;
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $record = $details->authorize($task, $actor);
            $row = DB::table('task_comments')->where('id', $comment)->where('task_id', $task)->whereNull('deleted_at')->lockForUpdate()->first();
            abort_unless($row, 404);
            if ((int) $row->actor_id !== $actor) $details->authorize($task, $actor, true);
            DB::table('task_comments')->where('id', $comment)->update(['deleted_at' => now(), 'updated_at' => now()]);
            $details->audit($record, $actor, 'comment_removed', ['comment_id' => $comment, 'before' => $row->body]);
            return response()->json(['success' => true]);
        });
    }

    public function resources(Request $request, TaskDetails $details)
    {
        $input = $request->validate(['workspace' => 'nullable|integer|min:1', 'team' => 'nullable|integer|min:1']);
        $workspace = isset($input['workspace']) ? (int) $input['workspace'] : null;
        $team = isset($input['team']) ? (int) $input['team'] : null;
        $actor = (int) $request->user()->id;
        $canManage = $details->scope($workspace, $team, $actor);
        abort_unless($details->installed(), 503, 'Apply the advanced task migration.');
        $templates = DB::table('task_templates')->where('workspace_id', $workspace)->when(!$workspace, fn ($q) => $q->where('owner_id', $actor))->where(fn ($q) => $q->whereNull('team_id')->when($team, fn ($q) => $q->orWhere('team_id', $team)))->whereNull('archived_at')->orderBy('name')->get();
        $templates->each(fn ($template) => $template->definition = json_decode($template->definition, true));
        $query = Task::query()->whereNull('deleted_at')->orderByDesc('id');
        if ($workspace) $query->whereIn('id', DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->select('task_id'));
        else $query->personal()->where('user_id', $actor);
        $choices = [];
        foreach ($query->limit(200)->get(['id', 'task_name']) as $record) {
            try { $details->authorize($record->id, $actor); $linkedAssignment = DB::table('workspace_task_assignments')->where('task_id', $record->id)->first(); $record->workspace_id = $linkedAssignment?->workspace_id; $record->team_id = $linkedAssignment?->team_id; $choices[] = $record; }
            catch (HttpExceptionInterface $error) { if (!in_array($error->getStatusCode(), [403, 404])) throw $error; }
        }
        return response()->json(['success' => true, 'data' => ['fields' => $details->definitions($workspace, $team, $actor), 'templates' => $templates, 'tasks' => $choices, 'can_manage' => $canManage]]);
    }
}
