<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceRoles;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class WorkspaceRoleController extends Controller
{
    private function owner(Request $request, int $workspace, WorkspaceRoles $roles): int
    {
        $actor = (int) $request->user()->id;
        $member = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($member, 404);
        abort_unless($member->role === 'owner', 403, 'Only the workspace Owner can manage custom roles.');
        abort_unless($roles->installed(), 503, 'Apply the custom roles migration before managing roles.');
        return $actor;
    }

    public function mine(Request $request, WorkspaceRoles $roles)
    {
        $actor = (int) $request->user()->id;
        $workspaces = DB::table('workspace_memberships as m')->join('workspaces as w', 'w.id', '=', 'm.workspace_id')
            ->where('m.user_id', $actor)->where('m.status', 'active')->orderBy('w.name')->get(['w.id', 'w.name', 'm.role']);
        foreach ($workspaces as $workspace) {
            $assigned = [];
            $departments = DB::table('department_memberships as m')->join('departments as d', 'd.id', '=', 'm.department_id')->where('d.workspace_id', $workspace->id)->where('m.user_id', $actor)->get(['d.name', 'm.role']);
            foreach ($departments as $department) $assigned[] = ['name' => $department->role === 'manager' ? 'Department Manager' : 'Department Member', 'scope_type' => 'department', 'scope_name' => $department->name, 'custom' => false];
            $teams = DB::table('team_memberships as m')->join('teams as t', 't.id', '=', 'm.team_id')->join('departments as d', 'd.id', '=', 't.department_id')->where('d.workspace_id', $workspace->id)->where('m.user_id', $actor)->get(['t.name', 'm.role']);
            foreach ($teams as $team) $assigned[] = ['name' => $team->role === 'lead' ? 'Team Lead' : 'Team Member', 'scope_type' => 'team', 'scope_name' => $team->name, 'custom' => false];
            if ($roles->installed()) {
                $grants = DB::table('workspace_custom_role_grants as g')->join('workspace_custom_roles as r', 'r.id', '=', 'g.role_id')->where('g.workspace_id', $workspace->id)->where('r.workspace_id', $workspace->id)->where('g.user_id', $actor)->whereNull('r.archived_at')->get(['r.name', 'r.scope_type', 'g.scope_id']);
                foreach ($grants as $grant) {
                    $scopeName = match ($grant->scope_type) {
                        'workspace' => (int) $grant->scope_id === (int) $workspace->id ? $workspace->name : null,
                        'department' => DB::table('departments')->where('workspace_id', $workspace->id)->where('id', $grant->scope_id)->value('name'),
                        'team' => DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('departments.workspace_id', $workspace->id)->where('teams.id', $grant->scope_id)->value('teams.name'),
                        default => null,
                    };
                    if ($scopeName) $assigned[] = ['name' => $grant->name, 'scope_type' => $grant->scope_type, 'scope_name' => $scopeName, 'custom' => true];
                }
            }
            $workspace->assigned_roles = $assigned;
        }
        return response()->json(['success' => true, 'data' => $workspaces]);
    }

    public function index(Request $request, int $workspace, WorkspaceRoles $roles)
    {
        $this->owner($request, $workspace, $roles);
        $definitions = DB::table('workspace_custom_roles')->where('workspace_id', $workspace)->orderBy('name')->get();
        $definitions->each(fn ($role) => $role->permissions = json_decode($role->permissions, true, 512, JSON_THROW_ON_ERROR));
        $grants = DB::table('workspace_custom_role_grants as g')->join('users as u', 'u.id', '=', 'g.user_id')->where('g.workspace_id', $workspace)
            ->get(['g.*', 'u.first_name', 'u.last_name']);
        return response()->json(['success' => true, 'data' => ['roles' => $definitions, 'grants' => $grants, 'permissions' => WorkspaceRoles::PERMISSIONS]]);
    }

    public function save(Request $request, int $workspace, WorkspaceRoles $roles)
    {
        $actor = $this->owner($request, $workspace, $roles);
        $data = $request->validate([
            'id' => 'nullable|integer|min:1', 'expected_version' => 'required|integer|min:0',
            'name' => ['required', 'string', 'max:80', Rule::notIn(['Owner', 'Admin', 'Member', 'owner', 'admin', 'member'])],
            'scope_type' => ['required', Rule::in(['workspace', 'department', 'team'])],
            'permissions' => 'required|array|min:1', 'permissions.*' => ['required', 'string', 'distinct', Rule::in(array_keys(WorkspaceRoles::PERMISSIONS))],
        ]);
        abort_if(in_array(mb_strtolower(trim($data['name'])), ['owner', 'admin', 'member', 'department manager', 'team lead'], true), 422, 'Built-in role names are protected.');
        abort_unless(in_array('tasks.view', $data['permissions'], true) || $data['permissions'] === ['reports.view'], 422, 'Include task visibility for task actions, or choose report access only.');
        return DB::transaction(function () use ($request, $workspace, $actor, $roles, $data) {
            DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $this->owner($request, $workspace, $roles);
            $before = isset($data['id']) ? DB::table('workspace_custom_roles')->where('workspace_id', $workspace)->where('id', $data['id'])->lockForUpdate()->first() : null;
            abort_if(isset($data['id']) && !$before, 404);
            abort_if($before && $before->archived_at, 422, 'Archived roles cannot be edited.');
            abort_unless((int) ($before->version ?? 0) === $data['expected_version'], 409, 'Role changed. Reload its latest permissions.');
            abort_if(DB::table('workspace_custom_roles')->where('workspace_id', $workspace)->whereRaw('LOWER(name) = ?', [mb_strtolower(trim($data['name']))])->when($before, fn ($q) => $q->where('id', '<>', $before->id))->exists(), 422, 'A role with this name already exists.');
            abort_if($before && $before->scope_type !== $data['scope_type'], 422, 'Create a new role to change scope type.');
            $values = ['name' => trim($data['name']), 'scope_type' => $data['scope_type'], 'permissions' => json_encode($data['permissions'], JSON_THROW_ON_ERROR), 'version' => ($before->version ?? 0) + 1, 'updated_at' => now()];
            if ($before) { $id = $before->id; DB::table('workspace_custom_roles')->where('id', $id)->update($values); }
            else $id = DB::table('workspace_custom_roles')->insertGetId($values + ['workspace_id' => $workspace, 'created_by' => $actor, 'created_at' => now()]);
            $roles->audit($workspace, $actor, $before ? 'custom_role_updated' : 'custom_role_created', ['role_id' => $id, 'before' => $before, 'after' => $values]);
            return response()->json(['success' => true, 'data' => ['id' => $id]]);
        });
    }

    public function archive(Request $request, int $workspace, int $role, WorkspaceRoles $roles)
    {
        $actor = $this->owner($request, $workspace, $roles);
        $data = $request->validate(['expected_version' => 'required|integer|min:1']);
        return DB::transaction(function () use ($request, $workspace, $role, $roles, $actor, $data) {
            DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $this->owner($request, $workspace, $roles);
            $definition = DB::table('workspace_custom_roles')->where('workspace_id', $workspace)->where('id', $role)->lockForUpdate()->first();
            abort_unless($definition, 404);
            abort_unless((int) $definition->version === $data['expected_version'], 409, 'Role changed. Reload before archiving.');
            $grants = DB::table('workspace_custom_role_grants')->where('role_id', $role)->get();
            DB::table('workspace_custom_roles')->where('id', $role)->update(['archived_at' => now(), 'version' => $definition->version + 1, 'updated_at' => now()]);
            DB::table('workspace_custom_role_grants')->where('role_id', $role)->delete();
            $roles->audit($workspace, $actor, 'custom_role_archived', ['role' => $definition, 'revoked_grants' => $grants]);
            return response()->json(['success' => true]);
        });
    }

    public function grant(Request $request, int $workspace, int $role, WorkspaceRoles $roles)
    {
        $actor = $this->owner($request, $workspace, $roles);
        $data = $request->validate(['user_id' => 'required|integer|min:1', 'scope_id' => 'required|integer|min:1', 'revoke' => 'sometimes|boolean', 'expected_version' => 'required|integer|min:1']);
        return DB::transaction(function () use ($request, $workspace, $role, $roles, $actor, $data) {
            DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $this->owner($request, $workspace, $roles);
            $definition = DB::table('workspace_custom_roles')->where('workspace_id', $workspace)->where('id', $role)->whereNull('archived_at')->lockForUpdate()->first();
            abort_unless($definition, 404);
            abort_unless((int) $definition->version === $data['expected_version'], 409, 'Role changed. Review its latest permissions before granting access.');
            $roles->scope($workspace, $definition->scope_type, $data['scope_id']);
            abort_unless(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $data['user_id'])->where('status', 'active')->exists(), 422, 'Choose an active workspace member.');
            $key = ['workspace_id' => $workspace, 'role_id' => $role, 'user_id' => $data['user_id'], 'scope_id' => $data['scope_id']];
            if ($data['revoke'] ?? false) DB::table('workspace_custom_role_grants')->where($key)->delete();
            elseif (!DB::table('workspace_custom_role_grants')->where($key)->exists()) DB::table('workspace_custom_role_grants')->insert($key + ['granted_by' => $actor, 'created_at' => now(), 'updated_at' => now()]);
            $roles->audit($workspace, $actor, ($data['revoke'] ?? false) ? 'custom_role_revoked' : 'custom_role_granted', $key);
            return response()->json(['success' => true]);
        });
    }
}
