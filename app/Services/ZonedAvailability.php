<?php

namespace App\Services;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

/** Resolve a team's wall-clock availability into UTC intervals without changing stored tasks. */
class ZonedAvailability
{
    /** Allocate actual minutes, excluding occupied UTC intervals from any workspace. */
    public function allocate(array $availability, array $occupied, int $minutes): ?array
    {
        if ($minutes <= 0) return null;
        // Legacy segments can end at :59; round occupancy outward to keep allocations minute-aligned.
        $occupied = array_map(fn ($interval) => ['start' => (int) floor($interval['start'] / 60) * 60, 'end' => (int) ceil($interval['end'] / 60) * 60], $occupied);
        usort($availability, fn ($a, $b) => $a['start'] <=> $b['start']);
        usort($occupied, fn ($a, $b) => $a['start'] <=> $b['start']);
        $remaining = $minutes * 60;
        $result = [];
        foreach ($availability as $window) {
            $cursor = $window['start'];
            foreach ($occupied as $busy) {
                if ($busy['end'] <= $cursor) continue;
                if ($busy['start'] >= $window['end']) break;
                $freeEnd = min($busy['start'], $window['end']);
                if ($freeEnd > $cursor) {
                    $take = min($remaining, $freeEnd - $cursor);
                    $result[] = ['start' => $cursor, 'end' => $cursor + $take];
                    $remaining -= $take;
                    if ($remaining === 0) return $result;
                }
                $cursor = max($cursor, $busy['end']);
                if ($cursor >= $window['end']) break;
            }
            if ($cursor < $window['end']) {
                $take = min($remaining, $window['end'] - $cursor);
                $result[] = ['start' => $cursor, 'end' => $cursor + $take];
                $remaining -= $take;
                if ($remaining === 0) return $result;
            }
        }
        return null;
    }

    /** @return array<int, array{start: int, end: int}> Half-open UTC intervals, in seconds. */
    public function intervals(string $startDate, string $endDate, array $settings, string $timezone): array
    {
        $utc = new DateTimeZone('UTC');
        $zone = new DateTimeZone($timezone);
        $start = DateTimeImmutable::createFromFormat('!Y-m-d', $startDate, $utc);
        $end = DateTimeImmutable::createFromFormat('!Y-m-d', $endDate, $utc);
        if (!$start || !$end || $start->format('Y-m-d') !== $startDate || $end->format('Y-m-d') !== $endDate || $end < $start) {
            throw new InvalidArgumentException('Invalid availability date range.');
        }
        if ($end->getTimestamp() - $start->getTimestamp() > 3660 * 86400) throw new InvalidArgumentException('Availability range is too large.');

        $weekly = null;
        if (array_key_exists('weekly_hours', $settings) && $settings['weekly_hours'] !== null) {
            $weekly = [];
            foreach ($settings['weekly_hours'] as $day) $weekly[(int) $day['day']] = $day;
        }
        $days = array_map('intval', is_array($settings['working_days'] ?? null) ? $settings['working_days'] : explode(',', (string) ($settings['working_days'] ?? '')));
        $holidays = array_fill_keys($settings['holidays'] ?? [], true);
        $unavailable = [];
        foreach ($settings['unavailable_periods'] ?? [] as $period) $unavailable[$period['date']][] = $period;

        // UTC +/- 16 hours covers all IANA offsets, including dates skipped by a transition.
        $from = $start->getTimestamp() - 16 * 3600;
        $until = $end->modify('+1 day')->getTimestamp() + 16 * 3600;
        $intervals = [];
        $open = null;
        for ($instant = $from; $instant < $until; $instant += 60) {
            $local = (new DateTimeImmutable('@'.$instant))->setTimezone($zone);
            $date = $local->format('Y-m-d');
            $clock = $local->format('H:i');
            $weekday = (int) $local->format('N');
            $day = $weekly === null ? (in_array($weekday, $days, true) ? ['start' => $settings['start_work_time'] ?? null, 'end' => $settings['end_work_time'] ?? null, 'break_start' => $settings['start_break_time'] ?? null, 'break_end' => $settings['end_break_time'] ?? null] : null) : ($weekly[$weekday] ?? null);
            $available = $date >= $startDate && $date <= $endDate && !isset($holidays[$date]) && $day
                && !empty($day['start']) && !empty($day['end']) && $clock >= substr($day['start'], 0, 5) && $clock < substr($day['end'], 0, 5);
            if ($available && !empty($day['break_start']) && !empty($day['break_end']) && $clock >= substr($day['break_start'], 0, 5) && $clock < substr($day['break_end'], 0, 5)) $available = false;
            if ($available) foreach ($unavailable[$date] ?? [] as $period) {
                if ((empty($period['start']) && empty($period['end'])) || (!empty($period['start']) && !empty($period['end']) && $clock >= substr($period['start'], 0, 5) && $clock < substr($period['end'], 0, 5))) { $available = false; break; }
            }
            if ($available && $open === null) $open = $instant;
            if (!$available && $open !== null) { $intervals[] = ['start' => $open, 'end' => $instant]; $open = null; }
        }
        if ($open !== null) $intervals[] = ['start' => $open, 'end' => $until];
        return $intervals;
    }
}
