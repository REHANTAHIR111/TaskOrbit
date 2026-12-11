<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceNotificationService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class WorkspaceNotificationController extends Controller
{
    public function index(Request $request, WorkspaceNotificationService $service)
    {
        abort_unless($service->installed(), 503, 'Apply the Phase 3 migration.');
        $data = $request->validate(['page' => 'sometimes|integer|min:1', 'unread' => 'sometimes|boolean']);
        $actor = (int) $request->user()->id;
        $visible = DB::table('workspace_notifications')->where('recipient_id', $actor)->where('channel', 'in_app')->orderByDesc('id')->get(['id', 'workspace_id', 'task_id', 'read_at'])->filter(fn ($row) => $row->task_id && $service->visible($row->workspace_id, $row->task_id, $actor));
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
        abort_unless($row && $row->task_id && $service->visible($row->workspace_id, $row->task_id, $actor), 404);
        DB::table('workspace_notifications')->where('id', $row->id)->where('recipient_id', $actor)->update(['read_at' => $data['read'] ? now() : null, 'updated_at' => now()]);
        return response()->json(['success' => true]);
    }

    public function preferences(Request $request, int $workspace, WorkspaceNotificationService $service)
    {
        $actor = (int) $request->user()->id;
        abort_unless(DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->exists(), 404);
        abort_unless($service->installed(), 503, 'Apply the Phase 3 migration.');
        if ($request->isMethod('post')) {
            $data = $request->validate(['in_app' => 'required|boolean', 'email' => 'required|boolean', 'categories' => 'required|array:assignment,updates,workflow,deadlines', 'categories.assignment' => 'required|boolean', 'categories.updates' => 'required|boolean', 'categories.workflow' => 'required|boolean', 'categories.deadlines' => 'required|boolean']);
            DB::table('workspace_notification_preferences')->updateOrInsert(['workspace_id' => $workspace, 'user_id' => $actor], ['in_app' => $data['in_app'], 'email' => $data['email'], 'categories' => json_encode($data['categories'], JSON_THROW_ON_ERROR), 'created_at' => now(), 'updated_at' => now()]);
        }
        $row = DB::table('workspace_notification_preferences')->where('workspace_id', $workspace)->where('user_id', $actor)->first();
        return response()->json(['success' => true, 'data' => ['in_app' => (bool) ($row->in_app ?? true), 'email' => (bool) ($row->email ?? true), 'categories' => $row ? json_decode($row->categories, true, 512, JSON_THROW_ON_ERROR) : array_fill_keys(WorkspaceNotificationService::CATEGORIES, true), 'reminders_active' => app(\App\Services\WorkspaceDeadlineReminders::class)->healthy()]]);
    }
}
