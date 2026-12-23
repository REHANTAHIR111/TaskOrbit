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
        app(\App\Services\TaskDetails::class)->authorize($task, (int) $request->user()->id, !$request->isMethodSafe());
    }

    public function index(Request $request, int $task, WorkspaceTaskAccess $access)
    {
        $this->authorizeTask($request, $task, $access);
        return response()->json(['success' => true, 'data' => DB::table('task_attachments')->where('task_id', $task)->orderByDesc('id')->get(['id', 'original_name', 'mime_type', 'size', 'created_at'])]);
    }

    public function store(Request $request, int $task, WorkspaceTaskAccess $access)
    {
        $data = $request->validate(['file' => 'required|file|max:10240|mimes:jpg,jpeg,png,webp,pdf,txt,doc,docx,xls,xlsx']);
        return DB::transaction(function () use ($request, $task, $access, $data) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $record = Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $this->authorizeTask($request, $task, $access);
            if ($workspace) app(\App\Services\WorkspaceWorkflow::class)->assertEditable($task);
            abort_if(DB::table('task_attachments')->where('task_id', $task)->count() >= 20, 422, 'A task supports up to 20 attachments. Remove an unused file before uploading another.');
            $file = $data['file'];
            $path = $file->store('task-attachments', 'local');
            abort_unless($path, 500, 'Could not save the attachment.');
            try {
                $name = mb_substr(basename(str_replace('\\', '/', $file->getClientOriginalName())), 0, 255);
                $id = DB::table('task_attachments')->insertGetId(['task_id' => $task, 'uploaded_by' => $request->user()->id, 'original_name' => $name, 'path' => $path, 'mime_type' => $file->getMimeType() ?: 'application/octet-stream', 'size' => $file->getSize(), 'created_at' => now(), 'updated_at' => now()]);
                if (app(\App\Services\TaskDetails::class)->installed()) app(\App\Services\TaskDetails::class)->audit($record, (int) $request->user()->id, 'attachment_added', ['attachment_id' => $id, 'name' => $name]);
            } catch (\Throwable $error) { Storage::disk('local')->delete($path); throw $error; }
            return response()->json(['success' => true, 'data' => ['id' => $id]], 201);
        });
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
        return DB::transaction(function () use ($request, $task, $attachment, $access) {
            $workspace = DB::table('workspace_task_assignments')->where('task_id', $task)->value('workspace_id');
            if ($workspace) DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->firstOrFail();
            $record = Task::whereKey($task)->lockForUpdate()->firstOrFail();
            $this->authorizeTask($request, $task, $access);
            if ($workspace) app(\App\Services\WorkspaceWorkflow::class)->assertEditable($task);
            $file = DB::table('task_attachments')->where('task_id', $task)->where('id', $attachment)->lockForUpdate()->first();
            abort_unless($file, 404);
            DB::table('task_attachments')->where('id', $attachment)->delete();
            $details = app(\App\Services\TaskDetails::class);
            if ($details->installed()) $details->audit($record, (int) $request->user()->id, 'attachment_removed', ['attachment_id' => $attachment, 'name' => $file->original_name]);
            DB::afterCommit(function () use ($file) {
                try { if (!Storage::disk('local')->delete($file->path)) \Illuminate\Support\Facades\Log::warning('Private attachment file cleanup failed.', ['attachment_id' => $file->id]); }
                catch (\Throwable $error) { \Illuminate\Support\Facades\Log::warning('Private attachment file cleanup failed.', ['attachment_id' => $file->id, 'exception' => get_class($error)]); }
            });
            return response()->json(['success' => true]);
        });
    }
}
