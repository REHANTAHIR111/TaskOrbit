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

    private function notifyMembers(int $workspace, int $actor, string $action, string $title, array $recipients, array $details = []): void
    {
        app(\App\Services\RealtimeUpdates::class)->publish(array_values(array_unique(array_merge([$actor], $recipients, app(\App\Services\RealtimeUpdates::class)->recipients($actor)))), 'data.changed');
        if (!app(\App\Services\WorkspaceNotificationService::class)->installed()) return;
        $person = DB::table('users')->where('id', $actor)->first(\Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url') ? ['first_name', 'last_name', 'avatar_url'] : ['first_name', 'last_name']);
        $name = trim(($person->first_name ?? '').' '.($person->last_name ?? ''));
        $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => $action, 'details' => json_encode($details, JSON_THROW_ON_ERROR), 'created_at' => now()]);
        $sent = [];
        foreach (array_unique(array_map('intval', $recipients)) as $recipient) {
            if ($recipient === $actor) continue;
            DB::table('workspace_notifications')->insert(['workspace_id' => $workspace, 'event_id' => $event, 'task_id' => null, 'recipient_id' => $recipient, 'channel' => 'in_app', 'category' => 'membership', 'title' => $title, 'data' => json_encode(['action' => $action, 'actor_id' => $actor, 'actor_name' => $name, 'actor_avatar' => $person->avatar_url ?? null, 'workspace_id' => $workspace, 'link' => $action === 'membership_revoked' ? '/workspaces?choose=1' : '/workspaces?section=members&workspace='.$workspace] + $details, JSON_THROW_ON_ERROR), 'delivery_status' => 'ready', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
            $sent[] = $recipient;
        }
        if ($sent) app(\App\Services\RealtimeUpdates::class)->publish($sent, 'notifications.changed');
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
        $firstWorkspace = !DB::table('workspace_memberships')->where('user_id', $actor)->where('status', 'active')->exists();
        $response = DB::transaction(function () use ($data, $actor) {
            $id = DB::table('workspaces')->insertGetId(['name' => $data['name'], 'created_at' => now(), 'updated_at' => now()]);
            DB::table('workspace_memberships')->insert(['workspace_id' => $id, 'user_id' => $actor, 'role' => 'owner', 'status' => 'active', 'created_at' => now(), 'updated_at' => now()]);
            $this->audit($id, $actor, 'workspace_created', ['name' => $data['name']]);
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
        if ($firstWorkspace && $request->user()->email) {
            try {
                \Illuminate\Support\Facades\Mail::send('emails.first-workspace', ['workspaceName' => $data['name'], 'userName' => $request->user()->first_name ?? $request->user()->name ?? 'there'], function ($message) use ($request) {
                    $message->to($request->user()->email)->subject('Your first TaskOrbit workspace is ready');
                });
            } catch (\Throwable $exception) {
                \Illuminate\Support\Facades\Log::warning('First workspace email failed.', ['user_id' => $actor, 'exception' => get_class($exception)]);
            }
        }
        return $response;
    }

    public function show(Request $request, int $workspace)
    {
        $actor = (int) $request->user()->id;
        $membership = $this->access($workspace, $actor);
        $admin = in_array($membership->role, ['owner', 'admin'], true);
        $departments = DB::table('departments')->where('workspace_id', $workspace)->get();
        $visible = [];
        $avatar = \Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url') ? ['u.avatar_url'] : [];
        foreach ($departments as $department) {
            $departmentRole = DB::table('department_memberships')->where('department_id', $department->id)->where('user_id', $actor)->value('role');
            $manageDepartment = $admin || $departmentRole === 'manager';
            $teams = DB::table('teams')->where('department_id', $department->id)->get();
            $visibleTeams = [];
            foreach ($teams as $team) {
                $teamRole = DB::table('team_memberships')->where('team_id', $team->id)->where('user_id', $actor)->value('role');
                $customPermissions = app(\App\Services\WorkspaceRoles::class)->permissions($workspace, $team->id, $actor);
                if (!$manageDepartment && !$teamRole && !in_array('tasks.view', $customPermissions, true) && !in_array('reports.view', $customPermissions, true)) continue;
                $team->permissions = $customPermissions;
                $team->can_report = $manageDepartment || $teamRole === 'lead' || in_array('reports.view', $customPermissions, true);
                $team->can_view_all = $manageDepartment || $teamRole === 'lead' || in_array('tasks.view', $customPermissions, true);
                $team->can_assign = $manageDepartment || $teamRole === 'lead' || in_array('tasks.assign', $customPermissions, true);
                $team->can_manage = $manageDepartment || $teamRole === 'lead';
                $team->self_member_id = $teamRole ? $actor : null;
                $team->can_grant_lead = $manageDepartment;
                $team->can_grant_members = $team->can_manage || in_array('members.manage', $customPermissions, true);
                $team->can_schedule = $team->can_manage || in_array('schedule.manage', $customPermissions, true);
                $team->members = DB::table('team_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.team_id', $team->id)
                    ->get(['u.id', 'u.first_name', 'u.last_name', 'u.email', 'm.role', ...$avatar]);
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
        $members = $canManageAny ? DB::table('workspace_memberships as m')->join('users as u', 'u.id', '=', 'm.user_id')->where('m.workspace_id', $workspace)->whereIn('m.status', $admin ? ['active', 'pending'] : ['active'])->get(['u.id', 'u.first_name', 'u.last_name', 'm.role', 'm.status', 'm.invite_team_id', ...$avatar]) : [];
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

    public function inviteEmail(Request $request, int $workspace)
    {
        $data = $request->validate(['email' => ['required', 'email', 'max:254'], 'team_id' => 'nullable|integer|min:1']);
        $actor = (int) $request->user()->id;
        $this->manage($workspace, $actor);
        $team = $data['team_id'] ?? null;
        if ($team) {
            abort_unless(DB::table('teams as t')->join('departments as d', 'd.id', '=', 't.department_id')
                ->where('d.workspace_id', $workspace)->where('t.id', $team)->exists(), 422, 'Choose a team in this workspace.');
        }
        $workspaceName = DB::table('workspaces')->where('id', $workspace)->value('name');
        abort_unless($workspaceName, 404);
        $token = Str::random(48);
        $recipient = $data['email'];
        $existingUser = DB::table('users')->where('email', $recipient)->value('id');
        abort_if($existingUser && DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $existingUser)->where('status', 'active')->exists(), 422, 'This person is already in the workspace.');
        DB::transaction(function () use ($workspace, $team, $recipient, $token) {
            DB::table('workspace_invitations')->insert(['workspace_id' => $workspace, 'invite_team_id' => $team, 'invite_email' => $team ? $recipient : null, 'token_hash' => hash('sha256', $token), 'expires_at' => now()->addDays(7), 'created_at' => now()]);
        });
        try {
            \Illuminate\Support\Facades\Mail::send('emails.workspace-invitation', ['workspaceName' => $workspaceName, 'code' => $token, 'senderName' => trim(($request->user()->first_name ?? '').' '.($request->user()->last_name ?? '')) ?: ($request->user()->name ?? 'A teammate')], function ($message) use ($recipient, $workspaceName) {
                $message->to($recipient)->subject('Invitation to join '.$workspaceName.' on TaskOrbit');
            });
        } catch (\Throwable $exception) {
            DB::table('workspace_invitations')->where('workspace_id', $workspace)->where('token_hash', hash('sha256', $token))->delete();
            \Illuminate\Support\Facades\Log::warning('Workspace invitation email failed.', ['workspace_id' => $workspace, 'exception' => get_class($exception)]);
            return response()->json(['success' => false, 'message' => 'Invitation email could not be sent. Please try again.'], 503);
        }
        $this->audit($workspace, $actor, 'invitation_emailed', []);
        $recipientUser = $existingUser ? (object) ['id' => $existingUser] : null;
        if ($recipientUser && app(\App\Services\WorkspaceNotificationService::class)->installed()) {
            try {
                DB::transaction(function () use ($workspace, $actor, $recipientUser, $workspaceName, $token) {
                $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'workspace_invited', 'details' => json_encode(['recipient_id' => $recipientUser->id], JSON_THROW_ON_ERROR), 'created_at' => now()]);
                $sender = DB::table('users')->where('id', $actor)->first(\Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url') ? ['first_name', 'last_name', 'avatar_url'] : ['first_name', 'last_name']);
                $senderName = trim(($sender->first_name ?? '').' '.($sender->last_name ?? ''));
                DB::table('workspace_notifications')->insert(['workspace_id' => $workspace, 'event_id' => $event, 'task_id' => null, 'recipient_id' => $recipientUser->id, 'channel' => 'in_app', 'category' => 'invitation', 'title' => $senderName.' invited you to '.$workspaceName, 'data' => json_encode(['action' => 'workspace_invited', 'actor_id' => $actor, 'actor_name' => $senderName, 'actor_avatar' => $sender->avatar_url ?? null, 'workspace_name' => $workspaceName, 'code' => $token, 'link' => '/workspaces?section=members&workspace='.$workspace], JSON_THROW_ON_ERROR), 'delivery_status' => 'ready', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
                app(\App\Services\RealtimeUpdates::class)->publish([(int) $recipientUser->id], 'notifications.changed');
                });
            } catch (\Throwable $exception) {
                \Illuminate\Support\Facades\Log::warning('Invitation email sent but in-app alert failed.', ['workspace_id' => $workspace, 'exception' => get_class($exception)]);
            }
        }
        return response()->json(['success' => true, 'message' => 'Invitation email sent.', 'data' => ['code' => $token]], 201);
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
            abort_if($invite->invite_email && strcasecmp($invite->invite_email, $request->user()->email) !== 0, 403);
            $existing = $this->membership($workspace, $actor);
            if ($existing && $existing->status !== 'revoked') return response()->json(['success' => true, 'data' => ['status' => $existing->status]]);
            DB::table('workspace_memberships')->updateOrInsert(['workspace_id' => $workspace, 'user_id' => $actor], ['role' => 'member', 'invite_team_id' => $invite->invite_team_id, 'status' => 'pending', 'created_at' => now(), 'updated_at' => now()]);
            DB::table('workspace_invitations')->where('id', $invite->id)->update(['used_at' => now(), 'used_by' => $actor]);
            $this->audit($workspace, $actor, 'membership_requested', []);
            $name = DB::table('workspaces')->where('id', $workspace)->value('name');
            $admins = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('status', 'active')->whereIn('role', ['owner', 'admin'])->pluck('user_id')->all();
            $this->notifyMembers($workspace, $actor, 'membership_requested', 'New join request for '.$name, $admins, ['member_id' => $actor]);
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
            DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $user)->update(['role' => $role, 'status' => $status, 'invite_team_id' => null, 'updated_at' => now()]);
            if ($data['action'] === 'approve' && $member->status === 'pending' && $member->invite_team_id) {
                $department = DB::table('teams as t')->join('departments as d', 'd.id', '=', 't.department_id')
                    ->where('d.workspace_id', $workspace)->where('t.id', $member->invite_team_id)->value('d.id');
                if ($department) {
                    DB::table('department_memberships')->insertOrIgnore(['department_id' => $department, 'user_id' => $user, 'role' => 'member']);
                    DB::table('team_memberships')->insertOrIgnore(['team_id' => $member->invite_team_id, 'user_id' => $user, 'role' => 'member']);
                    $this->audit($workspace, $actor, 'scope_grant_updated', ['user_id' => $user, 'team_id' => $member->invite_team_id, 'department_id' => $department, 'after' => 'member']);
                }
            }
            if ($status === 'revoked') {
                if (app(\App\Services\WorkspaceRoles::class)->installed()) DB::table('workspace_custom_role_grants')->where('workspace_id', $workspace)->where('user_id', $user)->delete();
                $departments = DB::table('departments')->where('workspace_id', $workspace)->select('id');
                DB::table('department_memberships')->whereIn('department_id', $departments)->where('user_id', $user)->delete();
                DB::table('team_memberships')->whereIn('team_id', DB::table('teams')->whereIn('department_id', $departments)->select('id'))->where('user_id', $user)->delete();
            }
            $this->audit($workspace, $actor, 'membership_updated', ['user_id' => $user, 'before' => ['role' => $member->role, 'status' => $member->status], 'after' => ['role' => $role, 'status' => $status]]);
            $change = $data['action'] === 'approve' ? 'membership_approved' : ($data['action'] === 'revoke' ? 'membership_revoked' : 'member_role_changed');
            $workspaceName = DB::table('workspaces')->where('id', $workspace)->value('name');
            $title = $change === 'membership_approved' ? 'Your request to join '.$workspaceName.' was approved' : ($change === 'membership_revoked' ? 'Your access to '.$workspaceName.' was removed' : 'Your role in '.$workspaceName.' changed');
            $this->notifyMembers($workspace, $actor, $change, $title, [$user]);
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
