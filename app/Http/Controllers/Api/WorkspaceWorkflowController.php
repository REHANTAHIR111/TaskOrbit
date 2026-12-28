<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceTaskAccess;
use App\Services\WorkspaceWorkflow;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;

class WorkspaceWorkflowController extends Controller
{
    public function configuration(Request $request, int $workspace, int $team, WorkspaceWorkflow $workflow, WorkspaceTaskAccess $access)
    {
        $scope = $access->team($workspace, $team, (int) $request->user()->id);
        abort_unless($scope->can_view_all || $scope->is_member, 403);
        $definition = $workflow->active($workspace, $team);
        return response()->json(['success' => true, 'data' => ['current' => $definition, 'template' => ['states' => WorkspaceWorkflow::LABELS, 'transitions' => WorkspaceWorkflow::TRANSITIONS], 'can_manage' => $scope->can_manage, 'qa_teams' => $scope->can_manage ? DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('departments.workspace_id', $workspace)->where('teams.is_qa', true)->get(['teams.id', 'teams.name']) : []]]);
    }

    public function configure(Request $request, int $workspace, int $team, WorkspaceWorkflow $workflow)
    {
        $data = $request->validate(['name' => 'required|string|max:100', 'qa_team_id' => 'required|integer|min:1', 'completion_rule' => ['required', Rule::in(['manual', 'on_approval'])], 'expected_version' => 'required|integer|min:0', 'labels' => 'sometimes|array', 'labels.*' => 'required|string|max:60']);
        return response()->json(['success' => true, 'data' => $workflow->configure($workspace, $team, (int) $request->user()->id, $data)], 201);
    }

    public function show(Request $request, int $workspace, int $team, int $taskId, WorkspaceWorkflow $workflow)
    {
        abort_unless(DB::table('workspace_task_assignments')->where('workspace_id', $workspace)->where('team_id', $team)->where('task_id', $taskId)->exists(), 404);
        return response()->json(['success' => true, 'data' => $workflow->describe($workspace, $taskId, (int) $request->user()->id)]);
    }

    public function transition(Request $request, int $workspace, int $team, int $taskId, WorkspaceWorkflow $workflow)
    {
        $data = $request->validate(['state' => ['required', Rule::in(array_keys(WorkspaceWorkflow::LABELS))], 'expected_version' => 'required|integer|min:0', 'feedback' => 'nullable|string|max:10000']);
        return response()->json(['success' => true, 'data' => $workflow->transition($workspace, $team, $taskId, (int) $request->user()->id, $data)]);
    }

    public function assign(Request $request, int $workspace, int $review, WorkspaceWorkflow $workflow)
    {
        $data = $request->validate(['reviewer_id' => 'required|integer|min:1', 'expected_version' => 'required|integer|min:0']);
        return response()->json(['success' => true, 'data' => $workflow->assignReview($workspace, $review, (int) $request->user()->id, $data)]);
    }

