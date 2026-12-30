<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Api\UserController;
use App\Http\Controllers\Api\TaskController;
use App\Http\Controllers\Api\WorkspaceController;
use App\Http\Controllers\Api\TeamScheduleController;
use App\Http\Controllers\Api\WorkspaceTaskController;
use App\Http\Controllers\Api\TaskAttachmentController;

//authentication routes
Route::post('account/registeration', [UserController::class, 'register'])->name('api.register');
Route::post('account/login', [UserController::class, 'login'])->middleware('web')->name('api.login');
Route::post('account/logout', [UserController::class, 'logout'])->middleware('web')->name('api.logout');
Route::get('account/session', [UserController::class, 'session'])->middleware('web')->name('api.session');
Route::post('account/forgot-password', [UserController::class, 'sendPasswordResetLink'])->name('api.password.email');
Route::post('account/reset-password', [UserController::class, 'resetPassword'])->name('api.password.update');
Route::post('account/profile/phone', [UserController::class, 'updatePhone'])->middleware(['web', \App\Http\Middleware\PublishRealtimeUpdates::class, 'throttle:6,1'])->name('api.profile.phone');

Route::middleware(['web', \App\Http\Middleware\PublishRealtimeUpdates::class, \App\Http\Middleware\RequireApiSession::class, \App\Http\Middleware\DeliverWorkspaceOutbox::class])->group(function () {
    Route::get('account/absence', fn (Request $request) => response()->json(['success' => true, 'data' => [
        ...$request->user()->only(['away_start', 'away_end']),
        'ranges' => \App\Services\AccountAbsence::ranges($request->user()),
        'pause' => (bool) $request->user()->away_pause_timezone,
    ]]));
    Route::post('account/absence', function (Request $request) {
        if ($request->has('ranges')) {
            $input = $request->validate([
                'ranges' => 'present|array|max:24',
                'ranges.*.start' => 'required|date_format:Y-m-d',
                'ranges.*.end' => 'required|date_format:Y-m-d|after_or_equal:ranges.*.start',
                'pause_timezone' => 'nullable|timezone',
            ]);
            $ranges = collect($input['ranges'])->sortBy('start')->values();
            $previous = null;
            foreach ($ranges as $range) {
                if ($range['start'] <= $previous || \Carbon\CarbonImmutable::parse($range['start'])->addYear()->toDateString() < $range['end']) {
                    throw \Illuminate\Validation\ValidationException::withMessages(['ranges' => 'Use separate date ranges of up to one year each.']);
                }
                $previous = $range['end'];
            }
            $primary = $ranges->shift();
            $request->user()->update([
                'away_start' => $primary['start'] ?? null,
                'away_end' => $primary['end'] ?? null,
                'away_extra' => json_encode($ranges->values(), JSON_THROW_ON_ERROR),
                'away_pause_timezone' => $primary ? ($input['pause_timezone'] ?? null) : null,
            ]);
            return response()->json(['success' => true]);
        }
        $data = $request->validate([
            'away_start' => 'present|nullable|required_with:away_end|date_format:Y-m-d',
            'away_end' => 'present|nullable|required_with:away_start|date_format:Y-m-d|after_or_equal:away_start',
        ]);
        if ($data['away_start'] && \Carbon\CarbonImmutable::parse($data['away_start'])->addYear()->toDateString() < $data['away_end']) {
            throw \Illuminate\Validation\ValidationException::withMessages(['away_end' => 'Choose a range of up to one year.']);
        }
        $request->user()->update($data + ['away_extra' => null, 'away_pause_timezone' => null]);
        return response()->json(['success' => true]);
    });
    foreach (['knowledge', 'workspaces/{workspace}/teams/{team}/knowledge'] as $prefix) {
        $knowledge = \App\Http\Controllers\Api\KnowledgeController::class;
        Route::get($prefix, [$knowledge, 'index'])->whereNumber(['workspace', 'team']);
        Route::post($prefix, [$knowledge, 'store'])->whereNumber(['workspace', 'team'])->middleware('throttle:30,1');
        Route::get($prefix.'/{item}', [$knowledge, 'show'])->whereNumber(['workspace', 'team', 'item']);
        Route::post($prefix.'/{item}', [$knowledge, 'store'])->whereNumber(['workspace', 'team', 'item'])->middleware('throttle:30,1');
        Route::delete($prefix.'/{item}', [$knowledge, 'destroy'])->whereNumber(['workspace', 'team', 'item']);
        Route::get($prefix.'/{item}/download', [$knowledge, 'download'])->whereNumber(['workspace', 'team', 'item']);
    }
    Route::post('account/profile/photo', [UserController::class, 'updatePhoto'])->middleware('throttle:12,1');
    Route::get('account/profile/photo/{owner}/{file}', [UserController::class, 'photo'])->whereNumber('owner')->where('file', '[a-f0-9]{32}\.(jpg|png|webp)');
    Route::get('/task/{task}/attachments', [TaskAttachmentController::class, 'index'])->whereNumber('task');
    Route::post('/task/{task}/attachments', [TaskAttachmentController::class, 'store'])->whereNumber('task');
    Route::get('/task/{task}/attachments/{attachment}/versions', [TaskAttachmentController::class, 'versions'])->whereNumber('task')->whereNumber('attachment');
    Route::post('/task/{task}/attachments/{attachment}/versions', [TaskAttachmentController::class, 'replace'])->whereNumber('task')->whereNumber('attachment');
    Route::get('/task/{task}/attachments/{attachment}', [TaskAttachmentController::class, 'download'])->whereNumber('task')->whereNumber('attachment');
    Route::delete('/task/{task}/attachments/{attachment}', [TaskAttachmentController::class, 'destroy'])->whereNumber('task')->whereNumber('attachment');
});

