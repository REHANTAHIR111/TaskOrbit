<?php

// This regression creates tables only in SQLite memory, never in the project database.
require __DIR__.'/../../vendor/autoload.php';

use App\Services\TeamSchedulePolicy;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void { fwrite(STDERR, $exception->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') throw new RuntimeException('Persistent database is not allowed.');
Schema::create('team_schedule_policies', function (Blueprint $table) {
    $table->id();
    $table->integer('workspace_id');
    $table->integer('department_id')->nullable();
    $table->integer('team_id')->nullable();
    $table->text('settings');
});
foreach ([
    ['workspace_id' => 1, 'department_id' => null, 'team_id' => null, 'settings' => json_encode(['timezone' => 'Asia/Karachi', 'working_days' => [1, 2], 'break' => ['start' => '13:00', 'end' => '14:00']])],
    ['workspace_id' => 1, 'department_id' => 2, 'team_id' => null, 'settings' => json_encode(['working_days' => [3, 4]])],
    ['workspace_id' => 1, 'department_id' => 2, 'team_id' => 3, 'settings' => json_encode(['break' => null])],
    ['workspace_id' => 2, 'department_id' => null, 'team_id' => null, 'settings' => json_encode(['timezone' => 'UTC'])],
] as $row) DB::table('team_schedule_policies')->insert($row);
$result = (new TeamSchedulePolicy())->resolve(1, 2, 3);
if ($result['settings'] !== ['timezone' => 'Asia/Karachi', 'working_days' => [3, 4], 'break' => null]) throw new RuntimeException('Policy precedence failed.');
if ($result['sources'] !== ['timezone' => 'workspace', 'working_days' => 'department', 'break' => 'team']) throw new RuntimeException('Policy sources failed.');
Schema::create('team_member_schedule_policies', function (Blueprint $table) {
    $table->id(); $table->integer('team_id'); $table->integer('user_id'); $table->text('settings');
});
$weekly = [['day' => 1, 'start' => '09:00', 'end' => '18:00', 'break_start' => '13:00', 'break_end' => '14:00'], ['day' => 5, 'start' => '09:00', 'end' => '14:00', 'break_start' => null, 'break_end' => null]];
DB::table('team_schedule_policies')->where('team_id', 3)->update(['settings' => json_encode(['weekly_hours' => $weekly])]);
DB::table('team_member_schedule_policies')->insert(['team_id' => 3, 'user_id' => 9, 'settings' => json_encode(['start_work_time' => '10:00', 'end_work_time' => '16:00', 'start_break_time' => null, 'end_break_time' => null])]);
$result = (new TeamSchedulePolicy())->resolve(1, 2, 3, 9);
foreach ($result['settings']['weekly_hours'] as $day) {
    if ($day['start'] !== '10:00' || $day['end'] !== '16:00' || $day['break_start'] !== null || $day['break_end'] !== null) throw new RuntimeException('Member common-hours overrides were ignored by the inherited weekly schedule.');
}
if ($result['sources']['weekly_hours'] !== 'mixed') throw new RuntimeException('Member mixed weekly-hours source was lost.');
if ((new TeamSchedulePolicy())->resolve(1, 2, 3)['settings']['weekly_hours'] !== $weekly) throw new RuntimeException('Member override changed the team schedule.');
DB::table('team_member_schedule_policies')->where('user_id', 9)->update(['settings' => json_encode(['working_days' => [1]])]);
$result = (new TeamSchedulePolicy())->resolve(1, 2, 3, 9);
if ($result['settings']['weekly_hours'][0]['start'] !== '09:00' || $result['settings']['weekly_hours'][1]['start'] !== null) throw new RuntimeException('Member working-day override was ignored.');
echo "PASS: workspace, department, team and member schedule precedence, common-hour overrides and isolation (SQLite :memory:).\n";
