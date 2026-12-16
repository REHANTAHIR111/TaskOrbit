<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;

class WorkspaceTaskAccess
{
    /** Resolve a team within an active workspace membership and its management scope. */
    public function team(int $workspace, int $team, int $actor): object
    {
        $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)
            ->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($membership, 404);

        $record = DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')
            ->where('teams.id', $team)->where('departments.workspace_id', $workspace)
            ->first(['teams.id', 'teams.department_id']);
        abort_unless($record, 404);

        $admin = in_array($membership->role, ['owner', 'admin'], true);
        $manager = DB::table('department_memberships')->where('department_id', $record->department_id)
            ->where('user_id', $actor)->where('role', 'manager')->exists();
        $teamRole = DB::table('team_memberships')->where('team_id', $team)->where('user_id', $actor)->value('role');
        $record->can_manage = $admin || $manager || $teamRole === 'lead';
        $record->is_member = $teamRole !== null;
        $record->permissions = app(WorkspaceRoles::class)->permissions($workspace, $team, $actor);
        $record->can_view_all = $record->can_manage || in_array('tasks.view', $record->permissions, true);
        $record->can_assign = $record->can_manage || in_array('tasks.assign', $record->permissions, true);

        return $record;
    }

    public function allowed(object $scope, int $actor, int $assignee, string $permission): bool
    {
        return $scope->can_manage || ($scope->is_member && $actor === $assignee)
            || in_array($permission, $scope->permissions ?? [], true);
    }

    /** Eligible assignees must still have both workspace and team membership. */
    public function requireEligibleAssignee(int $workspace, int $team, int $assignee): void
    {
        $eligible = DB::table('team_memberships')->join('workspace_memberships', 'workspace_memberships.user_id', '=', 'team_memberships.user_id')
            ->where('team_memberships.team_id', $team)->where('team_memberships.user_id', $assignee)
            ->where('workspace_memberships.workspace_id', $workspace)->where('workspace_memberships.status', 'active')->exists();
        abort_unless($eligible, 422, 'Choose an active member of this team.');
    }
}
