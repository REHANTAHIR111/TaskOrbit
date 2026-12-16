<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\TeamSchedulePolicy;
use App\Services\WorkspaceTaskAccess;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

class TeamScheduleController extends Controller
{
    public function timezones()
    {
        return response()->json(['success' => true, 'data' => \DateTimeZone::listIdentifiers()]);
    }

    public function showPolicy(Request $request, int $workspace, string $scope, int $id, TeamSchedulePolicy $policies)
    {
        abort_unless(in_array($scope, ['workspace', 'department', 'team'], true), 404);
        $department = $this->authorizeScope((int) $request->user()->id, $workspace, $scope, $id, true);
        $keys = ['workspace_id' => $workspace, 'department_id' => $scope === 'workspace' ? null : $department, 'team_id' => $scope === 'team' ? $id : null];
        $row = DB::table('team_schedule_policies')->where($keys)->first();
        $settings = $row ? json_decode($row->settings, true, flags: JSON_THROW_ON_ERROR) : [];
        $effective = $policies->resolve($workspace, $department, $scope === 'team' ? $id : null);
        return response()->json(['success' => true, 'data' => ['settings' => $settings, 'sources' => array_fill_keys(array_keys($settings), $scope), 'effective' => $effective, 'resolved_timezone' => $effective['settings']['timezone'] ?? config('app.timezone')]]);
    }

    public function show(Request $request, int $workspace, int $department, int $team, TeamSchedulePolicy $policies)
    {
        $this->authorizeScope((int) $request->user()->id, $workspace, 'team', $team, false);
        $found = DB::table('teams')->where('id', $team)->where('department_id', $department)->exists();
        abort_unless($found, 404);

        $effective = $policies->resolve($workspace, $department, $team);
        $effective['resolved_timezone'] = $effective['settings']['timezone'] ?? config('app.timezone');
        return response()->json(['success' => true, 'data' => $effective]);
    }

