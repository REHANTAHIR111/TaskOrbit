<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

class TeamSchedulePolicy
{
    /** Resolve each field from workspace, department, and then team policy. */
    public function resolve(int $workspace, ?int $department, ?int $team, ?int $member = null): array
    {
        $rows = DB::table('team_schedule_policies')->where('workspace_id', $workspace)
            ->where(function ($query) use ($department, $team) {
                $query->whereNull('department_id')->whereNull('team_id')
                    ->orWhere(fn ($q) => $q->where('department_id', $department)->whereNull('team_id'))
                    ->orWhere(fn ($q) => $q->where('department_id', $department)->where('team_id', $team));
            })->get();
        $effective = [];
        $sources = [];
        $unavailableSources = [];
        $recordUnavailable = function (array $periods, string $scope) use (&$effective, &$sources, &$unavailableSources): void {
            $effective['unavailable_periods'] = array_values(array_unique(array_merge($effective['unavailable_periods'] ?? [], $periods), SORT_REGULAR));
            if ($periods || !isset($sources['unavailable_periods'])) $sources['unavailable_periods'] = $scope;
            foreach ($periods as $period) {
                $key = json_encode([$period['date'], $period['start'] ?? null, $period['end'] ?? null], JSON_THROW_ON_ERROR);
                if (!isset($unavailableSources[$key])) $unavailableSources[$key] = ['date' => $period['date'], 'start' => $period['start'] ?? null, 'end' => $period['end'] ?? null, 'sources' => []];
                if (!in_array($scope, $unavailableSources[$key]['sources'], true)) $unavailableSources[$key]['sources'][] = $scope;
            }
        };
        foreach (['workspace', 'department', 'team'] as $scope) {
            $row = $rows->first(fn ($item) => match ($scope) {
                'workspace' => $item->department_id === null && $item->team_id === null,
                'department' => $item->department_id !== null && $item->team_id === null,
                'team' => $item->team_id !== null,
            });
            if (!$row) continue;
            $values = json_decode($row->settings, true, flags: JSON_THROW_ON_ERROR);
            foreach ($values as $key => $value) {
                if ($key === 'unavailable_periods') {
                    $recordUnavailable($value, $scope);
                    continue;
                }
                $effective[$key] = $value;
                $sources[$key] = $scope;
            }
            $dailyKeys = ['working_days', 'start_work_time', 'end_work_time', 'start_break_time', 'end_break_time'];
            if (!array_key_exists('weekly_hours', $values) && isset($effective['weekly_hours']) && array_intersect($dailyKeys, array_keys($values))) {
                $effective['weekly_hours'] = $this->applyDailyOverrides($effective['weekly_hours'], $values);
                $sources['weekly_hours'] = 'mixed';
            }
        }
        if ($member !== null && Schema::hasTable('team_member_schedule_policies')) {
            $row = DB::table('team_member_schedule_policies')->where('team_id', $team)->where('user_id', $member)->first();
            if ($row) {
                $values = json_decode($row->settings, true, flags: JSON_THROW_ON_ERROR);
                foreach ($values as $key => $value) {
                    if ($key === 'unavailable_periods') {
                        $recordUnavailable($value, 'member');
                        continue;
                    }
                    $effective[$key] = $value;
                    $sources[$key] = 'member';
                }
                $dailyKeys = ['working_days', 'start_work_time', 'end_work_time', 'start_break_time', 'end_break_time'];
                if (!array_key_exists('weekly_hours', $values) && isset($effective['weekly_hours']) && array_intersect($dailyKeys, array_keys($values))) {
                    $effective['weekly_hours'] = $this->applyDailyOverrides($effective['weekly_hours'], $values);
                    $sources['weekly_hours'] = 'mixed';
                }
            }
        }
        if ($member !== null) {
            $absence = AccountAbsence::periods($member);
            if ($absence) $recordUnavailable($absence, 'member');
        }
        return ['settings' => $effective, 'sources' => $sources, 'unavailable_period_sources' => array_values($unavailableSources)];
    }

    /** Apply a more-specific common-hours override to an inherited per-day schedule. */
    private function applyDailyOverrides(array $weekly, array $override): array
    {
        $active = array_values(array_filter($weekly, fn ($day) => ($day['start'] ?? null) !== null && ($day['end'] ?? null) !== null));
        $hours = array_values(array_unique(array_map(fn ($day) => json_encode([$day['start'], $day['end']], JSON_THROW_ON_ERROR), $active)));
        $breaks = array_values(array_unique(array_map(fn ($day) => json_encode([$day['break_start'] ?? null, $day['break_end'] ?? null], JSON_THROW_ON_ERROR), $active)));
        $selected = array_key_exists('working_days', $override) ? array_map('intval', $override['working_days']) : null;
        foreach ($weekly as &$day) {
            if ($selected !== null && !in_array((int) $day['day'], $selected, true)) {
                $day['start'] = $day['end'] = $day['break_start'] = $day['break_end'] = null;
                continue;
            }
            if (($day['start'] ?? null) === null && $selected !== null) {
                if (isset($override['start_work_time'], $override['end_work_time'])) $base = [$override['start_work_time'], $override['end_work_time']];
                elseif (count($hours) === 1) $base = json_decode($hours[0], true, flags: JSON_THROW_ON_ERROR);
                else throw \Illuminate\Validation\ValidationException::withMessages(['settings.working_days' => 'Set explicit hours or a weekly schedule before enabling a day with different inherited hours.']);
                if (array_key_exists('start_break_time', $override)) $baseBreak = [$override['start_break_time'], $override['end_break_time']];
                elseif (count($breaks) === 1) $baseBreak = json_decode($breaks[0], true, flags: JSON_THROW_ON_ERROR);
                else throw \Illuminate\Validation\ValidationException::withMessages(['settings.working_days' => 'Set explicit break times or a weekly schedule before enabling this day.']);
                [$day['start'], $day['end']] = $base;
                [$day['break_start'], $day['break_end']] = $baseBreak;
            }
            if (($day['start'] ?? null) === null) continue;
            if (array_key_exists('start_work_time', $override)) { $day['start'] = $override['start_work_time']; $day['end'] = $override['end_work_time']; }
            if (array_key_exists('start_break_time', $override)) { $day['break_start'] = $override['start_break_time']; $day['break_end'] = $override['end_break_time']; }
            $start = $day['start']; $end = $day['end']; $breakStart = $day['break_start'] ?? null; $breakEnd = $day['break_end'] ?? null;
            if ($start === null || $end === null || $start >= $end || (($breakStart === null) !== ($breakEnd === null)) || ($breakStart !== null && ($breakStart < $start || $breakEnd > $end || $breakStart >= $breakEnd))) throw \Illuminate\Validation\ValidationException::withMessages(['settings' => 'The override must fit each inherited working day and break.']);
        }
        unset($day);
        return $weekly;
    }
}
