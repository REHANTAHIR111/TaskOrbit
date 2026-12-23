<?php

namespace App\Services;

/** Interval arithmetic for capacity reports. All endpoints are UTC seconds and half-open. */
class WorkloadIntervals
{
    public function union(array $intervals): array
    {
        $intervals = array_values(array_filter($intervals, fn ($item) => $item['end'] > $item['start']));
        usort($intervals, fn ($a, $b) => $a['start'] <=> $b['start']);
        $result = [];
        foreach ($intervals as $interval) {
            $last = count($result) - 1;
            if ($last >= 0 && $interval['start'] <= $result[$last]['end']) {
                $result[$last]['end'] = max($result[$last]['end'], $interval['end']);
            } else {
                $result[] = ['start' => $interval['start'], 'end' => $interval['end']];
            }
        }
        return $result;
    }

    /** Occupancy is clipped to working windows and counted only once. */
    public function summarize(array $availability, array $occupied): array
    {
        $windows = $this->union($availability);
        $busy = $this->union($occupied);
        $availableSeconds = 0;
        $occupiedSeconds = 0;
        foreach ($windows as $window) {
            $availableSeconds += $window['end'] - $window['start'];
            foreach ($busy as $interval) {
                if ($interval['end'] <= $window['start']) continue;
                if ($interval['start'] >= $window['end']) break;
                $occupiedSeconds += max(0, min($window['end'], $interval['end']) - max($window['start'], $interval['start']));
            }
        }
        return [
            'available_minutes' => $availableSeconds / 60,
            'occupied_minutes' => $occupiedSeconds / 60,
            'remaining_minutes' => ($availableSeconds - $occupiedSeconds) / 60,
            'utilization_percent' => $availableSeconds ? round($occupiedSeconds * 100 / $availableSeconds, 1) : null,
        ];
    }
}
