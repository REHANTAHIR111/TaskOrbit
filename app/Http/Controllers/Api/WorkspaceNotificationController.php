<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceNotificationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class WorkspaceNotificationController extends Controller
{
    private function visibleNotice(object $row, int $actor, WorkspaceNotificationService $service): bool
    {
        if ($row->task_id) return $service->visible((int) $row->workspace_id, (int) $row->task_id, $actor);
        $payload = json_decode($row->data, true) ?: [];
        if (($payload['action'] ?? '') === 'workspace_invited') {
            $code = $payload['code'] ?? '';
            $email = DB::table('users')->where('id', $actor)->value('email');
            return is_string($code) && strlen($code) === 48 && $email && DB::table('workspace_invitations')->where('workspace_id', $row->workspace_id)->where('token_hash', hash('sha256', $code))->whereNull('used_at')->where('expires_at', '>', now())->exists();
        }
        if (($payload['action'] ?? '') === 'membership_requested') {
            return DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('user_id', $actor)->where('status', 'active')->whereIn('role', ['owner', 'admin'])->exists()
                && DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('user_id', (int) ($payload['member_id'] ?? 0))->where('status', 'pending')->exists();
        }
        if (in_array($payload['action'] ?? '', ['membership_approved', 'member_role_changed'], true)) {
            return DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('user_id', $actor)->where('status', 'active')->exists();
        }
        if (($payload['action'] ?? '') === 'membership_revoked') return true;
        if (in_array($payload['action'] ?? '', ['invitation_accepted', 'invitation_declined'], true)) {
            return DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('user_id', $actor)->where('status', 'active')->exists();
        }
        return false;
    }

    public function index(Request $request, WorkspaceNotificationService $service)
    {
        abort_unless($service->installed(), 503, 'Apply the Phase 3 migration.');
        $data = $request->validate(['page' => 'sometimes|integer|min:1', 'unread' => 'sometimes|boolean']);
        $actor = (int) $request->user()->id;
        $visible = DB::table('workspace_notifications')->where('recipient_id', $actor)->where('channel', 'in_app')->orderByDesc('id')->get(['id', 'workspace_id', 'task_id', 'read_at', 'data'])->filter(fn ($row) => $this->visibleNotice($row, $actor, $service));
        $unread = $visible->whereNull('read_at')->count();
        if (!empty($data['unread'])) $visible = $visible->whereNull('read_at');
        $page = (int) ($data['page'] ?? 1);
        $ids = $visible->slice(($page - 1) * 25, 25)->pluck('id');
        $rows = DB::table('workspace_notifications')->where('recipient_id', $actor)->whereIn('id', $ids)->orderByDesc('id')->get(['id', 'title', 'data', 'created_at', 'read_at']);
        $rows->each(function ($row) { $row->data = json_decode($row->data, true, 512, JSON_THROW_ON_ERROR); $row->created_at = \Carbon\Carbon::parse($row->created_at, config('app.timezone'))->toIso8601String(); if ($row->read_at) $row->read_at = \Carbon\Carbon::parse($row->read_at, config('app.timezone'))->toIso8601String(); });
        return response()->json(['success' => true, 'data' => ['items' => $rows, 'unread_count' => $unread, 'current_page' => $page, 'total' => $visible->count(), 'last_page' => max(1, (int) ceil($visible->count() / 25))]]);
    }

    public function read(Request $request, int $notification, WorkspaceNotificationService $service)
    {
        $data = $request->validate(['read' => 'required|boolean']);
        $actor = (int) $request->user()->id;
        $row = DB::table('workspace_notifications')->where('id', $notification)->where('recipient_id', $actor)->where('channel', 'in_app')->first();
        abort_unless($row && $this->visibleNotice($row, $actor, $service), 404);
        DB::table('workspace_notifications')->where('id', $row->id)->where('recipient_id', $actor)->update(['read_at' => $data['read'] ? now() : null, 'updated_at' => now()]);
        return response()->json(['success' => true]);
    }

    public function invitation(Request $request, int $notification, WorkspaceNotificationService $service)
    {
        $choice = $request->validate(['action' => 'required|in:accept,decline'])['action'];
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($notification, $service, $actor, $choice) {
            $row = DB::table('workspace_notifications')->where('id', $notification)->where('recipient_id', $actor)->where('channel', 'in_app')->lockForUpdate()->first();
            abort_unless($row && $this->visibleNotice($row, $actor, $service), 404);
            $payload = json_decode($row->data, true, 512, JSON_THROW_ON_ERROR);
            abort_unless(($payload['action'] ?? '') === 'workspace_invited', 422);
            $code = (string) ($payload['code'] ?? '');
            $invite = DB::table('workspace_invitations')->where('workspace_id', $row->workspace_id)->where('token_hash', hash('sha256', $code))->whereNull('used_at')->where('expires_at', '>', now())->lockForUpdate()->first();
            abort_unless($invite, 404, 'Invitation expired or already handled.');
            if ($choice === 'accept') {
                abort_if(DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('user_id', $actor)->where('status', 'active')->exists(), 422, 'You already belong to this workspace.');
                DB::table('workspace_memberships')->updateOrInsert(['workspace_id' => $row->workspace_id, 'user_id' => $actor], ['role' => 'member', 'invite_team_id' => $invite->invite_team_id, 'status' => 'pending', 'created_at' => now(), 'updated_at' => now()]);
            }
            DB::table('workspace_invitations')->where('id', $invite->id)->update(['used_at' => now(), 'used_by' => $actor]);
            DB::table('workspace_notifications')->where('id', $row->id)->update(['read_at' => now(), 'updated_at' => now()]);
            $event = DB::table('workspace_events')->insertGetId(['workspace_id' => $row->workspace_id, 'actor_id' => $actor, 'action' => ($choice === 'accept' ? 'invitation_accepted' : 'invitation_declined'), 'details' => json_encode(['recipient_id' => $actor], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            $sender = (int) ($payload['actor_id'] ?? 0);
            $user = DB::table('users')->where('id', $actor)->first(\Illuminate\Support\Facades\Schema::hasColumn('users', 'avatar_url') ? ['first_name', 'last_name', 'avatar_url'] : ['first_name', 'last_name']);
            $name = trim(($user->first_name ?? '').' '.($user->last_name ?? ''));
            if ($sender && $service->installed()) {
                DB::table('workspace_notifications')->insert(['workspace_id' => $row->workspace_id, 'event_id' => $event, 'task_id' => null, 'recipient_id' => $sender, 'channel' => 'in_app', 'category' => 'invitation', 'title' => $name.' '.($choice === 'accept' ? 'accepted' : 'declined').' your invitation', 'data' => json_encode(['action' => ($choice === 'accept' ? 'invitation_accepted' : 'invitation_declined'), 'actor_id' => $actor, 'actor_name' => $name, 'actor_avatar' => $user->avatar_url ?? null, 'link' => '/workspaces?section=members&workspace='.$row->workspace_id], JSON_THROW_ON_ERROR), 'delivery_status' => 'ready', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
            }
            $admins = $choice === 'accept' ? DB::table('workspace_memberships')->where('workspace_id', $row->workspace_id)->where('status', 'active')->whereIn('role', ['owner', 'admin'])->pluck('user_id')->all() : [];
            $requestEvent = $admins ? DB::table('workspace_events')->insertGetId(['workspace_id' => $row->workspace_id, 'actor_id' => $actor, 'action' => 'membership_requested', 'details' => json_encode(['member_id' => $actor], JSON_THROW_ON_ERROR), 'created_at' => now()]) : null;
            foreach ($admins as $admin) {
                if ((int) $admin === $actor) continue;
                DB::table('workspace_notifications')->insert(['workspace_id' => $row->workspace_id, 'event_id' => $requestEvent, 'task_id' => null, 'recipient_id' => $admin, 'channel' => 'in_app', 'category' => 'membership', 'title' => 'New join request from '.$name, 'data' => json_encode(['action' => 'membership_requested', 'actor_id' => $actor, 'actor_name' => $name, 'actor_avatar' => $user->avatar_url ?? null, 'workspace_id' => $row->workspace_id, 'member_id' => $actor, 'link' => '/workspaces?section=members&workspace='.$row->workspace_id], JSON_THROW_ON_ERROR), 'delivery_status' => 'ready', 'attempts' => 0, 'available_at' => now(), 'created_at' => now(), 'updated_at' => now()]);
            }
            app(\App\Services\RealtimeUpdates::class)->publish(array_unique(array_filter([$actor, $sender, ...$admins])), 'notifications.changed');
            if ($choice === 'accept') app(\App\Services\RealtimeUpdates::class)->publish(array_unique(array_filter([$actor, $sender, ...$admins])), 'data.changed');
            return response()->json(['success' => true, 'message' => $choice === 'accept' ? 'Join request sent for approval.' : 'Invitation declined.']);
        });
    }

    public function preferences(Request $request, int $workspace, WorkspaceNotificationService $service)
    {
        $actor = (int) $request->user()->id;
        abort_unless(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->exists(), 404);
        abort_unless($service->installed(), 503, 'Apply the Phase 3 migration.');
        if ($request->isMethod('post')) {
            $data = $request->validate(['in_app' => 'required|boolean', 'email' => 'required|boolean', 'categories' => 'required|array:assignment,updates,workflow,deadlines,deadline_upcoming_in_app,deadline_upcoming_email,deadline_expired_in_app,deadline_expired_email,task_end_in_app,task_end_email,reminder_minutes,reminder_time', 'categories.assignment' => 'required|boolean', 'categories.updates' => 'required|boolean', 'categories.workflow' => 'required|boolean', 'categories.deadlines' => 'required|boolean', 'categories.deadline_upcoming_in_app' => 'sometimes|boolean', 'categories.deadline_upcoming_email' => 'sometimes|boolean', 'categories.deadline_expired_in_app' => 'sometimes|boolean', 'categories.deadline_expired_email' => 'sometimes|boolean', 'categories.task_end_in_app' => 'sometimes|boolean', 'categories.task_end_email' => 'sometimes|boolean', 'categories.reminder_minutes' => 'sometimes|integer|in:0,15,30,60,180,1440', 'categories.reminder_time' => 'sometimes|nullable|date_format:H:i']);
            DB::table('workspace_notification_preferences')->updateOrInsert(['workspace_id' => $workspace, 'user_id' => $actor], ['in_app' => $data['in_app'], 'email' => $data['email'], 'categories' => json_encode($data['categories'], JSON_THROW_ON_ERROR), 'created_at' => now(), 'updated_at' => now()]);
        }
        $row = DB::table('workspace_notification_preferences')->where('workspace_id', $workspace)->where('user_id', $actor)->first();
        return response()->json(['success' => true, 'data' => ['in_app' => (bool) ($row->in_app ?? true), 'email' => (bool) ($row->email ?? true), 'categories' => $row ? json_decode($row->categories, true, 512, JSON_THROW_ON_ERROR) : array_fill_keys(WorkspaceNotificationService::CATEGORIES, true), 'reminders_active' => app(\App\Services\WorkspaceDeadlineReminders::class)->healthy()]]);
    }
}
