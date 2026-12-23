<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceTaskAccess;
use App\Services\WorkspaceWorkflow;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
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
        abort_unless(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->exists(), 404);
        abort_unless($workflow->installed(), 503, 'Apply the Phase 3 migration.');
        $request->validate(['page' => 'sometimes|integer|min:1', 'state' => ['nullable', Rule::in(array_keys(WorkspaceWorkflow::LABELS))], 'search' => 'nullable|string|max:100', 'task_id' => 'sometimes|integer|min:1', 'department_id' => 'sometimes|integer|min:1', 'team_id' => 'sometimes|integer|min:1', 'assignee_id' => 'sometimes|integer|min:1']);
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
        $rows = $query->orderByDesc('task.id')->paginate(25, ['task.id', 'task.task_name', 'task.completed_at', 'assignment.team_id', 'assignment.assignee_id', 'state.state', 'state.version', 'developer.first_name', 'developer.last_name']);
        $rows->getCollection()->transform(function ($row) use ($workspace, $actor, $workflow) { $row->workflow = $workflow->describe($workspace, $row->id, $actor); return $row; });
        return response()->json(['success' => true, 'data' => $rows]);
    }
}