    public function queue(Request $request, int $workspace, WorkspaceWorkflow $workflow, WorkspaceTaskAccess $access)
    {
        $actor = (int) $request->user()->id;
        $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($membership, 404);
        abort_unless($workflow->installed(), 503, 'Apply the Phase 3 migration.');
        $request->validate(['page' => 'sometimes|integer|min:1', 'per_page' => 'sometimes|integer|min:10|max:100', 'state' => ['nullable', Rule::in(array_keys(WorkspaceWorkflow::LABELS))], 'search' => 'nullable|string|max:100', 'task_id' => 'sometimes|integer|min:1', 'department_id' => 'sometimes|integer|min:1', 'team_id' => 'sometimes|integer|min:1', 'assignee_id' => 'sometimes|integer|min:1', 'sort' => ['sometimes', Rule::in(['id', 'task_name', 'state', 'assignee'])], 'direction' => ['sometimes', Rule::in(['asc', 'desc'])], 'secondary_sort' => ['nullable', Rule::in(['id', 'task_name', 'state', 'assignee'])], 'secondary_direction' => ['sometimes', Rule::in(['asc', 'desc'])], 'rules' => 'sometimes|json', 'rule_mode' => ['sometimes', Rule::in(['all', 'any'])]]);
        $rules = $request->filled('rules') ? json_decode($request->input('rules'), true) : [];
        Validator::make(['rules' => $rules], ['rules' => 'array|max:8', 'rules.*' => 'array:field,operator,value', 'rules.*.field' => ['required', Rule::in(['name', 'priority', 'assignee', 'due_date', 'progress'])], 'rules.*.operator' => ['required', Rule::in(['contains', 'equals', 'before', 'after'])], 'rules.*.value' => 'required|string|max:120'])->validate();
        $teams = DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('departments.workspace_id', $workspace)->get(['teams.id', 'teams.is_qa']);
        $sourceTeams = []; $qaTeams = []; $privateManagers = [];
        foreach ($teams as $team) {
            $scope = $access->team($workspace, $team->id, $actor);
            if ($scope->can_manage) $privateManagers[] = $team->id;
            if ($scope->can_view_all) $sourceTeams[] = $team->id;
            if ($team->is_qa && ($scope->can_manage || in_array('qa.assign', $scope->permissions, true))) $qaTeams[] = $team->id;
        }
        $query = DB::table('workspace_task_assignments as assignment')->join('task', 'task.id', '=', 'assignment.task_id')->join('workspace_task_workflows as state', 'state.task_id', '=', 'task.id')->join('workspace_workflows as workflow', 'workflow.id', '=', 'state.workflow_id')->join('users as developer', 'developer.id', '=', 'assignment.assignee_id')->where('assignment.workspace_id', $workspace)->whereNull('task.deleted_at');
        $query->where(function ($query) use ($actor, $sourceTeams, $qaTeams) {
            $query->whereIn('assignment.team_id', $sourceTeams)->orWhere(function ($query) use ($actor) { $query->where('assignment.assignee_id', $actor)->whereExists(fn ($member) => $member->selectRaw('1')->from('team_memberships')->whereColumn('team_id', 'assignment.team_id')->where('user_id', $actor)); });
            $query->orWhereExists(function ($review) use ($actor, $qaTeams) {
                $review->selectRaw('1')->from('workspace_task_reviews as review')->whereColumn('review.task_id', 'task.id')->where('review.status', '<>', 'cancelled')->whereRaw('review.round = (select max(latest.round) from workspace_task_reviews as latest where latest.task_id = task.id)')->where(function ($eligible) use ($actor, $qaTeams) {
                    $eligible->whereIn('review.qa_team_id', $qaTeams)->orWhere(function ($assigned) use ($actor) { $assigned->where('review.reviewer_id', $actor)->whereColumn('assignment.assignee_id', '<>', 'review.reviewer_id')->whereColumn('review.submitted_by', '<>', 'review.reviewer_id')->whereExists(fn ($member) => $member->selectRaw('1')->from('team_memberships as member')->whereColumn('member.team_id', 'review.qa_team_id')->where('member.user_id', $actor)); });
                });
            });
        });
        // Additional dashboard filters only narrow the authorized query above.
        if (app(\App\Services\TaskDetails::class)->installed()) $query->where(function ($q) use ($actor, $privateManagers) { $q->whereIn('assignment.team_id', $privateManagers)->orWhere(function ($visible) use ($actor) { app(\App\Services\TaskDetails::class)->filterVisible($visible, $actor); }); });
        if ($request->filled('department_id')) $query->whereIn('assignment.team_id', DB::table('teams')->where('department_id', $request->integer('department_id'))->select('id'));
        if ($request->filled('team_id')) $query->where('assignment.team_id', $request->integer('team_id'));
        if ($request->filled('assignee_id')) $query->where('assignment.assignee_id', $request->integer('assignee_id'));
        if ($request->filled('task_id')) $query->where('task.id', $request->integer('task_id'));
        if ($request->filled('state')) $query->where('state.state', $request->string('state')->toString());
        if ($request->filled('search')) $query->where('task.task_name', 'like', '%'.$request->string('search')->toString().'%');
        $activeRules = array_values(array_filter($rules, fn ($rule) => trim($rule['value']) !== ''));
        if ($activeRules) {
            $applyRule = function ($query, array $rule): void {
                $value = trim($rule['value']);
                $operator = $rule['operator'];
                if ($rule['field'] === 'due_date') {
                    abort_unless(in_array($operator, ['equals', 'before', 'after'], true) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $value), 422, 'Choose a valid date filter.');
                    $query->whereDate('task.due_date', ['equals' => '=', 'before' => '<', 'after' => '>'][$operator], $value);
                } elseif ($rule['field'] === 'progress') {
                    abort_unless($operator === 'equals' && in_array($value, ['pending', 'completed'], true), 422, 'Choose a valid progress filter.');
                    $query->{$value === 'completed' ? 'whereNotNull' : 'whereNull'}('task.completed_at');
                } else {
                    abort_unless(in_array($operator, ['contains', 'equals'], true), 422, 'Choose a valid text filter.');
                    $match = $operator === 'contains' ? '%'.$value.'%' : $value;
                    if ($rule['field'] === 'assignee') $query->where(fn ($name) => $name->where('developer.first_name', 'like', $match)->orWhere('developer.last_name', 'like', $match));
                    else $query->where($rule['field'] === 'name' ? 'task.task_name' : 'task.priority', 'like', $match);
                }
            };
            $query->where(function ($filtered) use ($activeRules, $applyRule, $request) {
                foreach ($activeRules as $index => $rule) {
                    if ($index && $request->input('rule_mode', 'all') === 'any') $filtered->orWhere(fn ($branch) => $applyRule($branch, $rule));
                    else $filtered->where(fn ($branch) => $applyRule($branch, $rule));
                }
            });
        }
        $sortColumn = fn ($value) => match ($value) {
            'task_name' => 'task.task_name',
            'state' => 'state.state',
            'assignee' => 'developer.first_name',
            default => 'task.id',
        };
        $sort = $sortColumn($request->input('sort', 'id'));
        $query->orderBy($sort, $request->input('direction', 'desc'));
        if ($request->filled('secondary_sort') && $sortColumn($request->input('secondary_sort')) !== $sort) {
            $query->orderBy($sortColumn($request->input('secondary_sort')), $request->input('secondary_direction', 'asc'));
        }
        if ($sort !== 'task.id') $query->orderBy('task.id');
        $rows = $query->paginate($request->integer('per_page', 25), ['task.id', 'task.task_name', 'task.completed_at', 'assignment.team_id', 'assignment.assignee_id', 'assignment.estimated_minutes', 'state.state', 'state.version', 'developer.first_name', 'developer.last_name']);
        $rows->getCollection()->transform(function ($row) use ($workspace, $actor, $workflow) { $row->workflow = $workflow->describe($workspace, $row->id, $actor); return $row; });
        return response()->json(['success' => true, 'data' => $rows, 'can_share_views' => in_array($membership->role, ['owner', 'admin'], true)]);
    }
}
