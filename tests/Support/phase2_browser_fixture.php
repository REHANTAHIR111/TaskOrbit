<?php

// Local-only disposable browser fixture. Never uses the configured application database.
$directory = getenv('TASKORBIT_BROWSER_DIR');
$temp = realpath(sys_get_temp_dir());
if (!$directory || !is_dir($directory) || realpath(dirname($directory)) !== $temp || !str_starts_with(basename($directory), 'taskorbit-browser-')) {
    throw new RuntimeException('Refusing an unverified browser fixture directory.');
}
putenv('APP_ENV=testing');
require __DIR__.'/../../vendor/autoload.php';
$app = require __DIR__.'/../../bootstrap/app.php';
$app->make(\Illuminate\Contracts\Console\Kernel::class)->bootstrap();
set_exception_handler(function (Throwable $error): void { fwrite(STDERR, $error->getMessage()."\n"); exit(1); });
config([
    'app.env' => 'testing', 'app.debug' => false, 'app.key' => 'base64:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    'app.url' => 'http://127.0.0.1:8108', 'app.frontend_base_url' => 'http://127.0.0.1:8108',
    'database.default' => 'sqlite', 'database.connections.sqlite.url' => null,
    'database.connections.sqlite.database' => $directory.'/fixture.sqlite',
    'session.driver' => 'file', 'session.files' => $directory.'/sessions', 'session.secure' => false,
    'cache.default' => 'array', 'cache.limiter' => 'array', 'logging.default' => 'stderr', 'mail.default' => 'log',
]);
\Illuminate\Support\Facades\DB::purge('sqlite');
if (PHP_SAPI === 'cli') {
    if (file_exists($directory.'/fixture.sqlite')) throw new RuntimeException('Fixture already initialized.');
    touch($directory.'/fixture.sqlite'); mkdir($directory.'/sessions');
    foreach ([
        '2014_10_12_000000_create_users_table.php', '2026_06_17_132859_create_task_table.php',
        '2026_06_27_130934_create_slot_setting_table.php', '2026_06_27_130953_create_holiday_table.php',
        '2026_11_23_000000_create_task_segments_table.php', '2026_12_03_000001_add_task_completion_and_activity_history.php',
        '2026_12_03_000002_add_task_due_date.php', '2026_12_05_000000_create_organization_workspaces.php',
        '2026_12_05_000001_create_team_schedule_policies.php', '2026_12_05_000002_create_workspace_task_assignments.php',
        '2026_12_05_000003_create_team_member_schedule_policies.php', '2026_12_05_000004_create_task_attachments.php',
        '2026_12_05_000005_add_workspace_task_schedule_windows.php', '2026_12_08_000000_add_utc_context_to_task_segments.php',
    ] as $migration) (require __DIR__.'/../../database/migrations/'.$migration)->up();
    $db = \Illuminate\Support\Facades\DB::class;
    $db::table('users')->insert(['id' => 1, 'first_name' => 'Browser', 'last_name' => 'Tester', 'email' => 'phase2@example.test', 'password' => \Illuminate\Support\Facades\Hash::make('Phase2-demo-only!')]);
    $db::table('workspaces')->insert(['id' => 1, 'name' => 'Phase 2 browser fixture']);
    $db::table('workspace_memberships')->insert(['workspace_id' => 1, 'user_id' => 1, 'role' => 'owner', 'status' => 'active']);
    $db::table('departments')->insert(['id' => 1, 'workspace_id' => 1, 'name' => 'Development']);
    $db::table('teams')->insert(['id' => 1, 'department_id' => 1, 'name' => 'Browser QA', 'is_qa' => false]);
    $db::table('department_memberships')->insert(['department_id' => 1, 'user_id' => 1, 'role' => 'manager']);
    $db::table('team_memberships')->insert(['team_id' => 1, 'user_id' => 1, 'role' => 'lead']);
    $db::table('team_schedule_policies')->insert(['workspace_id' => 1, 'department_id' => null, 'team_id' => null, 'settings' => json_encode(['timezone' => 'America/New_York', 'working_days' => [1,2,3,4,5,6,7], 'start_work_time' => '09:00', 'end_work_time' => '18:00'])]);
    echo "PASS: disposable browser fixture initialized.\n";
    exit;
}
$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
$public = realpath(__DIR__.'/../../public');
$file = realpath($public.'/'.ltrim($path, '/'));
if ($path !== '/' && $file && str_starts_with($file, $public.DIRECTORY_SEPARATOR) && is_file($file)) return false;
$kernel = $app->make(\Illuminate\Contracts\Http\Kernel::class);
$response = $kernel->handle($request = \Illuminate\Http\Request::capture());
$response->send();
$kernel->terminate($request, $response);
