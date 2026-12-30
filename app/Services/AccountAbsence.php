<?php

namespace App\Services;

use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

class AccountAbsence
{
    public static function ranges(object $user): array
    {
        if (empty($user->away_start) || empty($user->away_end)) return [];
        return [['start' => $user->away_start, 'end' => $user->away_end], ...json_decode($user->away_extra ?? '[]', true, flags: JSON_THROW_ON_ERROR)];
    }

    public static function paused(int $user): bool
    {
        $record = DB::table('users')->where('id', $user)->first(['away_start', 'away_end', 'away_extra', 'away_pause_timezone']);
        if (!$record?->away_pause_timezone) return false;
        $today = now($record->away_pause_timezone)->toDateString();
        foreach (self::ranges($record) as $range) {
            if ($range['start'] <= $today && $today <= $range['end']) return true;
        }
        return false;
    }

    public static function periods(int $user): array
    {
        $record = DB::table('users')->where('id', $user)->first(['away_start', 'away_end', 'away_extra']);
        if (!$record) return [];
        $days = [];
        foreach (self::ranges($record) as $range) {
            for ($date = CarbonImmutable::parse($range['start']); $date->toDateString() <= $range['end']; $date = $date->addDay()) {
                $days[] = ['date' => $date->toDateString(), 'start' => null, 'end' => null];
            }
        }
        return $days;
    }
}
