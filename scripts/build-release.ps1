$ErrorActionPreference = 'Stop'
$taskOrbitRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
Push-Location $taskOrbitRoot
try {
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) { throw 'Build failed. No deployment package was created.' }

    $taskOrbitManifest = Get-Content -LiteralPath 'public/build/manifest.json' -Raw | ConvertFrom-Json
    foreach ($entry in $taskOrbitManifest.PSObject.Properties.Value) {
        foreach ($asset in (@($entry.file) + @($entry.css) + @($entry.assets))) {
            if ($asset -and -not (Test-Path -LiteralPath (Join-Path 'public/build' $asset) -PathType Leaf)) {
                throw "Build manifest references missing file: $asset"
            }
        }
    }

    Add-Type -AssemblyName System.IO.Compression
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $taskOrbitArchivePath = Join-Path $taskOrbitRoot 'taskorbit-production-update.zip'
    $taskOrbitStream = [IO.File]::Open($taskOrbitArchivePath, [IO.FileMode]::Create)
    $taskOrbitArchive = [IO.Compression.ZipArchive]::new($taskOrbitStream, [IO.Compression.ZipArchiveMode]::Create)
    try {
        # Explicit allowlist: never package .env, vendor, public/hot, local JSON
        # settings, database contents, storage, bootstrap caches or host entry files.
        $taskOrbitFolders = @('app', 'config', 'routes', 'resources/views', 'resources/lang', 'lang', 'database/migrations', 'database/deployment', 'public/build', 'public/flags', 'public/icons')
        foreach ($folder in $taskOrbitFolders) {
            $folderPath = Join-Path $taskOrbitRoot $folder
            if (-not (Test-Path -LiteralPath $folderPath -PathType Container)) { continue }
            foreach ($file in Get-ChildItem -LiteralPath $folderPath -File -Recurse) {
                $relative = $file.FullName.Substring($taskOrbitRoot.Length + 1).Replace('\', '/')
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskOrbitArchive, $file.FullName, $relative, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
                # This host serves htdocs/index.php, while Laravel reads its build
                # manifest from public/build. Keep both build copies identical.
                if ($relative.StartsWith('public/build/')) {
                    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskOrbitArchive, $file.FullName, $relative.Substring(7), [IO.Compression.CompressionLevel]::Optimal) | Out-Null
                }
            }
        }
        foreach ($relative in @('resources/phone-plans.json', 'public/favicon.ico', 'public/manifest.webmanifest', 'docs/deployment.md', 'docs/social-sign-in.md')) {
            $filePath = Join-Path $taskOrbitRoot $relative
            if (Test-Path -LiteralPath $filePath -PathType Leaf) {
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskOrbitArchive, $filePath, $relative, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
            }
        }
    } finally {
        $taskOrbitArchive.Dispose()
        $taskOrbitStream.Dispose()
    }
    Write-Output "Deployment package ready: $taskOrbitArchivePath"
    Write-Output 'Server .env, credentials, caches, database and hosting entry files are excluded.'
} finally {
    Pop-Location
}
