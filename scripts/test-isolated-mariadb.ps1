param([string]$MariaDbBin = 'C:/xampp/mysql/bin', [ValidateSet('tests/Support/mysql_ephemeral_concurrency_regression.php', 'tests/Support/mysql_deployment_schema_regression.php')][string]$RegressionScript = 'tests/Support/mysql_ephemeral_concurrency_regression.php')

$ErrorActionPreference = 'Stop'
$taskOrbitTempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath()).TrimEnd('\')
$taskOrbitRaceDir = [System.IO.Path]::GetFullPath((Join-Path $taskOrbitTempRoot ('taskorbit-mysql-' + [guid]::NewGuid().ToString('N'))))
if ([System.IO.Path]::GetDirectoryName($taskOrbitRaceDir) -ne $taskOrbitTempRoot -or -not [System.IO.Path]::GetFileName($taskOrbitRaceDir).StartsWith('taskorbit-mysql-')) { throw 'Invalid temporary target.' }
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$taskOrbitPort = ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
$listener.Stop()
$taskOrbitProcess = $null
try {
    & (Join-Path $MariaDbBin 'mysql_install_db.exe') "--datadir=$taskOrbitRaceDir" "--port=$taskOrbitPort" --silent
    if ($LASTEXITCODE -ne 0) { throw "Temporary MariaDB initialization failed ($LASTEXITCODE)." }
    $taskOrbitResolved = (Resolve-Path -LiteralPath $taskOrbitRaceDir).Path
    if ([System.IO.Path]::GetDirectoryName($taskOrbitResolved) -ne $taskOrbitTempRoot -or -not [System.IO.Path]::GetFileName($taskOrbitResolved).StartsWith('taskorbit-mysql-')) { throw 'Temporary directory verification failed.' }
    $baseDir = [System.IO.Path]::GetDirectoryName([System.IO.Path]::GetFullPath($MariaDbBin))
    $arguments = @('--no-defaults', "--basedir=`"$baseDir`"", "--datadir=`"$taskOrbitRaceDir`"", "--port=$taskOrbitPort", '--bind-address=127.0.0.1', '--skip-name-resolve', '--console')
    $taskOrbitProcess = Start-Process -FilePath (Join-Path $MariaDbBin 'mysqld.exe') -ArgumentList $arguments -WindowStyle Hidden -RedirectStandardOutput (Join-Path $taskOrbitRaceDir 'server-out.log') -RedirectStandardError (Join-Path $taskOrbitRaceDir 'server-err.log') -PassThru
    $ready = $false
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
        if ($taskOrbitProcess.HasExited) { throw 'Temporary MariaDB exited before becoming ready.' }
        try {
            & (Join-Path $MariaDbBin 'mysqladmin.exe') --protocol=TCP --host=127.0.0.1 "--port=$taskOrbitPort" --user=root --connect-timeout=1 ping 2>$null | Out-Null
            if ($LASTEXITCODE -eq 0) { $ready = $true; break }
        } catch {
            # Windows PowerShell treats native stderr as a terminating error with Stop.
            # A refused connection is expected while this freshly launched server starts.
            if ($taskOrbitProcess.HasExited) { throw 'Temporary MariaDB exited during the readiness probe.' }
        }
        Start-Sleep -Seconds 1
    }
    if (-not $ready) { throw 'Temporary MariaDB did not become ready.' }
    $env:TASKORBIT_MYSQL_RACE_DIR = $taskOrbitRaceDir
    $env:TASKORBIT_MYSQL_RACE_PORT = [string]$taskOrbitPort
    & php $RegressionScript
    if ($LASTEXITCODE -ne 0) { throw "MariaDB concurrency regression failed ($LASTEXITCODE)." }
} finally {
    if ($taskOrbitProcess -and -not $taskOrbitProcess.HasExited) { Stop-Process -Id $taskOrbitProcess.Id -Force; $taskOrbitProcess.WaitForExit() }
    if (Test-Path -LiteralPath $taskOrbitRaceDir) {
        $taskOrbitResolved = (Resolve-Path -LiteralPath $taskOrbitRaceDir).Path
        if ([System.IO.Path]::GetDirectoryName($taskOrbitResolved) -eq $taskOrbitTempRoot -and [System.IO.Path]::GetFileName($taskOrbitResolved).StartsWith('taskorbit-mysql-')) { Remove-Item -LiteralPath $taskOrbitResolved -Recurse -Force }
    }
}