    public function save(Request $request, int $workspace, string $scope, int $id, TeamSchedulePolicy $policies)
    {
        abort_unless(in_array($scope, ['workspace', 'department', 'team'], true), 404);
        $data = $request->validate([
            'settings' => 'present|array:timezone,working_days,start_work_time,end_work_time,start_break_time,end_break_time,holidays,weekly_hours,unavailable_periods',
            'settings.timezone' => 'sometimes|timezone',
            'settings.working_days' => 'sometimes|array',
            'settings.working_days.*' => 'integer|between:1,7|distinct',
            'settings.start_work_time' => 'sometimes|date_format:H:i',
            'settings.end_work_time' => 'sometimes|date_format:H:i',
            'settings.start_break_time' => 'sometimes|nullable|date_format:H:i',
            'settings.end_break_time' => 'sometimes|nullable|date_format:H:i',
            'settings.holidays' => 'sometimes|array',
            'settings.holidays.*' => 'date_format:Y-m-d|distinct',
            'settings.weekly_hours' => 'sometimes|array|size:7',
            'settings.weekly_hours.*.day' => 'required|integer|between:1,7|distinct',
            'settings.weekly_hours.*.start' => 'present|nullable|date_format:H:i',
            'settings.weekly_hours.*.end' => 'present|nullable|date_format:H:i',
            'settings.weekly_hours.*.break_start' => 'nullable|date_format:H:i',
            'settings.weekly_hours.*.break_end' => 'nullable|date_format:H:i',
            'settings.unavailable_periods' => 'sometimes|array|max:100',
            'settings.unavailable_periods.*' => 'array:date,start,end',
            'settings.unavailable_periods.*.date' => 'required|date_format:Y-m-d',
            'settings.unavailable_periods.*.start' => 'present|nullable|date_format:H:i',
            'settings.unavailable_periods.*.end' => 'present|nullable|date_format:H:i',
        ]);
        $settings = $data['settings'];
        $this->validateWeekly($settings['weekly_hours'] ?? null);
        $this->validateUnavailable($settings['unavailable_periods'] ?? []);
        foreach ([['start_work_time', 'end_work_time'], ['start_break_time', 'end_break_time']] as [$start, $end]) {
            if (array_key_exists($start, $settings) !== array_key_exists($end, $settings)) {
                throw \Illuminate\Validation\ValidationException::withMessages(['settings' => 'Enter both the start and end time for an override.']);
            }
            if (array_key_exists($start, $settings) && (($settings[$start] === null) !== ($settings[$end] === null) || ($settings[$start] !== null && $settings[$start] >= $settings[$end]))) {
                throw \Illuminate\Validation\ValidationException::withMessages(['settings' => 'The end time must be after the start time.']);
            }
        }
        if (isset($settings['start_work_time'], $settings['end_work_time'], $settings['start_break_time'], $settings['end_break_time'])
            && ($settings['start_break_time'] < $settings['start_work_time'] || $settings['end_break_time'] > $settings['end_work_time'])) {
            throw \Illuminate\Validation\ValidationException::withMessages(['settings' => 'The break must fit within working hours.']);
        }
        $actor = (int) $request->user()->id;

        return DB::transaction(function () use ($workspace, $scope, $id, $data, $actor, $policies) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            $department = $this->authorizeScope($actor, $workspace, $scope, $id, true);
            $keys = ['workspace_id' => $workspace, 'department_id' => $scope === 'workspace' ? null : $department, 'team_id' => $scope === 'team' ? $id : null];
            $existing = DB::table('team_schedule_policies')->where($keys)->first();
            $values = ['settings' => json_encode($data['settings'], JSON_THROW_ON_ERROR), 'updated_at' => now()];
            if ($existing) DB::table('team_schedule_policies')->where('id', $existing->id)->update($values);
            else DB::table('team_schedule_policies')->insert($keys + $values + ['created_at' => now()]);
            $policies->resolve($workspace, $department, $scope === 'team' ? $id : null);
            DB::table('workspace_events')->insert([
                'workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'schedule_policy_updated',
                'details' => json_encode(['scope' => $scope, 'scope_id' => $id, 'before' => $existing ? json_decode($existing->settings, true) : null, 'after' => $data['settings']], JSON_THROW_ON_ERROR),
                'created_at' => now(),
            ]);
            return response()->json(['success' => true]);
        });
    }

    public function memberPolicy(Request $request, int $workspace, int $team, int $member, WorkspaceTaskAccess $access, TeamSchedulePolicy $policies)
    {
        $actor = (int) $request->user()->id;
        $scope = $access->team($workspace, $team, $actor);
        abort_unless($scope->can_manage || ($scope->is_member && $actor === $member) || in_array('schedule.manage', $scope->permissions, true) || in_array('tasks.assign', $scope->permissions, true), 403);
        $access->requireEligibleAssignee($workspace, $team, $member);
        $row = DB::table('team_member_schedule_policies')->where('team_id', $team)->where('user_id', $member)->first();
        $effective = $policies->resolve($workspace, $scope->department_id, $team, $member);
        return response()->json(['success' => true, 'data' => ['settings' => $row ? json_decode($row->settings, true, flags: JSON_THROW_ON_ERROR) : [], 'effective' => $effective, 'resolved_timezone' => $effective['settings']['timezone'] ?? config('app.timezone')]]);
    }

    public function saveMemberPolicy(Request $request, int $workspace, int $team, int $member, WorkspaceTaskAccess $access)
    {
        $data = $request->validate([
            'settings' => 'present|array:timezone,weekly_hours,unavailable_periods',
            'settings.timezone' => 'sometimes|timezone',
            'settings.weekly_hours' => 'sometimes|array|size:7',
            'settings.weekly_hours.*.day' => 'required|integer|between:1,7|distinct',
            'settings.weekly_hours.*.start' => 'present|nullable|date_format:H:i',
            'settings.weekly_hours.*.end' => 'present|nullable|date_format:H:i',
            'settings.weekly_hours.*.break_start' => 'nullable|date_format:H:i',
            'settings.weekly_hours.*.break_end' => 'nullable|date_format:H:i',
            'settings.unavailable_periods' => 'sometimes|array|max:100',
            'settings.unavailable_periods.*' => 'array:date,start,end',
            'settings.unavailable_periods.*.date' => 'required|date_format:Y-m-d',
            'settings.unavailable_periods.*.start' => 'present|nullable|date_format:H:i',
            'settings.unavailable_periods.*.end' => 'present|nullable|date_format:H:i',
        ]);
        $this->validateWeekly($data['settings']['weekly_hours'] ?? null);
        $this->validateUnavailable($data['settings']['unavailable_periods'] ?? []);
        $actor = (int) $request->user()->id;
        return DB::transaction(function () use ($workspace, $team, $member, $access, $data, $actor) {
            abort_unless(DB::table('workspaces')->where('id', $workspace)->lockForUpdate()->first(), 404);
            abort_unless($access->team($workspace, $team, $actor)->can_manage || app(\App\Services\WorkspaceRoles::class)->allows($workspace, $team, $actor, 'schedule.manage'), 403);
            $access->requireEligibleAssignee($workspace, $team, $member);
            $keys = ['team_id' => $team, 'user_id' => $member];
            $before = DB::table('team_member_schedule_policies')->where($keys)->value('settings');
            DB::table('team_member_schedule_policies')->updateOrInsert($keys, ['settings' => json_encode($data['settings'], JSON_THROW_ON_ERROR), 'updated_at' => now()]);
            DB::table('workspace_events')->insert(['workspace_id' => $workspace, 'actor_id' => $actor, 'action' => 'member_schedule_updated', 'details' => json_encode(['team_id' => $team, 'member_id' => $member, 'before' => $before ? json_decode($before, true) : null, 'after' => $data['settings']], JSON_THROW_ON_ERROR), 'created_at' => now()]);
            return response()->json(['success' => true]);
        });
    }

    private function validateWeekly(?array $days): void
    {
        foreach ($days ?? [] as $day) {
            $start = $day['start'] ?? null; $end = $day['end'] ?? null;
            $breakStart = $day['break_start'] ?? null; $breakEnd = $day['break_end'] ?? null;
            if (($start === null) !== ($end === null) || ($start !== null && $start >= $end) || (($breakStart === null) !== ($breakEnd === null)) || ($breakStart !== null && ($start === null || $breakStart < $start || $breakEnd > $end || $breakStart >= $breakEnd))) {
                throw \Illuminate\Validation\ValidationException::withMessages(['settings.weekly_hours' => 'Each working day needs a valid time range, and any break must fit inside it.']);
            }
        }
    }

    private function validateUnavailable(array $periods): void
    {
        foreach ($periods as $period) {
            $start = $period['start'] ?? null; $end = $period['end'] ?? null;
            if (($start === null) !== ($end === null) || ($start !== null && $start >= $end)) throw \Illuminate\Validation\ValidationException::withMessages(['settings.unavailable_periods' => 'Enter both times with the end after the start, or leave both blank for a full day off.']);
        }
    }

    private function authorizeScope(int $actor, int $workspace, string $scope, int $id, bool $write): ?int
    {
        $membership = DB::table('workspace_memberships')->where('workspace_id', $workspace)->where('user_id', $actor)->where('status', 'active')->first();
        abort_unless($membership, 404);
        $admin = in_array($membership->role, ['owner', 'admin'], true);
        if ($scope === 'workspace') {
            abort_unless($workspace === $id, 404);
            abort_unless(!$write || $admin || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, $scope, $id, $actor, 'schedule.manage'), 403);
            return null;
        }
        $department = $scope === 'department'
            ? DB::table('departments')->where('workspace_id', $workspace)->where('id', $id)->first()
            : DB::table('departments')->join('teams', 'teams.department_id', '=', 'departments.id')->where('departments.workspace_id', $workspace)->where('teams.id', $id)->first(['departments.*']);
        abort_unless($department, 404);
        $departmentRole = DB::table('department_memberships')->where('department_id', $department->id)->where('user_id', $actor)->value('role');
        $teamRole = $scope === 'team' ? DB::table('team_memberships')->where('team_id', $id)->where('user_id', $actor)->value('role') : null;
        $allowed = $admin || $departmentRole === 'manager' || ($scope === 'team' && ($write ? $teamRole === 'lead' : $teamRole !== null));
        abort_unless($allowed || app(\App\Services\WorkspaceRoles::class)->allowsScope($workspace, $scope, $id, $actor, $write ? 'schedule.manage' : 'tasks.view'), 403);
        return (int) $department->id;
    }
}
