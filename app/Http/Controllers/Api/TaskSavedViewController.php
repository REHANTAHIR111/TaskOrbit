<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TaskSavedViewController extends Controller
{
    private function scope(Request $request, WorkspaceTaskAccess $access): array
    {
        $data = $request->validate(['workspace' => 'nullable|integer|min:1', 'team' => 'nullable|integer|min:1']);
        $workspace = isset($data['workspace']) ? (int) $data['workspace'] : null;
        $team = isset($data['team']) ? (int) $data['team'] : null;
        abort_if($workspace === null && $team !== null, 422, 'Choose a workspace for this team.');
        $teamScope = $workspace && $team ? $access->team($workspace, $team, (int) $request->user()->id) : null;
        if ($workspace && !$team) {
            $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $request->user()->id)->where('status', 'active')->first();
            abort_unless($membership, 404);
            $teamScope = (object) ['can_manage' => in_array($membership->role, ['owner', 'admin'], true), 'is_member' => true, 'can_view_all' => true];
        }
        abort_if($teamScope && !$teamScope->is_member && !$teamScope->can_view_all, 403);
        return [$workspace, $team, $teamScope];
    }

    private function definition(Request $request): array
    {
        $data = $request->validate([
            'definition' => 'required|array:search,filter,stage,per_page,assignee_id,schedule,priority,status,sort,direction,secondary_sort,secondary_direction,group,group_by,rules,rule_mode,layout',
            'definition.search' => 'sometimes|nullable|string|max:120',
            'definition.filter' => ['sometimes', Rule::in(['all', 'pending', 'completed', 'overdue'])],
            'definition.stage' => ['sometimes', 'nullable', Rule::in(array_keys(\App\Services\WorkspaceWorkflow::LABELS))],
            'definition.per_page' => 'sometimes|integer|min:10|max:100',
            'definition.assignee_id' => 'sometimes|nullable|integer|min:1',
            'definition.schedule' => ['sometimes', Rule::in(['all', 'scheduled', 'unscheduled'])],
            'definition.priority' => 'sometimes|nullable|string|max:40',
            'definition.status' => ['sometimes', Rule::in(['all', 'enabled', 'disabled'])],
            'definition.sort' => ['sometimes', Rule::in(['manual', 'id', 'state', 'assignee', 'task_name', 'estimated_minutes', 'due_date', 'priority', 'first_scheduled', 'hour'])],
            'definition.direction' => ['sometimes', Rule::in(['asc', 'desc'])],
            'definition.secondary_sort' => ['sometimes', Rule::in(['id', 'state', 'assignee', 'task_name', 'due_date', 'priority', 'hour', 'estimated_minutes'])],
            'definition.secondary_direction' => ['sometimes', Rule::in(['asc', 'desc'])],
            'definition.group' => 'sometimes|boolean',
            'definition.group_by' => ['sometimes', Rule::in(['none', 'schedule', 'progress', 'priority', 'assignee', 'due_date'])],
            'definition.rule_mode' => ['sometimes', Rule::in(['all', 'any'])],
            'definition.rules' => 'sometimes|array|max:8',
            'definition.rules.*' => 'required|array:field,operator,value',
            'definition.rules.*.field' => ['required', Rule::in(['name', 'priority', 'assignee', 'due_date', 'progress'])],
            'definition.rules.*.operator' => ['required', Rule::in(['contains', 'equals', 'before', 'after'])],
            'definition.rules.*.value' => 'required|string|max:120',
            'definition.layout' => 'sometimes|array:hidden,order,compact,pinned,pinnedAssignee,widths',
            'definition.layout.hidden' => 'sometimes|array|max:20',
            'definition.layout.hidden.*' => 'string|max:60',
            'definition.layout.order' => 'sometimes|array|max:20',
            'definition.layout.order.*' => 'string|max:60',
            'definition.layout.compact' => 'sometimes|boolean',
            'definition.layout.pinned' => 'sometimes|boolean',
            'definition.layout.pinnedAssignee' => 'sometimes|boolean',
            'definition.layout.widths' => 'sometimes|array|max:20',
            'definition.layout.widths.*' => 'integer|min:100|max:520',
        ]);
        return $data['definition'];
    }

    public function index(Request $request, WorkspaceTaskAccess $access)
    {
        [$workspace, $team] = $this->scope($request, $access);
        $actor = (int) $request->user()->id;
        $views = DB::table('task_saved_views')->where('workspace_id', $workspace)->where('team_id', $team)
            ->where(fn ($query) => $query->where('owner_id', $actor)->orWhere('visibility', 'shared'))
            ->orderBy('name')->limit(100)->get(['id', 'owner_id', 'name', 'visibility', 'definition', 'version']);
        $views->each(fn ($view) => $view->definition = json_decode($view->definition, true));
        return response()->json(['success' => true, 'data' => $views]);
    }

    public function store(Request $request, WorkspaceTaskAccess $access)
    {
        [$workspace, $team, $scope] = $this->scope($request, $access);
        $data = $request->validate(['name' => 'required|string|min:2|max:80', 'visibility' => ['required', Rule::in(['personal', 'shared'])]]);
        abort_if($data['visibility'] === 'shared' && (!$scope || !$scope->can_manage), 403);
        $definition = $this->definition($request);
        $actor = (int) $request->user()->id;
        $id = DB::transaction(function () use ($actor, $workspace, $team, $data, $definition) {
            DB::table('users')->where('id', $actor)->lockForUpdate()->firstOrFail();
            abort_if(DB::table('task_saved_views')->where('owner_id', $actor)->where('workspace_id', $workspace)->where('team_id', $team)->where('name', $data['name'])->exists(), 422, 'You already have a view with this name.');
            return DB::table('task_saved_views')->insertGetId(['owner_id' => $actor, 'workspace_id' => $workspace, 'team_id' => $team, 'name' => $data['name'], 'visibility' => $data['visibility'], 'definition' => json_encode($definition, JSON_THROW_ON_ERROR), 'created_at' => now(), 'updated_at' => now()]);
        });
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function destroy(Request $request, int $view, WorkspaceTaskAccess $access)
    {
        [$workspace, $team, $scope] = $this->scope($request, $access);
        $query = DB::table('task_saved_views')->where('id', $view)->where('workspace_id', $workspace)->where('team_id', $team);
        if ($scope?->can_manage) $query->where(fn ($row) => $row->where('owner_id', $request->user()->id)->orWhere('visibility', 'shared'));
        else $query->where('owner_id', $request->user()->id);
        $deleted = $query->delete();
        abort_unless($deleted, 404);
        return response()->json(['success' => true]);
    }
}
