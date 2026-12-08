<?php

namespace App\Services;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;

class LocalTimeResolver
{
    /** Return all UTC instants matching a local minute; gaps have none, folds have two. */
    public function candidates(string $date, string $time, string $timezone): array
    {
        $zone = new DateTimeZone($timezone);
        $input = $date.' '.substr($time, 0, 5);
        $wall = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $input, new DateTimeZone('UTC'));
        if (!$wall || $wall->format('Y-m-d H:i') !== $input) throw new InvalidArgumentException('Invalid local date or time.');
        $wallTimestamp = $wall->getTimestamp();
        $transitions = $zone->getTransitions($wallTimestamp - 172800, $wallTimestamp + 172800);
        $offsets = $transitions === false ? [$zone->getOffset($wall)] : array_unique(array_column($transitions, 'offset'));
        $matches = [];
        foreach ($offsets as $offset) {
            $timestamp = $wallTimestamp - $offset;
            $instant = (new DateTimeImmutable('@'.$timestamp))->setTimezone($zone);
            if ($instant->format('Y-m-d H:i') === $input) $matches[$timestamp] = $timestamp;
        }
        sort($matches);
        return array_values($matches);
    }

    /** The legacy segment model can only represent ranges with a constant UTC offset. */
    public function canRepresentRange(string $startDate, string $startTime, string $endDate, string $endTime, string $timezone): bool
    {
        $start = $this->candidates($startDate, $startTime, $timezone);
        $end = $this->candidates($endDate, $endTime, $timezone);
        if (count($start) !== 1 || count($end) !== 1 || $end[0] <= $start[0]) return false;
        $transitions = (new DateTimeZone($timezone))->getTransitions($start[0], $end[0]);
        if ($transitions !== false && count($transitions) > 1) return false;
        $utc = new DateTimeZone('UTC');
        $wallStart = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $startDate.' '.substr($startTime, 0, 5), $utc);
        $wallEnd = DateTimeImmutable::createFromFormat('!Y-m-d H:i', $endDate.' '.substr($endTime, 0, 5), $utc);
        return $wallStart && $wallEnd && $end[0] - $start[0] === $wallEnd->getTimestamp() - $wallStart->getTimestamp();
    }
}
