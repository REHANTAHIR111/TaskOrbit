<?php

// Uses SQLite :memory: only; does not read or modify the configured application database.
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';

use App\Services\ZonedTaskPlanner;
use Illuminate\Support\Facades\DB;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void { fwrite(STDERR, $exception->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'logging.default' => 'null']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Refusing to use a persistent database.');
foreach (['2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php', '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php', '2026_11_23_000000_create_task_segments_table.php'] as $file) (require __DIR__.'/../../database/migrations/'.$file)->up();
DB::table('users')->insert(['id' => 1, 'first_name' => 'Test', 'last_name' => 'User', 'password' => 'unused']);
DB::table('task')->insert(['id' => 1, 'user_id' => 1, 'task_name' => 'Existing personal task']);
DB::table('task_segments')->insert(['task_id' => 1, 'segment_date' => '2030-03-10', 'start_time' => '12:00:00', 'end_time' => '12:30:00', 'allocated_minutes' => 30, 'sequence' => 1]);
$before = DB::table('task_segments')->get(['id', 'task_id', 'segment_date', 'start_time', 'end_time', 'allocated_minutes', 'sequence'])->toJson();
(require __DIR__.'/../../database/migrations/2026_12_08_000000_add_utc_context_to_task_segments.php')->up();
if (DB::table('task_segments')->get(['id', 'task_id', 'segment_date', 'start_time', 'end_time', 'allocated_minutes', 'sequence'])->toJson() !== $before) throw new RuntimeException('UTC migration changed a historical schedule.');
DB::table('task')->insert(['id' => 2, 'user_id' => 1, 'task_name' => 'Existing team task']);
DB::table('task_segments')->insert(['task_id' => 2, 'segment_date' => '2030-03-10', 'start_time' => '12:30:00', 'end_time' => '13:00:00', 'allocated_minutes' => 30, 'sequence' => 1, 'starts_at_utc' => '2030-03-10 07:30:00', 'ends_at_utc' => '2030-03-10 08:00:00', 'source_timezone' => 'America/New_York']);
$planner = app(ZonedTaskPlanner::class);
$settings = ['working_days' => [7], 'start_work_time' => '01:00', 'end_work_time' => '04:00'];
$automatic = $planner->automatic(1, '2030-03-10', '2030-03-10', 60, $settings, 'America/New_York', 'Asia/Karachi');
if (!$automatic || count($automatic) !== 1 || gmdate('H:i', $automatic[0]['start']) !== '06:00' || gmdate('H:i', $automatic[0]['end']) !== '07:00') throw new RuntimeException('Cross-timezone allocation failed to avoid personal and team occupancy.');
if ($planner->automatic(1, '2030-03-10', '2030-03-10', 61, $settings, 'America/New_York', 'Asia/Karachi') !== null) throw new RuntimeException('Cross-timezone allocation exceeded real capacity.');
if (!$planner->manual(1, '2030-03-10', '01:00', '2030-03-10', '03:00', 60, 'America/New_York', 'Asia/Karachi')) throw new RuntimeException('Manual task across a DST gap lost elapsed time.');
if ($planner->manual(1, '2030-03-10', '01:30', '2030-03-10', '03:30', 60, 'America/New_York', 'Asia/Karachi') !== null) throw new RuntimeException('Manual cross-timezone collision was not detected.');
if ($planner->manual(1, '2030-11-03', '01:30', '2030-11-03', '02:30', 60, 'America/New_York', 'Asia/Karachi') !== null) throw new RuntimeException('Ambiguous manual start time was accepted.');
$first = $planner->manual(1, '2030-11-03', '01:30', '2030-11-03', '02:30', 60, 'America/New_York', 'Asia/Karachi', null, 'first');
$second = $planner->manual(1, '2030-11-03', '01:30', '2030-11-03', '02:30', 60, 'America/New_York', 'Asia/Karachi', null, 'second');
if (!$first || !$second || $second[0]['start'] - $first[0]['start'] !== 3600) throw new RuntimeException('Explicit repeated-hour selection did not select distinct instants.');
if ($planner->manual(1, '2030-03-10', '02:30', '2030-03-10', '04:00', 30, 'America/New_York', 'Asia/Karachi', null, 'first') !== null) throw new RuntimeException('Occurrence choice bypassed nonexistent local time.');
if ($planner->manual(1, '2030-11-03', '01:30', '2030-11-03', '02:30', 60, 'America/New_York', 'Asia/Karachi', null, 'invalid') !== null) throw new RuntimeException('Invalid occurrence was accepted.');
$fall = $planner->manual(1, '2030-11-03', '00:30', '2030-11-03', '02:30', 180, 'America/New_York', 'Asia/Karachi');
if (!$fall || $fall[0]['end'] - $fall[0]['start'] !== 10800) throw new RuntimeException('Repeated-hour elapsed time was not preserved.');
$fallStored = $planner->storageSegments($fall, 'Asia/Karachi', 'America/New_York');
if (array_sum(array_column($fallStored, 'allocated_minutes')) !== 180 || $fallStored[0]['starts_at_utc'] !== '2030-11-03 04:30:00' || end($fallStored)['ends_at_utc'] !== '2030-11-03 07:30:00') throw new RuntimeException('Repeated-hour UTC context was not encoded correctly.');
$fallPolicy = ['working_days' => [7], 'start_work_time' => '00:00', 'end_work_time' => '04:00'];
if (!$planner->fitsPolicy($fall, $fallPolicy, 'America/New_York')) throw new RuntimeException('Repeated-hour task did not fit continuous local working hours.');
$fallPolicy['start_break_time'] = '01:00'; $fallPolicy['end_break_time'] = '01:30';
if ($planner->fitsPolicy($fall, $fallPolicy, 'America/New_York')) throw new RuntimeException('Repeated-hour task incorrectly fit through a break.');
if (!$planner->overlaps($fall, [['start' => $fall[0]['end'] - 60, 'end' => $fall[0]['end'] + 60]]) || $planner->overlaps($fall, [['start' => $fall[0]['end'], 'end' => $fall[0]['end'] + 60]])) throw new RuntimeException('UTC overlap boundary handling failed.');
$encoded = $planner->storageSegments([['start' => strtotime('2030-03-10 18:30 UTC'), 'end' => strtotime('2030-03-10 19:30 UTC')]], 'Asia/Karachi', 'America/New_York');
if (count($encoded) !== 2 || $encoded[0]['segment_date'] !== '2030-03-10' || $encoded[0]['end_time'] !== '23:59:59' || $encoded[1]['segment_date'] !== '2030-03-11' || $encoded[1]['end_time'] !== '00:30:00' || array_sum(array_column($encoded, 'allocated_minutes')) !== 60 || $encoded[1]['starts_at_utc'] !== '2030-03-10 19:00:00') throw new RuntimeException('UTC intervals were not encoded correctly across application-local midnight.');
try { $planner->storageSegments([['start' => strtotime('2030-11-03 05:30 UTC'), 'end' => strtotime('2030-11-03 06:30 UTC')]], 'America/New_York', 'America/New_York'); throw new RuntimeException('Ambiguous application-local interval was encoded.'); }
catch (DomainException $exception) { if (!str_contains($exception->getMessage(), 'cannot be represented')) throw $exception; }
DB::table('task')->insert(['id' => 3, 'user_id' => 1, 'task_name' => 'Midnight task']);
foreach ($encoded as $segment) DB::table('task_segments')->insert(['task_id' => 3] + $segment);
if (count($planner->occupied(1, 'Asia/Karachi')) !== 4) throw new RuntimeException('Encoded UTC segments were not readable as occupancy.');
DB::table('task_segments')->where('task_id', 2)->update(['ends_at_utc' => null]);
try { $planner->occupied(1, 'Asia/Karachi'); throw new RuntimeException('Incomplete UTC information was accepted.'); }
catch (DomainException $exception) { if (!str_contains($exception->getMessage(), 'incomplete')) throw $exception; }
echo "PASS: UTC planning respects legacy and UTC occupancy, DST, ambiguous times, and preserves historical schedules (SQLite :memory:).\n";
