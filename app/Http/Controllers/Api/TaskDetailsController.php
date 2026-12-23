<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Task;
use App\Services\TaskDetails;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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
        $comments = DB::table('task_comments as c')->join('users as u', 'u.id', '=', 'c.actor_id')->where('c.task_id', $task)->whereNull('c.deleted_at')->orderByDesc('c.id')->limit(100)->get(['c.id', 'c.actor_id', 'c.body', 'c.created_at', 'u.first_name', 'u.last_name']);
        $comments->each(fn ($comment) => $comment->can_delete = $editable || (int) $comment->actor_id === $actor);
        return response()->json(['success' => true, 'data' => ['attributes' => $saved ? json_decode($saved->attributes, true) : [], 'version' => $saved->version ?? 0, 'can_edit' => $editable, 'fields' => $details->definitions($assignment ? (int) $assignment->workspace_id : null, $assignment ? (int) $assignment->team_id : null, $actor, true), 'archived_fields' => $archived, 'links' => $related, 'comments' => $comments]]);
    }

    public function save(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['expected_version' => 'required|integer|min:0', 'attributes' => 'required|array']);
        return response()->json(['success' => true, 'data' => $details->save($task, (int) $request->user()->id, $data['attributes'], $data['expected_version'])]);
    }

    public function comment(Request $request, int $task, TaskDetails $details)
    {
        $data = $request->validate(['body' => 'required|string|max:5000']);
        return DB::transaction(function () use ($request, $task, $details, $data) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $record = $details->authorize($task, (int) $request->user()->id);
            $id = DB::table('task_comments')->insertGetId(['task_id' => $task, 'actor_id' => $request->user()->id, 'body' => $data['body'], 'created_at' => now(), 'updated_at' => now()]);
            $details->audit($record, (int) $request->user()->id, 'comment_added', ['comment_id' => $id]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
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
