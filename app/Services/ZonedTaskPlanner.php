<?php

namespace App\Services;

use DateTimeImmutable;
use DateTimeZone;
use DomainException;
use Illuminate\Support\Facades\DB;

/** Plan against actual UTC occupancy while preserving legacy application-local segments. */
class ZonedTaskPlanner
{
    public function __construct(private ZonedAvailability $availability, private LocalTimeResolver $resolver) {}

    /** @return array<int, array{start: int, end: int}> */
    public function occupied(int $userId, string $applicationTimezone, ?int $excludeTaskId = null): array
    {
        return array_merge([], ...array_values($this->occupiedByTask($userId, $applicationTimezone, $excludeTaskId)));
    }

    public function occupiedByTask(int $userId, string $applicationTimezone, ?int $excludeTaskId = null): array
    {
        $rows = DB::table('task_segments as s')->join('task as t', 't.id', '=', 's.task_id')
            ->where('t.user_id', $userId)->whereNull('t.deleted_at')
            ->when($excludeTaskId, fn ($query) => $query->where('t.id', '<>', $excludeTaskId))
            ->get(['s.task_id', 's.segment_date', 's.start_time', 's.end_time', 's.allocated_minutes', 's.starts_at_utc', 's.ends_at_utc']);
        $byTask = [];
        foreach ($rows as $row) $byTask[(int) $row->task_id][] = $row;
        foreach ($byTask as $taskId => $segments) $byTask[$taskId] = $this->utcIntervals($segments, $applicationTimezone);
        return $byTask;
    }

    public function utcIntervals(iterable $rows, string $applicationTimezone): array
    {
        $occupied = [];
        foreach ($rows as $row) {
            $row = (array) $row;
            $utcStart = $row['starts_at_utc'] ?? null; $utcEnd = $row['ends_at_utc'] ?? null;
            if (($utcStart === null) !== ($utcEnd === null)) throw new DomainException('An existing schedule has incomplete UTC information.');
            if ($utcStart !== null) {
                $start = (new DateTimeImmutable($utcStart, new DateTimeZone('UTC')))->getTimestamp();
                $end = (new DateTimeImmutable($utcEnd, new DateTimeZone('UTC')))->getTimestamp();
            } else {
                $date = substr($row['segment_date'], 0, 10);
                $startCandidates = $this->resolver->candidates($date, $row['start_time'], $applicationTimezone);
                $endCandidates = $this->resolver->candidates($date, $row['end_time'], $applicationTimezone);
                if (count($startCandidates) !== 1 || count($endCandidates) !== 1) throw new DomainException('An existing schedule has ambiguous local times.');
                $start = $startCandidates[0] + (int) substr($row['start_time'], 6, 2);
                $end = $endCandidates[0] + (int) substr($row['end_time'], 6, 2);
            }
            if ($end <= $start) throw new DomainException('An existing schedule has an invalid time range.');
            if (abs(($end - $start) - (int) $row['allocated_minutes'] * 60) > 1) throw new DomainException('An existing schedule has an ambiguous duration.');
            $occupied[] = ['start' => $start, 'end' => $end];
        }
        return $occupied;
    }

    public function fitsPolicy(array $intervals, array $settings, string $timezone): bool
    {
        if (!$intervals) return true;
        $zone = new DateTimeZone($timezone);
        $start = min(array_column($intervals, 'start'));
        $end = max(array_column($intervals, 'end'));
        $firstDate = (new DateTimeImmutable('@'.$start))->setTimezone($zone)->format('Y-m-d');
        $lastDate = (new DateTimeImmutable('@'.($end - 1)))->setTimezone($zone)->format('Y-m-d');
        $windows = $this->availability->intervals($firstDate, $lastDate, $settings, $timezone);
        foreach ($intervals as $interval) {
            $fits = false;
            foreach ($windows as $window) if ($interval['start'] >= $window['start'] && $interval['end'] <= $window['end']) { $fits = true; break; }
            if (!$fits) return false;
        }
        return true;
    }

    public function overlaps(array $intervals, array $occupied): bool
    {
        foreach ($intervals as $interval) foreach ($occupied as $busy) if ($interval['start'] < $busy['end'] && $interval['end'] > $busy['start']) return true;
        return false;
    }

    public function automatic(int $userId, string $startDate, string $endDate, int $minutes, array $settings, string $timezone, string $applicationTimezone, ?int $excludeTaskId = null, ?int $notBefore = null): ?array
    {
        $windows = $this->availability->intervals($startDate, $endDate, $settings, $timezone);
        if ($notBefore !== null) {
            $windows = array_values(array_filter(array_map(fn ($window) => ['start' => max($window['start'], $notBefore), 'end' => $window['end']], $windows), fn ($window) => $window['start'] < $window['end']));
        }
        return $this->availability->allocate($windows, $this->occupied($userId, $applicationTimezone, $excludeTaskId), $minutes);
    }

