<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class WorkspaceRoles
{
    public const PERMISSIONS = [
        'tasks.configure' => 'Manage task fields, templates and request forms',
        'tasks.view' => 'View all tasks in scope',
        'tasks.edit' => 'Edit tasks in scope',
        'tasks.create' => 'Create tasks for myself',
        'tasks.assign' => 'Assign and reassign tasks',
        'tasks.delete' => 'Delete tasks in scope',
        'tasks.restore' => 'Restore tasks in scope',
        'tasks.complete' => 'Complete and reopen tasks',
        'schedule.manage' => 'Manage availability and scheduling',
        'qa.submit' => 'Submit tasks to QA',
        'qa.assign' => 'Assign QA reviewers',
        'qa.approve' => 'Approve assigned QA reviews',
        'qa.reject' => 'Request changes on assigned QA reviews',
        'reports.view' => 'View workload reports',
        'members.manage' => 'Manage ordinary scoped memberships',
    ];

    public function installed(): bool
    {
        return Schema::hasTable('workspace_custom_roles') && Schema::hasTable('workspace_custom_role_grants');
    }

    public function permissions(int $workspace, int $team, int $actor): array
    {
        if (!$this->installed()) return [];
        $department = DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')
            ->where('teams.id', $team)->where('departments.workspace_id', $workspace)->value('departments.id');
        if (!$department) return [];
        $active = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->exists();
        if (!$active) return [];
        $definitions = DB::table('workspace_custom_role_grants as g')->join('workspace_custom_roles as r', 'r.id', '=', 'g.role_id')
            ->where('g.workspace_id', $workspace)->where('r.workspace_id', $workspace)->where('g.user_id', $actor)->whereNull('r.archived_at')
            ->where(function ($query) use ($workspace, $team, $department) {
                $query->where(fn ($q) => $q->where('r.scope_type', 'workspace')->where('g.scope_id', $workspace))
                    ->orWhere(fn ($q) => $q->where('r.scope_type', 'department')->where('g.scope_id', $department))
                    ->orWhere(fn ($q) => $q->where('r.scope_type', 'team')->where('g.scope_id', $team));
            })->pluck('r.permissions');
        return array_values(array_unique($definitions->flatMap(fn ($permissions) => json_decode($permissions, true, 512, JSON_THROW_ON_ERROR))->all()));
    }

    public function allows(int $workspace, int $team, int $actor, string $permission): bool
    {
        return in_array($permission, $this->permissions($workspace, $team, $actor), true);
    }

    public function allowsScope(int $workspace, string $type, int $id, int $actor, string $permission): bool
    {
        if (!$this->installed()) return false;
        if ($type === 'team') return $this->allows($workspace, $id, $actor, $permission);
        if (!DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->exists()) return false;
        $definitions = DB::table('workspace_custom_role_grants as g')->join('workspace_custom_roles as r', 'r.id', '=', 'g.role_id')
            ->where('g.workspace_id', $workspace)->where('r.workspace_id', $workspace)->where('g.user_id', $actor)->whereNull('r.archived_at')
            ->where(function ($q) use ($workspace, $type, $id) {
                $q->where(fn ($q) => $q->where('r.scope_type', 'workspace')->where('g.scope_id', $workspace));
                if ($type === 'department') $q->orWhere(fn ($q) => $q->where('r.scope_type', 'department')->where('g.scope_id', $id));
            })->pluck('r.permissions');
        return $definitions->contains(fn ($permissions) => in_array($permission, json_decode($permissions, true, 512, JSON_THROW_ON_ERROR), true));
    }

    public function scope(int $workspace, string $type, int $id): void
    {
        $valid = match ($type) {
            'workspace' => $workspace === $id && DB::table('workspaces')->where('id', $id)->exists(),
            'department' => DB::table('departments')->where('workspace_id', $workspace)->where('id', $id)->exists(),
            'team' => DB::table('teams')->join('departments', 'departments.id', '=', 'teams.department_id')->where('departments.workspace_id', $workspace)->where('teams.id', $id)->exists(),
            default => false,
        };
        abort_unless($valid, 404);
    }

    public function audit(int $workspace, int $actor, string $action, array $details): void
    {
        DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode($details, JSON_THROW_ON_ERROR), 'created_at' => now()]);
    }
}
