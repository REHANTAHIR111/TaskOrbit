<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Task;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;

class TaskAttachmentController extends Controller
{
    private function authorizeTask(Request $request, int $task, WorkspaceTaskAccess $access): void
    {
        $record = Task::whereKey($task)->firstOrFail();
        $assignment = DB::table('workspace_task_assignments')->where('task_id', $task)->first();
        if (!$assignment) { abort_unless((int) $record->user_id === (int) $request->user()->id, 404); return; }
        $scope = $access->team((int) $assignment->workspace_id, (int) $assignment->team_id, (int) $request->user()->id);
        abort_unless($access->allowed($scope, (int) $request->user()->id, (int) $assignment->assignee_id, $request->isMethodSafe() ? 'tasks.view' : 'tasks.edit'), 404);
    }

    public function index(Request $request, int $task, WorkspaceTaskAccess $access)
    {
        $this->authorizeTask($request, $task, $access);
        return response()->json(['success' => true, 'data' => DB::table('task_attachments')->where('task_id', $task)->orderByDesc('id')->get(['id', 'original_name', 'mime_type', 'size', 'created_at'])]);
    }

    public function store(Request $request, int $task, WorkspaceTaskAccess $access)
    {
        $this->authorizeTask($request, $task, $access);
        $data = $request->validate(['file' => 'required|file|max:10240|mimes:jpg,jpeg,png,webp,pdf,txt,doc,docx,xls,xlsx']);
        $file = $data['file'];
        $path = $file->store('task-attachments', 'local');
        abort_unless($path, 500, 'Could not save the attachment.');
        try {
            $id = DB::table('task_attachments')->insertGetId(['task_id' => $task, 'uploaded_by' => $request->user()->id, 'original_name' => mb_substr(basename(str_replace('\\', '/', $file->getClientOriginalName())), 0, 255), 'path' => $path, 'mime_type' => $file->getMimeType() ?: 'application/octet-stream', 'size' => $file->getSize(), 'created_at' => now(), 'updated_at' => now()]);
        } catch (\Throwable $error) { Storage::disk('local')->delete($path); throw $error; }
        return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
    }

    public function download(Request $request, int $task, int $attachment, WorkspaceTaskAccess $access)
    {
        $this->authorizeTask($request, $task, $access);
        $file = DB::table('task_attachments')->where('task_id', $task)->where('id', $attachment)->first();
        abort_unless($file && Storage::disk('local')->exists($file->path), 404);
        return Storage::disk('local')->download($file->path, $file->original_name, ['X-Content-Type-Options' => 'nosniff']);
    }

    public function destroy(Request $request, int $task, int $attachment, WorkspaceTaskAccess $access)
    {
        $this->authorizeTask($request, $task, $access);
        $file = DB::table('task_attachments')->where('task_id', $task)->where('id', $attachment)->first();
        abort_unless($file, 404);
        if (!Storage::disk('local')->delete($file->path)) return response()->json(['success' => false, 'message' => 'Unable to delete the file.'], 500);
        DB::table('task_attachments')->where('id', $attachment)->delete();
        return response()->json(['success' => true]);
    }
}
