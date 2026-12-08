<?php

require __DIR__.'/../../vendor/autoload.php';

use App\Services\ZonedAvailability;

$service = new ZonedAvailability();
$settings = ['working_days' => [7], 'start_work_time' => '01:00', 'end_work_time' => '04:00'];
$duration = fn ($intervals) => array_sum(array_map(fn ($interval) => $interval['end'] - $interval['start'], $intervals));
$spring = $service->intervals('2030-03-10', '2030-03-10', $settings, 'America/New_York');
if ($duration($spring) !== 7200) throw new RuntimeException('Spring transition did not skip the missing hour.');
$busy = [['start' => strtotime('2030-03-10 07:00:00 UTC'), 'end' => strtotime('2030-03-10 07:30:00 UTC')]];
$allocated = $service->allocate($spring, $busy, 90);
if (!$allocated || count($allocated) !== 2 || $duration($allocated) !== 5400 || $allocated[0]['end'] > $busy[0]['start'] || $allocated[1]['start'] < $busy[0]['end']) throw new RuntimeException('UTC allocation did not avoid occupied time across a DST boundary.');
if ($service->allocate($spring, $busy, 91) !== null) throw new RuntimeException('Allocation exceeded available UTC capacity.');
$partialBusy = [['start' => strtotime('2030-03-10 07:00:30 UTC'), 'end' => strtotime('2030-03-10 07:29:59 UTC')]];
$rounded = $service->allocate($spring, $partialBusy, 90);
if (!$rounded || $rounded[0]['end'] !== strtotime('2030-03-10 07:00:00 UTC') || $rounded[1]['start'] !== strtotime('2030-03-10 07:30:00 UTC')) throw new RuntimeException('Fractional-minute occupancy was not conservatively rounded.');
$fall = $service->intervals('2030-11-03', '2030-11-03', $settings, 'America/New_York');
if ($duration($fall) !== 14400) throw new RuntimeException('Autumn transition did not include the repeated hour.');
$settings['start_break_time'] = '01:15'; $settings['end_break_time'] = '01:45';
$fallBreak = $service->intervals('2030-11-03', '2030-11-03', $settings, 'America/New_York');
if ($duration($fallBreak) !== 10800) throw new RuntimeException('Break was not excluded from both repeated hours.');
$settings = ['working_days' => [1], 'start_work_time' => '09:00', 'end_work_time' => '12:00', 'unavailable_periods' => [['date' => '2030-03-11', 'start' => '10:00', 'end' => '11:00']]];
$nepal = $service->intervals('2030-03-11', '2030-03-11', $settings, 'Asia/Kathmandu');
if ($duration($nepal) !== 7200 || gmdate('Y-m-d H:i', $nepal[0]['start']) !== '2030-03-11 03:15' || count($nepal) !== 2) throw new RuntimeException('Offset or dated exception was not applied.');
$settings['holidays'] = ['2030-03-11'];
if ($service->intervals('2030-03-11', '2030-03-11', $settings, 'Asia/Kathmandu') !== []) throw new RuntimeException('Holiday remained available.');
$skip = ['working_days' => [5], 'start_work_time' => '09:00', 'end_work_time' => '17:00'];
if ($service->intervals('2011-12-30', '2011-12-30', $skip, 'Pacific/Apia') !== []) throw new RuntimeException('Skipped civil date remained available.');
echo "PASS: UTC availability handles DST gaps/folds, repeated-hour breaks, fractional offsets, exceptions, holidays and skipped dates.\n";
