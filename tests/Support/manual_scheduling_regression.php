<?php

// Uses SQLite :memory: only. Never connects to the configured application database.
require __DIR__.'/../../vendor/autoload.php';

use App\Http\Controllers\Api\TaskController;
use App\Models\SlotSetting;
use App\Models\Task;
use Carbon\Carbon;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $exception): void {
    fwrite(STDERR, $exception->getMessage()."\n");
    exit(1);
});
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:', 'cache.default' => 'array']);
DB::purge('sqlite');
if (DB::connection()->getDatabaseName() !== ':memory:') {
    throw new RuntimeException('Refusing to test against a persistent database.');
}
foreach ([
    '2014_10_12_000000_create_users_table.php',
    '2026_06_17_132859_create_task_table.php',
    '2026_06_27_130934_create_slot_setting_table.php',
    '2026_06_27_130953_create_holiday_table.php',
    '2026_11_23_000000_create_task_segments_table.php',
    '2026_12_03_000001_add_task_completion_and_activity_history.php',
    '2026_12_03_000002_add_task_due_date.php',
] as $migration) {
    (require __DIR__.'/../../database/migrations/'.$migration)->up();
}
DB::table('users')->insert(['id' => 7, 'first_name' => 'Manual', 'last_name' => 'Test', 'email' => 'qa@example.test', 'password' => 'unused-test-password']);
auth()->loginUsingId(7);
Carbon::setTestNow('2030-01-07 08:00:00');
$controller = new TaskController;
$checks = 0;
function checkManual(bool $condition, string $message): void
{
    global $checks;
    if (!$condition) throw new RuntimeException('FAIL: '.$message);
    $checks++;
}
function payload(array $changes = []): array
{
    return array_replace([
        'user_id' => 7, 'task_name' => 'Manual test', 'description' => '', 'hour' => 1,
        'start_date' => '2030-01-08', 'end_date' => '2030-01-08',
        'start_time' => '21:10', 'end_time' => '22:10', 'status' => '1', 'schedule_mode' => 'manual',
    ], $changes);
}
function createManual(TaskController $controller, array $data)
{
    return $controller->store(Request::create('/api/task', 'POST', $data));
}

$response = createManual($controller, payload());
checkManual($response->getStatusCode() === 201, 'Manual create works without working hours');
$first = Task::first();
checkManual($first->start_time === '21:10:00' && $first->end_time === '22:10:00', 'Manual times saved unchanged');

$setting = SlotSetting::create(['user_id' => 7, 'working_days' => '1', 'start_work_time' => '09:00', 'end_work_time' => '17:00', 'start_break_time' => '13:00', 'end_break_time' => null, 'status' => 1]);
DB::table('holiday')->insert(['setting_id' => $setting->id, 'holiday_name' => 'Unavailable', 'holiday_date' => '2030-01-09']);
$response = createManual($controller, payload(['start_date' => '2030-01-09', 'end_date' => '2030-01-09']));
checkManual($response->getStatusCode() === 201, 'Explicit manual ignores working days, holidays and invalid break settings');
$other = Task::orderByDesc('id')->first();
$setting->update(['status' => 0]);
checkManual(createManual($controller, payload(['start_date' => '2030-01-10', 'end_date' => '2030-01-10']))->getStatusCode() === 201, 'Inactive settings do not restrict manual create');

$beforeOthers = Task::where('id', '<>', $first->id)->with('segments')->get()->toJson();
$setting->delete();
$edit = payload(['task_name' => 'Edited manually', 'start_date' => '2030-01-12', 'end_date' => '2030-01-12', 'start_time' => '22:00', 'end_time' => '23:00', 'auto_schedule' => false, 'schedule_changed' => true]);
$response = $controller->update(Request::create('/api/task/'.$first->id.'/update', 'POST', $edit), $first->id);
checkManual($response->getStatusCode() === 200 && $response->getData(true)['success'], 'Manual edit saves without preview or working settings');
$first->refresh();
checkManual($first->start_date === '2030-01-12' && $first->start_time === '22:00:00' && $first->end_time === '23:00:00', 'Manual edit preserves selected date and times');
checkManual(Task::where('id', '<>', $first->id)->with('segments')->get()->toJson() === $beforeOthers, 'Manual edit does not reflow other tasks');
$response = $controller->update(Request::create('/api/task/'.$first->id.'/update', 'POST', array_replace($edit, ['hour' => 2, 'start_time' => '21:00'])), $first->id);
checkManual($response->getStatusCode() === 200 && (int) $first->fresh()->segments()->sum('allocated_minutes') === 120, 'Changing manual duration does not force automatic scheduling');