// Authenticated workspace routes share the browser session and CSRF protection.
Route::middleware(['web', \App\Http\Middleware\PublishRealtimeUpdates::class, \App\Http\Middleware\AuthorizeTaskWorkspace::class, \App\Http\Middleware\PersistTaskDetails::class])->group(function () {
Route::post('/task/{id}/restore-preview', [TaskController::class, 'previewRestore'])->name('api.restorePreview');
Route::post('/task/{id}/schedule-preview', [TaskController::class, 'previewTaskSchedule'])->name('api.taskSchedulePreview');
Route::post('/task/{id}/calendar-move', [TaskController::class, 'moveCalendarTask'])->name('api.taskCalendarMove');
Route::post('/task/{id}/completion', [TaskController::class, 'setCompletion'])->name('api.taskCompletion');
Route::get('/task-activities', [TaskController::class, 'activities'])->name('api.taskActivities');
Route::customResource('/task', TaskController::class, ['only' => ['create', 'store', 'edit', 'update', 'destroy']]);
Route::get('/getTask/{id}', [TaskController::class, 'getTask'])->name('api.getTask');
Route::get('/deleted-tasks/{id}', [TaskController::class, 'getDeletedData'])->name('api.deleted-tasks');
Route::post('/task/restore/{id}', [TaskController::class, 'restoreData'])->name('api.restoreData');
Route::post('/task/restore-multiple', [TaskController::class, 'restoreMultiData'])->name('api.restoreMultiData');
Route::post('/task/{id}/force-delete', [TaskController::class, 'taskDeletePermanant'])->name('api.taskDeletePermanant');
Route::post('/task/force-multidelete', [TaskController::class, 'taskMultiDeletePermanant'])->name('api.taskMultiDeletePermanant');

Route::get('/get_slot_setting/{id}', [TaskController::class, 'getSlotSetting'])->name('api.getSlotSetting');
Route::post('/save_slot_setting/', [TaskController::class, 'saveSlotSetting'])->name('api.saveSlotSetting');
});

