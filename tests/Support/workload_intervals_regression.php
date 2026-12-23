<?php

require __DIR__.'/../../vendor/autoload.php';

$calculator = new App\Services\WorkloadIntervals();
$cases = [
    ['name' => 'overlapping intervals and clipped occupancy', 'windows' => [['start' => 0, 'end' => 3600]], 'busy' => [['start' => -600, 'end' => 1800], ['start' => 1200, 'end' => 2400]], 'available' => 60, 'occupied' => 40, 'remaining' => 20, 'utilization' => 66.7],
    ['name' => 'overlapping working windows and break', 'windows' => [['start' => 0, 'end' => 3600], ['start' => 1800, 'end' => 5400], ['start' => 6000, 'end' => 6600]], 'busy' => [['start' => 3000, 'end' => 6300]], 'available' => 100, 'occupied' => 45, 'remaining' => 55, 'utilization' => 45.0],
    ['name' => 'no working time', 'windows' => [], 'busy' => [['start' => 0, 'end' => 3600]], 'available' => 0, 'occupied' => 0, 'remaining' => 0, 'utilization' => null],
];
foreach ($cases as $case) {
    $actual = $calculator->summarize($case['windows'], $case['busy']);
    foreach (['available_minutes' => 'available', 'occupied_minutes' => 'occupied', 'remaining_minutes' => 'remaining', 'utilization_percent' => 'utilization'] as $key => $expected) {
        if ($actual[$key] != $case[$expected] || (($actual[$key] === null) !== ($case[$expected] === null))) throw new RuntimeException($case['name'].' failed: '.$key);
    }
}
$availability = new App\Services\ZonedAvailability();
$policy = ['weekly_hours' => [['day' => 7, 'start' => '01:00', 'end' => '04:00', 'break_start' => null, 'break_end' => null]]];
$dst = $calculator->summarize($availability->intervals('2026-03-08', '2026-03-08', $policy, 'America/New_York'), []);
if ($dst['available_minutes'] != 120) throw new RuntimeException('Spring daylight-saving capacity must count elapsed minutes.');
$fallPolicy = ['weekly_hours' => [['day' => 7, 'start' => '00:00', 'end' => '03:00', 'break_start' => null, 'break_end' => null]]];
$fall = $calculator->summarize($availability->intervals('2026-11-01', '2026-11-01', $fallPolicy, 'America/New_York'), []);
if ($fall['available_minutes'] != 240) throw new RuntimeException('Fall daylight-saving capacity must include both repeated hours.');
echo 'PASS: '.(count($cases) + 2)." capacity interval cases\n";