$count = Task::count();
checkManual(createManual($controller, payload(['start_date' => '2030-01-09', 'end_date' => '2030-01-09']))->getStatusCode() === 422, 'Manual overlap validation remains active');
checkManual(Task::count() === $count, 'Rejected overlap creates no task');
checkManual(createManual($controller, payload(['end_time' => '20:00']))->getStatusCode() === 422, 'Invalid time range rejected');
checkManual(createManual($controller, payload(['start_time' => null]))->getStatusCode() === 422, 'Missing manual time rejected');
checkManual(createManual($controller, payload(['start_date' => '2030-01-15', 'end_date' => '2030-01-15', 'hour' => 2]))->getStatusCode() === 422, 'Duration must fit the manual window');
checkManual(createManual($controller, payload(['start_date' => '2029-12-01', 'end_date' => '2029-12-01']))->getStatusCode() === 201, 'Manual dates are not moved to today');

$setting = SlotSetting::create(['user_id' => 7, 'working_days' => '1,2,3,4,5,6,7', 'start_work_time' => '09:00', 'end_work_time' => '17:00', 'start_break_time' => '13:00', 'end_break_time' => '14:00', 'status' => 1]);
$legacy = payload(['start_date' => '2030-01-16', 'end_date' => '2030-01-16']);
unset($legacy['schedule_mode']);
checkManual(createManual($controller, $legacy)->getStatusCode() === 422, 'Legacy API requests keep existing scheduling restrictions');
$automatic = payload(['start_date' => '2030-01-17', 'end_date' => '2030-01-17', 'start_time' => null, 'end_time' => null, 'schedule_mode' => 'automatic', 'hour' => 2]);
$response = createManual($controller, $automatic);
checkManual($response->getStatusCode() === 201, 'Automatic create remains functional');
$autoTask = Task::orderByDesc('id')->first();
checkManual($autoTask->start_time === '09:00:00' && $autoTask->end_time === '11:00:00', 'Automatic working-hour allocation unchanged');
checkManual(createManual($controller, array_replace($automatic, ['hour' => 1]))->getStatusCode() === 201, 'A later automatic task can be scheduled');
$laterTask = Task::orderByDesc('id')->first();
$reflow = array_replace($automatic, ['task_name' => $autoTask->task_name, 'hour' => 3, 'start_time' => '09:00', 'auto_schedule' => true, 'schedule_changed' => true, 'reflow_mode' => 'forward']);
$reflow['reflow_task_ids'] = [$laterTask->id];
$reflow['reflow_task_deadlines'] = [['task_id' => $laterTask->id, 'end_date' => '2030-01-18']];
$beforePreview = Task::with('segments')->get()->toJson();
$preview = $controller->previewTaskSchedule(Request::create('/api/task/'.$autoTask->id.'/schedule-preview', 'POST', $reflow), $autoTask->id)->getData(true);
checkManual($preview['success'] === true, 'Automatic reflow preview still works');
checkManual(Task::with('segments')->get()->toJson() === $beforePreview, 'Reflow preview changes no saved schedules');
$reflow['schedule_preview_token'] = $preview['schedule_preview_token'];
$response = $controller->update(Request::create('/api/task/'.$autoTask->id.'/update', 'POST', $reflow), $autoTask->id);
checkManual($response->getStatusCode() === 200 && $response->getData(true)['success'], 'Confirmed automatic reflow saves: '.$response->getContent());
checkManual((int) $autoTask->fresh()->segments()->sum('allocated_minutes') === 180 && (int) $laterTask->fresh()->segments()->sum('allocated_minutes') === 60, 'Reflow retains task durations');
$setting->update(['status' => 0]);
unset($reflow['schedule_preview_token'], $reflow['reflow_task_deadlines']);
$response = $controller->update(Request::create('/api/task/'.$autoTask->id.'/update', 'POST', $reflow), $autoTask->id);
checkManual($response->getStatusCode() === 422, 'Automatic scheduling still requires active settings');
$scheduler = new \App\Services\TaskSchedulingService();
$dstSetting = (object) ['working_days' => '1,2,3,4,5,6,7', 'start_work_time' => '01:00', 'end_work_time' => '04:00', 'start_break_time' => null, 'end_break_time' => null, 'holidays' => collect()];
$transitionDay = Carbon::parse('2030-03-10', 'America/New_York');
checkManual($scheduler->allocate(7, $transitionDay, $transitionDay, 60, $dstSetting) === null, 'Automatic allocation does not encode a DST-crossing window as naive local time');
$normalDay = Carbon::parse('2030-03-11', 'America/New_York');
checkManual($scheduler->allocate(7, $normalDay, $normalDay, 60, $dstSetting) !== null, 'Ordinary automatic allocation remains available in a DST-observing timezone');
Carbon::setTestNow();
echo "PASS: {$checks} manual/automatic scheduling and reflow checks (SQLite :memory:).\n";
