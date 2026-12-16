<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class WorkspaceController extends Controller
{
    private function membership(int $workspace, int $user): ?object
    {
        return DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $user)->first();
    }

    private function access(int $workspace, int $user): object
    {
        $membership = $this->membership($workspace, $user);
        abort_unless($membership && $membership->status === 'active', 404);
        return $membership;
    }

    private function manage(int $workspace, int $user): object
    {
        $membership = $this->access($workspace, $user);
        abort_unless(in_array($membership->role, ['owner', 'admin'], true), 403);
        return $membership;
    }

    private function audit(int $workspace, int $actor, string $action, array $details): void
    {
        DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode($details, JSON_THROW_ON_ERROR), 'created_at' => now()]);
    }

    private function locked(int $workspace, callable $callback)
    {
        return DB::transaction(function () use ($workspace, $callback) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            return $callback();
        });
    }

    public function index(Request $request)
    {
        $items = DB::table('workspace_memberships as m')->join('workspaces as w', 'w.id', '=', 'm.workspace_id')->where('m.user_id', $request->user()->id)->whereIn('m.status', ['active', 'pending'])->get(['w.id', 'w.name', 'm.role', 'm.status']);
        return response()->json(['success' => true, 'data' => $items]);
    }

    public function store(Request $request)
    {
        $data = $request->validate(['name' => 'required|string|max:100']);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($data, $actor) {
            $id = DB::table('workspaces')->insertGetId(['name' => $data['name'], 'created_at' => now(), 'updated_at' => now()]);
            DB::table('workspace_memberships')->insert(['workspace_id' => $id, 'user_id' => $actor, 'role' => 'owner', 'status' => 'active', 'created_at' => now(), 'updated_at' => now()]);
            $this->audit($id, $actor, 'workspace_created', ['name' => $data['name']]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
    }

    public function show(Request $request, int $workspace)
    {
        $actor = (int) $request->user()->id;
        $membership = $this->access($workspace, $actor);
        $admin = in_array($membership->role, ['owner', 'admin'], true);
        $departments = DB::table('departments')->where('workspace_id', $workspace)->get();
        $visible = [];
        foreach ($departments as $department) {
            $departmentRole = DB::table('department_memberships')->where('department_id', $department->id)->where('user_id', $actor)->value('role');
            $manageDepartment = $admin || $departmentRole === 'manager';
            $teams = DB::table('teams')->where('department_id', $department->id)->get();
            $visibleTeams = [];
            foreach ($teams as $team) {
                $teamRole = DB::table('team_memberships')->where('team_id', $team->id)->where('user_id', $actor)->value('role');
                $customPermissions = app(\App\Services\WorkspaceRoles::class)->permissions($workspace, $team->id, $actor);
                if (!$manageDepartment && !$teamRole && !in_array('tasks.view', $customPermissions, true)) continue;
                $team->permissions = $customPermissions;
                $team->can_report = $manageDepartment || $teamRole === 'lead' || in_array('reports.view', $customPermissions, true);
                $team->can_report = $manageDepartment || $teamRole === 'lead' || in_array('reports.view', $customPermissions, true);
                $team->can_view_all = $manageDepartment || $teamRole === 'lead' || in_array('tasks.view', $customPermissions, true);
                $team->can_assign = $manageDepartment || $teamRole === 'lead' || in_array('tasks.assign', $customPermissions, true);
                $team->can_manage = $manageDepartment || $teamRole === 'lead';
                $team->self_member_id = $teamRole ? $actor : null;
                $team->can_grant_lead = $manageDepartment;
                $team->can_grant_members = $team->can_manage || in_array('members.manage', $customPermissions, true);
                $team->can_schedule = $team->can_manage || in_array('schedule.manage', $customPermissions, true);
                $team->members = DB::table('team_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.team_id', $team->id)->get(['u.id', 'u.first_name', 'u.last_name', 'u.email', 'm.role']);
                $visibleTeams[] = $team;
            }
            if (!$manageDepartment && !$departmentRole && !$visibleTeams && !app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, 'department', $department->id, $actor, 'tasks.view')) continue;
            $department->can_manage = $manageDepartment;
            $department->can_grant_members = $manageDepartment || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, 'department', $department->id, $actor, 'members.manage');
            $department->can_schedule = $manageDepartment || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, 'department', $department->id, $actor, 'schedule.manage');
            $department->teams = $visibleTeams;
            $department->members = $department->can_grant_members ? DB::table('department_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.department_id', $department->id)->get(['u.id', 'u.first_name', 'u.last_name', 'm.role']) : [];
            $visible[] = $department;
        }
        $canManageAny = $admin || collect($visible)->contains(fn ($d) => $d->can_grant_members || collect($d->teams)->contains(fn ($t) => $t->can_grant_members));
        $members = $canManageAny ? DB::table('workspace_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.workspace_id', $workspace)->whereIn('m.status', $admin ? ['active', 'pending'] : ['active'])->get(['u.id', 'u.first_name', 'u.last_name', 'm.role', 'm.status']) : [];
        $activity = $admin ? DB::table('workspace_events as e')->leftJoin('users as u', 'u.id', '=', 'e.actor_id')->where('e.workspace_id', $workspace)->orderByDesc('e.id')->limit(20)->get(['e.id', 'e.action', 'e.created_at', DB::raw("COALESCE(u.first_name, 'System') as first_name"), DB::raw("COALESCE(u.last_name, '') as last_name")]) : [];
        return response()->json(['success' => true, 'data' => ['workspace' => DB::table('workspaces')->where('id', $workspace)->first(), 'role' => $membership->role, 'can_schedule' => $admin || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, 'workspace', $workspace, $actor, 'schedule.manage'), 'departments' => $visible, 'members' => $members, 'activity' => $activity]]);
    }

    public function department(Request $request, int $workspace)
    {
        return $this->locked($workspace, function () use ($request, $workspace) {
            $actor = (int) $request->user()->id;
            $this->manage($workspace, $actor);
            $data = $request->validate(['name' => ['required', 'string', 'max:100', Rule::unique('departments')->where('workspace_id', $workspace)]]);
            $id = DB::table('departments')->insertGetId(['workspace_id' => $workspace, 'name' => $data['name']]);
            $this->audit($workspace, $actor, 'department_created', ['id' => $id]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
    }

    public function team(Request $request, int $workspace, int $department)
    {
        return $this->locked($workspace, function () use ($request, $workspace, $department) {
            $actor = (int) $request->user()->id;
            $membership = $this->access($workspace, $actor);
            abort_unless(DB::table('departments')->where('workspace_id', $workspace)->where('id', $department)->exists(), 404);
            $manager = DB::table('department_memberships')->where('department_id', $department)->where('user_id', $actor)->where('role', 'manager')->exists();
            abort_unless(in_array($membership->role, ['owner', 'admin'], true) || $manager, 403);
            $data = $request->validate(['name' => ['required', 'string', 'max:100', Rule::unique('teams')->where('department_id', $department)], 'is_qa' => 'sometimes|boolean']);
            $id = DB::table('teams')->insertGetId(['department_id' => $department, 'name' => $data['name'], 'is_qa' => $data['is_qa'] ?? false]);
            $this->audit($workspace, $actor, 'team_created', ['id' => $id, 'department_id' => $department]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
    }

    public function invite(Request $request, int $workspace)
    {
        return $this->locked($workspace, function () use ($request, $workspace) {
            $actor = (int) $request->user()->id;
            $this->manage($workspace, $actor);
            $token = Str::random(48);
            DB::table('workspace_invitations')->insert(['workspace_id' => $workspace, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addDays(7), 'created_at' => now()]);
            $this->audit($workspace, $actor, 'invitation_created', []);
            return response()->json(['success' => true, 'data' => ['code' => $token]], 201);
        });
    }

    public function join(Request $request)
    {
        $data = $request->validate(['code' => 'required|string|size:48|alpha_num:ascii']);
        $hash = hash('sha256', $data['code']);
        $workspace = DB::table('workspace_invitations')->where('token_hash', $hash)->value('workspace_id');
        abort_unless($workspace, 404);
        return $this->locked($workspace, function () use ($request, $workspace, $hash) {
            $invite = DB::table('workspace_invitations')->where('token_hash', $hash)->whereNull('used_at')->where('expires_at', '>', now())->first();
            abort_unless($invite, 404, 'Invitation expired or already used.');
            $actor = (int) $request->user()->id;
            $existing = $this->membership($workspace, $actor);
            if ($existing && $existing->status !== 'revoked') return response()->json(['success' => true, 'data' => ['status' => $existing->status]]);
            DB::table('workspace_memberships')->updateOrInsert(['workspace_id' => $workspace, 'user_id' => $actor], ['role' => 'member', 'status' => 'pending', 'created_at' => now(), 'updated_at' => now()]);
            DB::table('workspace_invitations')->where('id', $invite->id)->update(['used_at' => now(), 'used_by' => $actor]);
            $this->audit($workspace, $actor, 'membership_requested', []);
            return response()->json(['success' => true, 'data' => ['status' => 'pending']], 201);
        });
    }

    public function member(Request $request, int $workspace, int $user)
    {
        return $this->locked($workspace, function () use ($request, $workspace, $user) {
            $actor = (int) $request->user()->id;
            $admin = $this->manage($workspace, $actor);
            $data = $request->validate(['action' => ['required', Rule::in(['approve', 'role', 'revoke'])], 'role' => ['required_if:action,role', Rule::in(['owner', 'admin', 'member'])]]);
            $member = $this->membership($workspace, $user);
            abort_unless($member && $member->status !== 'revoked', 404);
            $role = $data['action'] === 'role' ? $data['role'] : $member->role;
            $status = $data['action'] === 'revoke' ? 'revoked' : 'active';
            abort_if(($member->role === 'owner' || $role === 'owner') && $admin->role !== 'owner', 403);
            abort_if($data['action'] === 'role' && $member->status !== 'active', 422);
            if ($member->role === 'owner' && ($role !== 'owner' || $status === 'revoked')) {
                abort_if(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('status', 'active')->where('role', 'owner')->count() <= 1, 422, 'A workspace needs an active Owner.');
            }
            DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $user)->update(['role' => $role, 'status' => $status, 'updated_at' => now()]);
            if ($status === 'revoked') {
                if (app(\App\Services\WorkspaceRoles::class)->installed()) DB::table('workspace_custom_role_grants')->where('workspace_id', $workspace)->where('user_id', $user)->delete();
                $departments = DB::table('departments')->where('workspace_id', $workspace)->select('id');
                DB::table('department_memberships')->whereIn('department_id', $departments)->where('user_id', $user)->delete();
                DB::table('team_memberships')->whereIn('team_id', DB::table('teams')->whereIn('department_id', $departments)->select('id'))->where('user_id', $user)->delete();
            }
            $this->audit($workspace, $actor, 'membership_updated', ['user_id' => $user, 'before' => ['role' => $member->role, 'status' => $member->status], 'after' => ['role' => $role, 'status' => $status]]);
            return response()->json(['success' => true]);
        });
    }

    public function grant(Request $request, int $workspace, string $scope, int $id, int $user)
    {
        return $this->locked($workspace, function () use ($request, $workspace, $scope, $id, $user) {
            abort_unless(in_array($scope, ['department', 'team'], true), 404);
            $actor = (int) $request->user()->id;
            $membership = $this->access($workspace, $actor);
            abort_unless($this->membership($workspace, $user)?->status === 'active', 404);
            $admin = in_array($membership->role, ['owner', 'admin'], true);
            $department = $scope === 'department' ? DB::table('departments')->where('workspace_id', $workspace)->where('id', $id)->first() : DB::table('departments')->join('teams', 'teams.department_id', '=', 'departments.id')->where('departments.workspace_id', $workspace)->where('teams.id', $id)->first(['departments.*']);
            abort_unless($department, 404);
            $manager = DB::table('department_memberships')->where('department_id', $department->id)->where('user_id', $actor)->where('role', 'manager')->exists();
            $lead = $scope === 'team' && DB::table('team_memberships')->where('team_id', $id)->where('user_id', $actor)->where('role', 'lead')->exists();
            abort_unless($admin || $manager || $lead || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, $scope, $id, $actor, 'members.manage'), 403);
            $elevated = $scope === 'team' ? 'lead' : 'manager';
            $role = $request->validate(['role' => ['required', Rule::in(['member', $elevated, 'remove'])]])['role'];
            $keys = ["{$scope}_id" => $id, 'user_id' => $user];
            $table = "{$scope}_memberships";
            $old = DB::table($table)->where($keys)->value('role');
            $canElevate = $scope === 'department' ? $admin : ($admin || $manager);
            abort_if(!$canElevate && ($role === $elevated || $old === $elevated), 403);
            if ($role === 'remove') DB::table($table)->where($keys)->delete();
            else DB::table($table)->updateOrInsert($keys, ['role' => $role]);
            $this->audit($workspace, $actor, 'scope_grant_updated', $keys + ['before' => $old, 'after' => $role === 'remove' ? null : $role]);
            return response()->json(['success' => true]);
        });
    }
}
