# Isolated real scheduler probe: no configured application database or SMTP use.
$ErrorActionPreference = 'Stop'
$repoPath = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..'))
$tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\')
$probeDir = Join-Path $tempRoot ('taskorbit-scheduler-' + [guid]::NewGuid().ToString('N'))
if ([System.IO.Path]::GetDirectoryName($probeDir) -ne $tempRoot) { throw 'Unverified scheduler fixture directory.' }
New-Item -ItemType Directory -Path $probeDir | Out-Null
$databasePath = Join-Path $probeDir 'fixture.sqlite'
New-Item -ItemType File -Path $databasePath | Out-Null
$settings = @{ APP_ENV='testing'; APP_CONFIG_CACHE=(Join-Path $probeDir 'unused-config.php'); DB_CONNECTION='sqlite'; DB_DATABASE=$databasePath; DB_URL=''; MAIL_MAILER='array'; CACHE_STORE='array'; CACHE_DRIVER='array'; LOG_CHANNEL='stderr'; SESSION_DRIVER='array' }
$previous = @{}
$worker = $null
try {
    foreach ($key in $settings.Keys) { $previous[$key] = [Environment]::GetEnvironmentVariable($key, 'Process'); [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process') }
    $setup = @'
<?php
require $argv[1].'/vendor/autoload.php';
$app=require $argv[1].'/bootstrap/app.php'; $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (config('database.default')!=='sqlite' || realpath(Illuminate\Support\Facades\DB::connection()->getDatabaseName())!==realpath($argv[2]) || config('mail.default')!=='array') throw new RuntimeException('Scheduler probe target is not isolated.');
foreach (glob($argv[1].'/database/migrations/*.php') as $file) if (!str_contains($file,'2026_06_22_131215_add_deleted_at')) (require $file)->up();
echo "Isolated SQLite and in-memory mail transport verified.\n";
'@
    $setupPath = Join-Path $probeDir 'setup.php'
    [System.IO.File]::WriteAllText($setupPath, $setup, [System.Text.UTF8Encoding]::new($false))
    & php $setupPath $repoPath $databasePath
    if ($LASTEXITCODE -ne 0) { throw 'Scheduler fixture initialization failed.' }
    $stdout = Join-Path $probeDir 'worker-out.log'
    $stderr = Join-Path $probeDir 'worker-err.log'
    $phpPath = (Get-Command php).Source
    $worker = Start-Process -FilePath $phpPath -ArgumentList @('artisan', 'schedule:work', '--no-interaction') -WorkingDirectory $repoPath -WindowStyle Hidden -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    $deadline = [DateTime]::UtcNow.AddSeconds(150)
    $verified = $false
    while ([DateTime]::UtcNow -lt $deadline) {
        if ($worker.HasExited) { throw 'Scheduler worker exited before verification.' }
        $output = ''
        if (Test-Path -LiteralPath $stdout) {
            $stream = [System.IO.File]::Open($stdout, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
            $reader = [System.IO.StreamReader]::new($stream)
            try { $output = $reader.ReadToEnd() } finally { $reader.Dispose() }
        }
        if ($output -match '\bFAIL\b|SQLSTATE|\bERROR\b') { throw 'The isolated scheduler reported a failed job.' }
        $ticks = [regex]::Matches($output, 'workspace:deliver-notifications').Count
        $completed = [regex]::Matches($output, '(?m)^.*workspace:deliver-notifications.*\bDONE\b').Count
        if ($ticks -ge 2 -and $completed -ge 2) { $verified = $true; break }
        Start-Sleep -Seconds 1
    }
    if (-not $verified) { throw 'Two successful scheduled delivery ticks were not observed within 150 seconds.' }
    $health = @'
<?php
require $argv[1].'/vendor/autoload.php';
$app=require $argv[1].'/bootstrap/app.php'; $app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();
if (config('database.default')!=='sqlite' || realpath(Illuminate\Support\Facades\DB::connection()->getDatabaseName())!==realpath($argv[2]) || !app(App\Services\WorkspaceDeadlineReminders::class)->healthy()) throw new RuntimeException('Real scheduled reminder heartbeat was not verified.');
echo "Verified live fixture heartbeat after two minute ticks.\n";
'@
    $healthPath = Join-Path $probeDir 'health.php'
    [System.IO.File]::WriteAllText($healthPath, $health, [System.Text.UTF8Encoding]::new($false))
    & php $healthPath $repoPath $databasePath
    if ($LASTEXITCODE -ne 0) { throw 'Scheduled reminder health verification failed.' }
    Write-Output 'PASS: a real Laravel schedule:work process executed two successful minute ticks against isolated SQLite and in-memory mail. No application data or real email was used.'
} finally {
    if ($worker -and -not $worker.HasExited) { Stop-Process -Id $worker.Id -Force; $worker.WaitForExit() }
    foreach ($key in $settings.Keys) { [Environment]::SetEnvironmentVariable($key, $previous[$key], 'Process') }
    $resolved = [System.IO.Path]::GetFullPath($probeDir)
    if ([System.IO.Path]::GetDirectoryName($resolved) -eq $tempRoot -and [System.IO.Path]::GetFileName($resolved).StartsWith('taskorbit-scheduler-')) { Remove-Item -LiteralPath $resolved -Recurse -Force }
}
