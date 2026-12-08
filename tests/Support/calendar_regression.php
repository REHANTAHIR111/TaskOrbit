<?php
// Isolated in-memory regression; no configured project database is touched.
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $error): void { fwrite(STDERR, $error->getMessage()."\n"); exit(1); });
config(['database.default' => 'sqlite', 'database.connections.sqlite.database' => ':memory:']);
\Illuminate\Support\Facades\DB::purge('sqlite');
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\DB;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
use App\Models\Task;
use App\Models\User;
use App\Http\Controllers\Api\TaskController;
use App\Http\Middleware\AuthorizeTaskWorkspace;
Schema::create('users', fn (Blueprint $t) => $t->id());
DB::table('users')->insert(['id' => 7]);
Schema::create('task', function (Blueprint $t) { $t->id(); $t->integer('user_id'); $t->string('task_name'); $t->float('hour')->nullable(); $t->date('start_date')->nullable(); $t->date('end_date')->nullable(); $t->time('start_time')->nullable(); $t->time('end_time')->nullable(); $t->timestamp('completed_at')->nullable(); $t->softDeletes(); $t->timestamps(); });
Schema::create('task_segments', function (Blueprint $t) { $t->id(); $t->integer('task_id'); $t->date('segment_date'); $t->time('start_time'); $t->time('end_time'); $t->integer('allocated_minutes'); $t->integer('sequence'); $t->timestamps(); });
Schema::create('slot_setting', function (Blueprint $t) { $t->id(); $t->integer('user_id'); $t->string('working_days'); $t->time('start_work_time'); $t->time('end_work_time'); $t->time('start_break_time')->nullable(); $t->time('end_break_time')->nullable(); $t->integer('status'); $t->timestamps(); });
Schema::create('holiday', function (Blueprint $t) { $t->id(); $t->integer('setting_id'); $t->date('holiday_date'); $t->timestamps(); });
Schema::create('task_activities', function (Blueprint $t) { $t->id(); $t->integer('task_id')->nullable(); $t->integer('owner_id'); $t->integer('actor_id'); $t->string('action'); $t->text('changes'); $t->timestamp('created_at'); });
DB::table('slot_setting')->insert(['user_id'=>7,'working_days'=>'1,2,3,4,5,6,7','start_work_time'=>'09:00:00','end_work_time'=>'17:00:00','start_break_time'=>'13:00:00','end_break_time'=>'14:00:00','status'=>1]);
$user = new User(); $user->id = 7; auth()->setUser($user);
$task = Task::create(['user_id'=>7,'task_name'=>'Calendar test','hour'=>2]);
foreach (['2030-01-07','2030-01-08'] as $date) $task->segments()->create(['segment_date'=>$date,'start_time'=>'09:00:00','end_time'=>'10:00:00','allocated_minutes'=>60,'sequence'=>1]);
$expected = fn () => $task->fresh()->segments->map(fn ($s) => ['id'=>$s->id,'date'=>$s->segment_date->format('Y-m-d'),'start'=>$s->start_time,'end'=>$s->end_time])->all();
$call = function (array $body, ?User $actor) use ($task) {
    $request = Request::create('/api/task/'.$task->id.'/calendar-move', 'POST', $body);
    $request->setUserResolver(fn () => $actor);
    $route = new Route('POST', '/api/task/{id}/calendar-move', ['uses'=>TaskController::class.'@moveCalendarTask', 'controller'=>TaskController::class.'@moveCalendarTask']);
    $route->bind($request); $route->setParameter('id', $task->id); $request->setRouteResolver(fn () => $route);
    try { return (new AuthorizeTaskWorkspace())->handle($request, fn ($req) => (new TaskController())->moveCalendarTask($req, $task->id))->getStatusCode(); }
    catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) { return $e->getStatusCode(); }
    catch (\Throwable $e) { fwrite(STDERR, $e->getMessage().' at '.$e->getFile().':'.$e->getLine()."\n".$e->getTraceAsString()."\n"); throw $e; }
};
$original = $expected();
$body = ['segment_id'=>$original[0]['id'],'target_date'=>'2030-01-07','target_time'=>'10:00','expected_segments'=>$original];
$assert = function ($condition, $label) { if (!$condition) throw new RuntimeException($label); };
$assert($call($body, null) === 401, 'authentication');
$other = new User(); $other->id = 8;
$assert($call($body, $other) === 404, 'ownership');
$assert($call($body, $user) === 200, 'move');
$assert($task->fresh()->segments->pluck('start_time')->all() === ['10:00:00','10:00:00'], 'multi-day movement');
$assert(DB::table('task_activities')->where('actor_id',7)->where('action','schedule_updated')->count() >= 1, 'activity');
$assert($call($body, $user) === 409, 'stale schedule');
$body['expected_segments'] = $expected(); $body['target_time'] = '13:00';
$assert($call($body, $user) === 422, 'break validation');
$otherTask = Task::create(['user_id'=>7,'task_name'=>'Conflict','hour'=>1]);
$otherTask->segments()->create(['segment_date'=>'2030-01-08','start_time'=>'11:00:00','end_time'=>'12:00:00','allocated_minutes'=>60,'sequence'=>1]);
DB::table('holiday')->insert(['setting_id'=>1,'holiday_date'=>'2030-01-09']);
$body['target_date'] = '2030-01-08'; $body['target_time'] = '10:00';
$assert($call($body, $user) === 422, 'holiday validation');
$body['target_date'] = '2030-01-07'; $body['target_time'] = '11:00';
$assert($call($body, $user) === 422, 'overlap validation');
$assert($task->fresh()->segments->pluck('start_time')->all() === ['10:00:00','10:00:00'], 'failed moves rolled back');
DB::table('task')->where('id', $task->id)->update(['completed_at' => '2030-01-07 12:00:00']);
$assert($call($body, $user) === 422, 'completed task');
echo "PASS: calendar authentication, ownership, multi-day move, activity, stale state, break, holiday, overlap and completion checks.\n";
