<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

class KnowledgeController extends Controller
{
    private function scope(Request $request)
    {
        $workspace = $request->route('workspace');
        $team = $request->route('team');
        $actor = (int) $request->user()->id;
        $query = DB::table('knowledge_items');
        if ($team === null) {
            return [$query->whereNull('team_id')->where('user_id', $actor), true];
        }

        $access = app(WorkspaceTaskAccess::class)->team($workspace, $team, $actor);
        abort_unless($access->is_member || $access->can_view_all, 404);

        return [$query->where('team_id', $team), $access->is_member || $access->can_manage];
    }

    public function index(Request $request)
    {
        [$query, $write] = $this->scope($request);
        $items = $query->orderByDesc('updated_at')->orderByDesc('id')
            ->paginate(50, ['id', 'kind', 'title', 'version', 'updated_at', 'created_at', 'user_id', 'file_path']);
        $authors = DB::table('users')->whereIn('id', $items->pluck('user_id'))->get(['id', 'first_name', 'last_name'])->keyBy('id');
        $items->through(function ($item) use ($authors, $request, $write) {
            $author = $authors->get($item->user_id);
            $item->author = trim($author?->first_name.' '.$author?->last_name);
            $item->can_delete = $write && $item->kind === 'file' && (int) $item->user_id === (int) $request->user()->id;
            $item->image = in_array(strtolower(pathinfo((string) $item->file_path, PATHINFO_EXTENSION)), ['png', 'jpg', 'jpeg', 'gif', 'webp'], true);
            $item->created_at = \Illuminate\Support\Carbon::parse($item->created_at)->toIso8601String();
            unset($item->file_path, $item->user_id);

            return $item;
        });
        return response()->json(['success' => true, 'data' => $items, 'can_write' => $write]);
    }

    public function show(Request $request)
    {
        [$query] = $this->scope($request);
        $item = $query->where('id', $request->route('item'))->first(['id', 'kind', 'title', 'body', 'version', 'updated_at']);
        abort_unless($item, 404);
        return response()->json(['success' => true, 'data' => $item]);
    }

    public function store(Request $request)
    {
        [$query, $write] = $this->scope($request);
        abort_unless($write, 403);
        $data = $request->validate([
            'kind' => 'required|in:page,table,file,link',
            'title' => 'required|string|max:160',
            'body' => 'nullable|string|max:40000',
            'file' => 'required_if:kind,file|prohibited_unless:kind,file|file|max:2048',
            'version' => 'nullable|integer|min:1',
        ]);
        $kind = $data['kind'];
        $body = $kind === 'file' ? null : ($data['body'] ?? '');
        if ($body !== null && strlen($body) > 60000) {
            throw ValidationException::withMessages(['body' => 'This content is too large. Shorten it before saving.']);
        }
        if ($kind === 'table') {
            $table = json_decode($body, true);
            $columns = $table['columns'] ?? null;
            $rows = $table['rows'] ?? null;
            $valid = is_array($columns) && array_is_list($columns) && count($columns) >= 1 && count($columns) <= 12
                && is_array($rows) && array_is_list($rows) && count($rows) <= 100;
            if ($valid) {
                foreach ([$columns, ...$rows] as $row) {
                    if (!is_array($row) || !array_is_list($row) || count($row) !== count($columns)
                        || array_filter($row, fn ($cell) => !is_string($cell) || strlen($cell) > 2000)) {
                        $valid = false;
                        break;
                    }
                }
            }
            if (!$valid) throw ValidationException::withMessages(['body' => 'Provide a table with up to 12 columns and 100 rows.']);
        }
        if ($kind === 'link' && (!str_starts_with($body, 'https://') || !filter_var($body, FILTER_VALIDATE_URL) || strlen($body) > 2048)) {
            throw ValidationException::withMessages(['body' => 'Enter a valid HTTPS link.']);
        }

        $team = $request->route('team');
        $item = $request->route('item');
        if ($item) {
            abort_unless(in_array($kind, ['page', 'table'], true), 422);
            $updated = $query->where('id', $item)->where('kind', $kind)->where('version', $data['version'] ?? 0)
                ->update(['title' => $data['title'], 'body' => $body, 'updated_at' => now(), 'version' => DB::raw('version + 1')]);
            abort_unless($updated, 409, 'This item changed. Reload it before saving again.');
            return response()->json(['success' => true, 'id' => (int) $item]);
        }

        $path = $kind === 'file' ? $request->file('file')->store('knowledge', 'local') : null;
        abort_if($kind === 'file' && !$path, 500, 'Could not store the file.');
        try {
            $id = DB::table('knowledge_items')->insertGetId([
                'team_id' => $team, 'user_id' => $request->user()->id, 'kind' => $kind, 'title' => $data['title'],
                'body' => $body, 'file_path' => $path, 'created_at' => now(), 'updated_at' => now(),
            ]);
        } catch (\Throwable $error) {
            if ($path) Storage::disk('local')->delete($path);
            throw $error;
        }
        return response()->json(['success' => true, 'id' => $id], 201);
    }

    public function destroy(Request $request)
    {
        [$query, $write] = $this->scope($request);
        abort_unless($write, 403);
        $query->where('id', $request->route('item'))->where('kind', 'file')->where('user_id', $request->user()->id);
        $path = $query->value('file_path');
        abort_unless($path && $query->delete(), 404);
        Storage::disk('local')->delete($path);

        return response()->json(['success' => true]);
    }

    public function download(Request $request)
    {
        [$query] = $this->scope($request);
        $item = $query->where('id', $request->route('item'))->where('kind', 'file')->first();
        abort_unless($item && $item->file_path && Storage::disk('local')->exists($item->file_path), 404);
        if ($request->boolean('preview')) {
            $disk = Storage::disk('local');
            $type = $disk->mimeType($item->file_path);
            abort_unless(in_array($type, ['image/png', 'image/jpeg', 'image/gif', 'image/webp'], true), 415);

            return $disk->response($item->file_path, 'preview', [
                'Content-Type' => $type,
                'Cache-Control' => 'private, no-store',
                'X-Content-Type-Options' => 'nosniff',
            ]);
        }
        $name = preg_replace('/[^\x20-\x7E]|[%\/\\\\\r\n]/u', '_', $item->title);
        return Storage::disk('local')->download($item->file_path, $name, [
            'Content-Type' => 'application/octet-stream', 'X-Content-Type-Options' => 'nosniff', 'Cache-Control' => 'private, no-store',
        ]);
    }
}
