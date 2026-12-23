<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\TaskDetails;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class TaskConfigurationController extends Controller
{
    private const TABLES = ['fields' => 'task_field_definitions', 'templates' => 'task_templates', 'forms' => 'task_request_forms'];

    public function save(Request $request, string $kind, TaskDetails $details)
    {
        abort_unless(isset(self::TABLES[$kind]), 404);
        abort_unless($details->installed(), 503, 'Apply the advanced task migration.');
        $actor = (int) $request->user()->id;
        $data = $request->validate([
            'workspace' => 'nullable|integer|min:1', 'team' => 'nullable|integer|min:1', 'id' => 'nullable|integer|min:1', 'expected_version' => 'required|integer|min:0',
            'archive' => 'sometimes|boolean', 'restore' => 'sometimes|boolean', 'name' => 'required_unless:archive,true|string|max:100',
            'type' => ['required_if:kind,fields', 'sometimes', Rule::in(['text', 'number', 'date', 'select', 'checkbox'])], 'required' => 'sometimes|boolean',
            'options' => 'sometimes|array|max:50', 'options.*' => 'required|string|max:80|distinct', 'definition' => 'sometimes|array', 'public_enabled' => 'sometimes|boolean',
        ]);
        $workspace = isset($data['workspace']) ? (int) $data['workspace'] : null; $team = isset($data['team']) ? (int) $data['team'] : null;
        $details->scope($workspace, $team, $actor, true);
        if ($kind === 'forms') abort_unless($workspace && $team, 422, 'Choose a workspace team for the request form.');
        return DB::transaction(function () use ($request, $details, $kind, $data, $workspace, $team, $actor) {
            DB::table($workspace ? 'workspaces' : 'users')->where('id', $workspace ?: $actor)->lockForUpdate()->firstOrFail();
            $details->scope($workspace, $team, $actor, true);
            $table = self::TABLES[$kind];
            $previous = isset($data['id']) ? DB::table($table)->where('id', $data['id'])->where('workspace_id', $workspace)->where('team_id', $team)->when(!$workspace, fn ($q) => $q->where('owner_id', $actor))->lockForUpdate()->first() : null;
            abort_if(isset($data['id']) && !$previous, 404);
            abort_unless((int) ($previous->version ?? 0) === $data['expected_version'], 409, 'This configuration changed. Reload before saving.');
            if ($data['restore'] ?? false) {
                abort_unless($kind === 'forms' && $previous && $previous->archived_at, 422, 'Choose an archived request form.');
                abort_if($data['archive'] ?? false, 422, 'Choose either archive or restore.');
                DB::table($table)->where('id', $previous->id)->update(['archived_at' => null, 'public_enabled' => false, 'version' => $previous->version + 1, 'updated_at' => now()]);
                $this->audit($workspace, $actor, 'task_forms_restored', ['id' => $previous->id]);
                return response()->json(['success' => true]);
            }
            abort_if($previous && $previous->archived_at, 422, 'Archived configuration cannot be edited.');
            if ($data['archive'] ?? false) {
                abort_unless($previous, 404);
                DB::table($table)->where('id', $previous->id)->update(['archived_at' => now(), 'version' => $previous->version + 1, 'updated_at' => now()]);
                $this->audit($workspace, $actor, 'task_'.$kind.'_archived', ['id' => $previous->id, 'before' => $previous]);
                return response()->json(['success' => true]);
            }
            $values = ['name' => trim($data['name']), 'version' => ($previous->version ?? 0) + 1, 'updated_at' => now()];
            if ($kind === 'fields') {
                $field = $request->validate(['name' => 'required|string|max:80', 'type' => ['required', Rule::in(['text', 'number', 'date', 'select', 'checkbox'])]]);
                abort_if($previous && $previous->type !== $field['type'], 422, 'Archive this field and create another to change its type without corrupting existing values.');
                abort_if($field['type'] === 'select' && empty($data['options']), 422, 'Add at least one choice.');
                $values += ['type' => $field['type'], 'required' => $data['required'] ?? false, 'options' => json_encode($data['options'] ?? [], JSON_THROW_ON_ERROR)];
            } elseif ($kind === 'templates') {
                $definition = $request->validate(['definition' => 'required|array:task_name,description,duration_hours,advanced', 'definition.task_name' => 'sometimes|nullable|string|max:255', 'definition.description' => 'sometimes|nullable|string|max:20000', 'definition.duration_hours' => 'sometimes|nullable|numeric|min:0.0166666667|max:168', 'definition.advanced' => 'sometimes|array'])['definition'];
                // Required custom values can be supplied when the template is used; types and scope remain validated at task creation.
                $values['definition'] = json_encode($definition, JSON_THROW_ON_ERROR);
            } else {
                $definition = $request->validate(['definition' => 'required|array:description,field_ids,workflow_note,custom_fields', 'definition.description' => 'nullable|string|max:2000', 'definition.workflow_note' => 'nullable|string|max:1000', 'definition.field_ids' => 'present|array|max:50', 'definition.field_ids.*' => 'required|integer|min:1|distinct'])['definition'];
                $local = $request->validate([
                    'definition.custom_fields' => 'sometimes|array|max:50',
                    'definition.custom_fields.*.id' => 'required|integer|min:1|distinct',
                    'definition.custom_fields.*.name' => 'required|string|max:80',
                    'definition.custom_fields.*.type' => ['required', Rule::in(['text', 'number', 'date', 'select', 'checkbox'])],
                    'definition.custom_fields.*.required' => 'required|boolean',
                    'definition.custom_fields.*.options' => 'present|array|max:50',
                    'definition.custom_fields.*.options.*' => 'required|string|max:80|distinct',
                ]);
                if (array_key_exists('custom_fields', $definition)) {
                    foreach ($definition['custom_fields'] as $field) abort_if($field['type'] === 'select' && empty($field['options']), 422, 'Add dropdown choices.');
                    $definition['field_ids'] = [];
                    $definition['fields'] = $definition['custom_fields'];
                }
                $fields = $details->definitions($workspace, $team, $actor)->keyBy('id');
                foreach ($definition['field_ids'] as $id) abort_unless($fields->has($id), 422, 'Choose fields from this form’s scope.');
                if (!array_key_exists('custom_fields', $definition)) $definition['fields'] = array_map(fn ($id) => (array) $fields->get($id), $definition['field_ids']);
                $values += ['definition' => json_encode($definition, JSON_THROW_ON_ERROR), 'public_enabled' => $data['public_enabled'] ?? false];
            }
            if ($previous) { $id = $previous->id; DB::table($table)->where('id', $id)->update($values); }
            else {
                $extra = ['workspace_id' => $workspace, 'team_id' => $team, 'owner_id' => $actor, 'created_at' => now()];
                if ($kind === 'forms') $extra['public_token'] = Str::random(48);
                $id = DB::table($table)->insertGetId($values + $extra);
            }
            $this->audit($workspace, $actor, 'task_'.$kind.'_saved', ['id' => $id, 'before' => $previous, 'after' => $values]);
            return response()->json(['success' => true, 'data' => ['id' => $id]]);
        });
    }

    private function audit(?int $workspace, int $actor, string $action, array $details): void
    {
        if ($workspace) app(\App\Services\WorkspaceRoles::class)->audit($workspace, $actor, $action, $details);
    }

    public function forms(Request $request, TaskDetails $details)
    {
        $data = $request->validate(['workspace' => 'required|integer|min:1', 'team' => 'required|integer|min:1', 'archived' => 'sometimes|boolean']);
        $details->scope((int) $data['workspace'], (int) $data['team'], (int) $request->user()->id, true);
        $forms = DB::table('task_request_forms')->where('workspace_id', $data['workspace'])->where('team_id', $data['team'])->when($data['archived'] ?? false, fn ($q) => $q->whereNotNull('archived_at'), fn ($q) => $q->whereNull('archived_at'))->orderByDesc('id')->get();
        $forms->each(fn ($form) => $form->definition = json_decode($form->definition, true));
        return response()->json(['success' => true, 'data' => $forms]);
    }

    public function submissions(Request $request, int $form, TaskDetails $details)
    {
        $record = DB::table('task_request_forms')->where('id', $form)->first(); abort_unless($record, 404);
        $details->scope($record->workspace_id, $record->team_id, (int) $request->user()->id, true);
        $rows = DB::table('task_form_submissions')->where('form_id', $form)->orderByDesc('id')->paginate(25);
        $rows->getCollection()->each(function ($row) { $row->values = json_decode($row->values, true); $row->definition_snapshot = json_decode($row->definition_snapshot, true); });
        return response()->json(['success' => true, 'data' => $rows]);
    }

    public function review(Request $request, int $form, int $submission, TaskDetails $details)
    {
        $data = $request->validate(['status' => ['required', Rule::in(['reviewed', 'dismissed'])]]);
        return DB::transaction(function () use ($request, $form, $submission, $details, $data) {
            $record = DB::table('task_request_forms')->where('id', $form)->first(); abort_unless($record, 404);
            DB::table('workspaces')->where('id', $record->workspace_id)->lockForUpdate()->firstOrFail();
            $actor = (int) $request->user()->id; $details->scope($record->workspace_id, $record->team_id, $actor, true);
            $row = DB::table('task_form_submissions')->where('id', $submission)->where('form_id', $form)->lockForUpdate()->first(); abort_unless($row, 404);
            abort_unless($row->status === 'pending', 409, 'This request has already been reviewed.');
            DB::table('task_form_submissions')->where('id', $submission)->update(['status' => $data['status'], 'reviewed_by' => $actor, 'reviewed_at' => now(), 'updated_at' => now()]);
            $this->audit($record->workspace_id, $actor, 'request_reviewed', ['submission_id' => $submission, 'before' => 'pending', 'after' => $data['status']]);
            return response()->json(['success' => true]);
        });
    }

    public function requestForm(Request $request, string $token, TaskDetails $details)
    {
        abort_unless($details->installed(), 404);
        $form = DB::table('task_request_forms')->where('public_token', $token)->whereNull('archived_at')->first(); abort_unless($form, 404);
        if (!$form->public_enabled) abort_unless($request->user() && DB::table('workspace_memberships')->where('workspace_id', $form->workspace_id)->where('user_id', $request->user()->id)->where('status', 'active')->exists(), 404);
        $definition = json_decode($form->definition, true);
        $safeFields = array_map(fn ($field) => array_intersect_key($field, array_flip(['id', 'name', 'type', 'options', 'required'])), $definition['fields'] ?? []);
        if ($request->isMethodSafe()) return response()->json(['success' => true, 'data' => ['name' => $form->name, 'description' => $definition['description'] ?? '', 'fields' => $safeFields, 'version' => $form->version]]);
        $data = $request->validate(['version' => 'required|integer|min:1', 'task_name' => 'required|string|max:255', 'description' => 'nullable|string|max:10000', 'contact_email' => 'nullable|email|max:255', 'custom_values' => 'present|array|max:50']);
        abort_unless((int) $form->version === $data['version'], 409, 'This request form changed. Reload it before submitting.');
        return DB::transaction(function () use ($request, $form, $data, $definition, $details) {
            DB::table('workspaces')->where('id', $form->workspace_id)->lockForUpdate()->firstOrFail();
            $current = DB::table('task_request_forms')->where('id', $form->id)->lockForUpdate()->first();
            abort_unless(!$current->archived_at && (int) $current->version === $data['version'], 409, 'This request form changed. Reload it before submitting.');
            if (!$current->public_enabled) abort_unless($request->user() && DB::table('workspace_memberships')->where('workspace_id', $form->workspace_id)->where('user_id', $request->user()->id)->where('status', 'active')->exists(), 404);
            $fields = collect($definition['fields'] ?? [])->map(function ($field) { $field = (object) $field; if (is_string($field->options)) $field->options = json_decode($field->options, true); return $field; });
            $data['custom_values'] = $details->validateValues($data['custom_values'], $fields);
            $id = DB::table('task_form_submissions')->insertGetId(['form_id' => $form->id, 'form_version' => $form->version, 'definition_snapshot' => json_encode($definition, JSON_THROW_ON_ERROR), 'submitted_by' => $request->user()?->id, 'values' => json_encode($data, JSON_THROW_ON_ERROR), 'status' => 'pending', 'created_at' => now(), 'updated_at' => now()]);
            app(\App\Services\RealtimeUpdates::class)->publish(DB::table('workspace_memberships')->where('workspace_id', $form->workspace_id)->where('status', 'active')->pluck('user_id')->all());
            return response()->json(['success' => true, 'message' => 'Request received. Your team will review it before assignment.', 'data' => ['reference' => $id]], 201);
        });
    }
}