Route::middleware(['web', \App\Http\Middleware\PublishRealtimeUpdates::class, \App\Http\Middleware\RequireApiSession::class, \App\Http\Middleware\DeliverWorkspaceOutbox::class])->prefix('workspaces')->group(function () {
    Route::get('/timezones', [TeamScheduleController::class, 'timezones']);
    Route::get('/my-access', [\App\Http\Controllers\Api\WorkspaceRoleController::class, 'mine']);
    Route::get('/', [WorkspaceController::class, 'index']);
    Route::post('/', [WorkspaceController::class, 'store'])->middleware('throttle:10,1');
    Route::post('/join', [WorkspaceController::class, 'join'])->middleware('throttle:10,1');
    Route::get('/{workspace}', [WorkspaceController::class, 'show'])->whereNumber('workspace');
    Route::get('/{workspace}/roles', [\App\Http\Controllers\Api\WorkspaceRoleController::class, 'index'])->whereNumber('workspace');
    Route::post('/{workspace}/roles', [\App\Http\Controllers\Api\WorkspaceRoleController::class, 'save'])->whereNumber('workspace');
    Route::post('/{workspace}/roles/{role}/archive', [\App\Http\Controllers\Api\WorkspaceRoleController::class, 'archive'])->whereNumber('workspace')->whereNumber('role');
    Route::post('/{workspace}/roles/{role}/grants', [\App\Http\Controllers\Api\WorkspaceRoleController::class, 'grant'])->whereNumber('workspace')->whereNumber('role');
    Route::post('/{workspace}/departments', [WorkspaceController::class, 'department'])->whereNumber('workspace');
    Route::post('/{workspace}/departments/{department}/teams', [WorkspaceController::class, 'team'])->whereNumber('workspace')->whereNumber('department');
    Route::post('/{workspace}/invitations', [WorkspaceController::class, 'invite'])->whereNumber('workspace')->middleware('throttle:15,1');
    Route::post('/{workspace}/invitations/email', [WorkspaceController::class, 'inviteEmail'])->whereNumber('workspace')->middleware('throttle:5,1');
    Route::post('/{workspace}/members/{user}', [WorkspaceController::class, 'member'])->whereNumber('workspace')->whereNumber('user');
    Route::post('/{workspace}/grants/{scope}/{id}/{user}', [WorkspaceController::class, 'grant'])->whereNumber('workspace')->where('scope', 'department|team')->whereNumber('id')->whereNumber('user');
    Route::get('/{workspace}/departments/{department}/teams/{team}/schedule', [TeamScheduleController::class, 'show'])->whereNumber('workspace')->whereNumber('department')->whereNumber('team');
    Route::get('/{workspace}/schedule/{scope}/{id}', [TeamScheduleController::class, 'showPolicy'])->whereNumber('workspace')->where('scope', 'workspace|department|team')->whereNumber('id');
    Route::post('/{workspace}/schedule/{scope}/{id}', [TeamScheduleController::class, 'save'])->whereNumber('workspace')->where('scope', 'workspace|department|team')->whereNumber('id');
    Route::get('/{workspace}/teams/{team}/members/{member}/schedule', [TeamScheduleController::class, 'memberPolicy'])->whereNumber('workspace')->whereNumber('team')->whereNumber('member');
    Route::post('/{workspace}/teams/{team}/members/{member}/schedule', [TeamScheduleController::class, 'saveMemberPolicy'])->whereNumber('workspace')->whereNumber('team')->whereNumber('member');
    Route::get('/{workspace}/departments/{department}/members/{member}/capacity', [WorkspaceTaskController::class, 'combinedCapacity'])->whereNumber(['workspace', 'department', 'member']);
    Route::get('/{workspace}/teams/{team}/members/{member}/capacity', [WorkspaceTaskController::class, 'capacity'])->whereNumber(['workspace', 'team', 'member']);
    Route::get('/{workspace}/teams/{team}/activity', [WorkspaceTaskController::class, 'activity'])->whereNumber(['workspace', 'team']);
    Route::get('/{workspace}/teams/{team}/tasks', [WorkspaceTaskController::class, 'index'])->whereNumber('workspace')->whereNumber('team');
    Route::post('/{workspace}/teams/{team}/tasks', [WorkspaceTaskController::class, 'store'])->whereNumber('workspace')->whereNumber('team');
    Route::get('/{workspace}/teams/{team}/trash', [WorkspaceTaskController::class, 'trash'])->whereNumber('workspace')->whereNumber('team');
    Route::post('/{workspace}/teams/{team}/tasks/bulk-delete', [WorkspaceTaskController::class, 'bulkRemove'])->whereNumber('workspace')->whereNumber('team');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/delete', [WorkspaceTaskController::class, 'remove'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/delete-reflow-preview', [WorkspaceTaskController::class, 'previewDeletionReflow'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/delete-reflow', [WorkspaceTaskController::class, 'commitDeletionReflow'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/restore', [WorkspaceTaskController::class, 'restore'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/restore-reflow-preview', [WorkspaceTaskController::class, 'previewRestoreReflow'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/restore-reflow', [WorkspaceTaskController::class, 'commitRestoreReflow'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/reassign', [WorkspaceTaskController::class, 'reassign'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/completion', [WorkspaceTaskController::class, 'completion'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::get('/{workspace}/teams/{team}/tasks/{taskId}/edit', [WorkspaceTaskController::class, 'edit'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/update', [WorkspaceTaskController::class, 'update'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
    Route::post('/{workspace}/teams/{team}/tasks/{taskId}/schedule-preview', [WorkspaceTaskController::class, 'previewSchedule'])->whereNumber('workspace')->whereNumber('team')->whereNumber('taskId');
});

// Phase 3 resources retain session identity, CSRF and explicit workspace authorization.
Route::middleware(['web', \App\Http\Middleware\PublishRealtimeUpdates::class, \App\Http\Middleware\RequireApiSession::class, \App\Http\Middleware\DeliverWorkspaceOutbox::class])->group(function () {
    Route::post('/task-resources/{kind}', [\App\Http\Controllers\Api\TaskConfigurationController::class, 'save'])->where('kind', 'fields|templates|forms');
    Route::get('/task-forms', [\App\Http\Controllers\Api\TaskConfigurationController::class, 'forms']);
    Route::get('/task-forms/{form}/submissions', [\App\Http\Controllers\Api\TaskConfigurationController::class, 'submissions'])->whereNumber('form');
    Route::post('/task-forms/{form}/submissions/{submission}/review', [\App\Http\Controllers\Api\TaskConfigurationController::class, 'review'])->whereNumber(['form', 'submission']);
    Route::get('/task-resources', [\App\Http\Controllers\Api\TaskDetailsController::class, 'resources']);
    Route::get('/task-saved-views', [\App\Http\Controllers\Api\TaskSavedViewController::class, 'index']);
    Route::post('/task-saved-views', [\App\Http\Controllers\Api\TaskSavedViewController::class, 'store']);
    Route::post('/task-saved-views/{view}/remove', [\App\Http\Controllers\Api\TaskSavedViewController::class, 'destroy'])->whereNumber('view');
    Route::get('/task/{task}/details', [\App\Http\Controllers\Api\TaskDetailsController::class, 'show'])->whereNumber('task');
    Route::post('/task/{task}/details', [\App\Http\Controllers\Api\TaskDetailsController::class, 'save'])->whereNumber('task');
    Route::post('/task/{task}/rename', [\App\Http\Controllers\Api\TaskDetailsController::class, 'rename'])->whereNumber('task');
    Route::post('/task/{task}/comments', [\App\Http\Controllers\Api\TaskDetailsController::class, 'comment'])->whereNumber('task');
    Route::post('/task/{task}/follow', [\App\Http\Controllers\Api\TaskDetailsController::class, 'follow'])->whereNumber('task');
    Route::post('/task/{task}/recurrence/skip', [\App\Http\Controllers\Api\TaskDetailsController::class, 'skipRecurrence'])->whereNumber('task');
    Route::post('/task/{task}/comments/{comment}/remove', [\App\Http\Controllers\Api\TaskDetailsController::class, 'removeComment'])->whereNumber(['task', 'comment']);
    Route::get('/notifications', [\App\Http\Controllers\Api\WorkspaceNotificationController::class, 'index']);
    Route::post('/notifications/{notification}/read', [\App\Http\Controllers\Api\WorkspaceNotificationController::class, 'read'])->whereNumber('notification');
    Route::post('/notifications/{notification}/invitation', [\App\Http\Controllers\Api\WorkspaceNotificationController::class, 'invitation'])->whereNumber('notification');
    Route::match(['get', 'post'], '/workspaces/{workspace}/notification-preferences', [\App\Http\Controllers\Api\WorkspaceNotificationController::class, 'preferences'])->whereNumber('workspace');
    Route::get('/workspaces/{workspace}/teams/{team}/workflow', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'configuration'])->whereNumber(['workspace', 'team']);
    Route::post('/workspaces/{workspace}/teams/{team}/workflow', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'configure'])->whereNumber(['workspace', 'team']);
    Route::get('/workspaces/{workspace}/teams/{team}/tasks/{taskId}/workflow', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'show'])->whereNumber(['workspace', 'team', 'taskId']);
    Route::post('/workspaces/{workspace}/teams/{team}/tasks/{taskId}/workflow', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'transition'])->whereNumber(['workspace', 'team', 'taskId']);
    Route::get('/workspaces/{workspace}/qa', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'queue'])->whereNumber('workspace');
    Route::post('/workspaces/{workspace}/qa/reviews/{review}/assign', [\App\Http\Controllers\Api\WorkspaceWorkflowController::class, 'assign'])->whereNumber(['workspace', 'review']);
});

Route::get('/realtime/config', function (Request $request) {
    $driver = (string) config('broadcasting.default');
    $connection = config('broadcasting.connections.'.$driver, []);
    return response()->json(['success' => true, 'enabled' => app(\App\Services\RealtimeUpdates::class)->enabled(),
        'driver' => $driver, 'cluster' => $connection['options']['cluster'] ?? 'mt1',
        'user_id' => (int) $request->user()->id, 'key' => $connection['key'] ?? null,
        'host' => $connection['options']['host'] ?? null, 'port' => (int) ($connection['options']['port'] ?? 443),
        'scheme' => $connection['options']['scheme'] ?? 'https', 'auth_endpoint' => url('/broadcasting/auth')]);
})->middleware(['web', \App\Http\Middleware\RequireApiSession::class]);

Route::match(['get', 'post'], '/request-forms/{token}', [\App\Http\Controllers\Api\TaskConfigurationController::class, 'requestForm'])->middleware(['web', 'throttle:10,1'])->where('token', '[A-Za-z0-9]{48}');