    /** Manual endpoints must identify one instant each; the duration is elapsed time. */
    public function manual(int $userId, string $startDate, string $startTime, string $endDate, string $endTime, int $minutes, string $timezone, string $applicationTimezone, ?int $excludeTaskId = null, ?string $startOccurrence = null, ?string $endOccurrence = null): ?array
    {
        $start = $this->resolver->candidates($startDate, $startTime, $timezone);
        $end = $this->resolver->candidates($endDate, $endTime, $timezone);
        foreach (['start' => $startOccurrence, 'end' => $endOccurrence] as $endpoint => $choice) {
            if ($choice !== null && !in_array($choice, ['first', 'second'], true)) return null;
            if (count($$endpoint) === 2 && $choice !== null) $$endpoint = [$$endpoint[$choice === 'first' ? 0 : 1]];
        }
        if (count($start) !== 1 || count($end) !== 1 || $minutes <= 0 || $end[0] - $start[0] < $minutes * 60) return null;
        $finish = $start[0] + $minutes * 60;
        foreach ($this->occupied($userId, $applicationTimezone, $excludeTaskId) as $busy) {
            if ($busy['start'] < $finish && $busy['end'] > $start[0]) return null;
        }
        return [['start' => $start[0], 'end' => $finish]];
    }

    /** Encode UTC intervals in the existing application-local format, with immutable UTC context. */
    public function storageSegments(array $intervals, string $applicationTimezone, string $sourceTimezone): array
    {
        $zone = new DateTimeZone($applicationTimezone);
        new DateTimeZone($sourceTimezone);
        $utc = new DateTimeZone('UTC');
        $segments = [];
        $sequence = [];
        $lastEnd = null;
        foreach ($intervals as $interval) {
            $start = (int) $interval['start']; $end = (int) $interval['end'];
            if ($end <= $start || $start % 60 !== 0 || $end % 60 !== 0 || ($lastEnd !== null && $start < $lastEnd)) throw new DomainException('UTC intervals must be ordered, minute-aligned and non-overlapping.');
            $open = null;
            for ($instant = $start; $instant < $end; $instant += 60) {
                $local = (new DateTimeImmutable('@'.$instant))->setTimezone($zone);
                $next = (new DateTimeImmutable('@'.($instant + 60)))->setTimezone($zone);
                $wall = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $local->format('Y-m-d H:i'), $utc);
                $nextWall = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $next->format('Y-m-d H:i'), $utc);
                if ($local->format('s') !== '00' || $next->format('s') !== '00' || !$wall || !$nextWall || $nextWall->getTimestamp() - $wall->getTimestamp() !== 60 || count($this->resolver->candidates($local->format('Y-m-d'), $local->format('H:i'), $applicationTimezone)) !== 1 || count($this->resolver->candidates($next->format('Y-m-d'), $next->format('H:i'), $applicationTimezone)) !== 1) {
                    throw new DomainException('This schedule cannot be represented safely in the application timezone.');
                }
                if ($open === null) {
                    $date = $local->format('Y-m-d');
                    $sequence[$date] = ($sequence[$date] ?? 0) + 1;
                    $open = ['segment_date' => $date, 'start_time' => $local->format('H:i:s'), 'end_time' => null, 'allocated_minutes' => 0, 'sequence' => $sequence[$date], 'starts_at_utc' => gmdate('Y-m-d H:i:s', $instant), 'ends_at_utc' => null, 'source_timezone' => $sourceTimezone];
                }
                $open['allocated_minutes']++;
                $open['ends_at_utc'] = gmdate('Y-m-d H:i:s', $instant + 60);
                $dayChanged = $next->format('Y-m-d') !== $open['segment_date'];
                $open['end_time'] = $dayChanged ? '23:59:59' : $next->format('H:i:s');
                if ($dayChanged || $instant + 60 === $end) { $segments[] = $open; $open = null; }
            }
            $lastEnd = $end;
        }
        return $segments;
    }

    /** Add display values without changing the canonical fields used by existing APIs. */
    public function displaySegments(iterable $segments, string $timezone): array
    {
        $zone = new DateTimeZone($timezone);
        $utc = new DateTimeZone('UTC');
        $result = [];
        foreach ($segments as $segment) {
            $values = is_array($segment) ? $segment : (array) $segment;
            if (!empty($values['starts_at_utc']) && !empty($values['ends_at_utc'])) {
                $start = (new DateTimeImmutable($values['starts_at_utc'], $utc))->setTimezone($zone);
                $end = (new DateTimeImmutable($values['ends_at_utc'], $utc))->setTimezone($zone);
                $values += ['display_start_date' => $start->format('Y-m-d'), 'display_start_time' => $start->format('H:i:s'), 'display_end_date' => $end->format('Y-m-d'), 'display_end_time' => $end->format('H:i:s'), 'display_start_offset' => $start->format('P'), 'display_end_offset' => $end->format('P')];
            }
            $result[] = $values;
        }
        return $result;
    }
}
