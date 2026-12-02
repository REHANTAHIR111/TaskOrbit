# Build once, configure each server

The JavaScript build no longer imports `public/frontend-config.json` or embeds its
local API URL. Laravel renders API and public-asset bases into the HTML at request
time. The same compiled files work on local and production origins.

## One-time settings

Keep the local `.env` unchanged apart from the optional static prefix:

```dotenv
APP_ENV=local
APP_URL=http://127.0.0.1:8001
PUBLIC_ASSET_PREFIX=
```

On the current live hosting, static assets are reachable under `/public`, so set
this in the **live** `.env` only:

```dotenv
APP_ENV=production
APP_DEBUG=false
APP_URL=https://YOUR-ACTUAL-DOMAIN
FRONTEND_BASE_URL=https://YOUR-ACTUAL-DOMAIN
PUBLIC_ASSET_PREFIX=/public
```

On standard Laravel hosting whose document root is the public directory, leave
`PUBLIC_ASSET_PREFIX` empty instead. Do not set `ASSET_URL=/public` for this fix:
that also changes Laravel's compiled-build URLs. Keep the server's existing
APP_KEY, database, mail and OAuth credentials. OAuth callback URLs in each provider
dashboard must match that environment, and remain separate from the build.

After changing server settings, run `php artisan config:clear`. If there is no
terminal, back up then remove only `bootstrap/cache/config.php` if it exists.

## Each release (Windows)

This is the manual ZIP fallback. For automatic push-to-live deployment use the
GitHub setup below; building/uploading/extracting a ZIP is then unnecessary.

From the project folder run:

```powershell
pwsh -File scripts/build-release.ps1
```

This runs the type check/build and creates `taskorbit-production-update.zip`.
Upload that ZIP and extract in `htdocs`, beside app/config/routes/resources/public,
with overwrite enabled. Do not extract in public or public/build. It includes the
matching backend, Blade shell, phone metadata, migrations, flag and logo assets,
and the build. For this hosting layout it places identical build files in build/
and public/build/. The hosting-specific index.php and .htaccess are preserved.

The package excludes .env, public/frontend-config.json, public/hot, vendor,
node_modules, storage, bootstrap caches and database data. It never replaces live
credentials with local ones. Back up the files and database before deployment.
If a release includes new migrations, apply them separately; extracting a ZIP does
not update the database. Existing phpMyAdmin installation scripts are included in
database/deployment for hosts without a terminal.

Clear Laravel config/view/route caches after replacing code (`php artisan
optimize:clear` when available), then hard-refresh the browser. Do not upload your
local bootstrap/cache or public/hot files. If a stale public/hot file was uploaded
earlier, remove that single file from the server so Laravel uses the built manifest.

## Automatic deployment on GitHub push

The workflow `.github/workflows/frontend-build.yml` builds and tests the frontend
on a push to main, then uploads the matching code and assets to the current hosting
layout using explicit FTPS with certificate verification. It never uploads .env,
local JSON configuration, vendor, logs, sessions, database data or hosting entry
files. It keeps older hashed assets for cached browsers. It uploads new assets
first and Vite manifests last. Each file is transferred to a temporary name,
confirmed complete by the FTPS server, then renamed; the entire multi-file release
is not atomic. Host-side image optimization does not block an acknowledged upload.

**One-time activation:**

1. In the InfinityFree client area open the site's FTP Details. Use the FTP hostname,
   FTP username and hosting-account FTP password (not the client-area password).
2. In GitHub open the repository's Settings > Secrets and variables > Actions.
   Add these **repository secrets**, using the hosting panel's real values:

   | Secret | Value |
   | --- | --- |
   | FTP_SERVER | FTP hostname, e.g. ftpupload.net, with no ftp:// prefix |
   | FTP_USERNAME | Hosting FTP username |
   | FTP_PASSWORD | Hosting FTP password |
   | FTP_SERVER_DIR | Existing site folder as seen through FTP, e.g. /your-domain/htdocs/ |

   Check the actual FTP folder path; the filesystem path from laravel.log is not
   necessarily the path exposed through FTP. The folder must already contain
   index.php, app, config, routes, resources, public, bootstrap and storage.
3. Keep production settings/credentials in the live .env, including
   PUBLIC_ASSET_PREFIX=/public. Enable Actions on the repository if needed.
4. Commit and push the workflow and scripts to main. Watch Actions > TaskOrbit
   Build and Deploy. A successful deploy job confirms upload/cache clearing.
   After activation, ordinary main pushes require no ZIP extraction. Run workflow
   on main is available for a manual retry.

Missing secrets, failed builds or TLS errors stop deployment rather than falling
back to unencrypted FTP. Jobs are serialized so one upload cannot interrupt another.
After all files upload successfully, the workflow removes only generated Laravel
config/route cache files, compiled Blade views and any stale public/hot pointer.
It does not delete uploads, sessions, .env, services.php or packages.php caches.

**Hosting limits:** this is file deployment, not remote command execution. New
database migrations still need to be applied in phpMyAdmin before code requiring
them is deployed. Composer dependency changes require the production vendor
directory to be updated separately. Do not put database/FTP passwords in the
repository or create a public URL that runs arbitrary Artisan commands.
Live FTP delivery must be verified after adding credentials; local tests use fake
FTPS and do not log in to your server.

Local dry run and tests:

```powershell
python scripts/deploy_ftps.py
python -m unittest discover -s tests/Support -p test_deploy_ftps.py
```

## Verification

```powershell
node tests/Support/runtime_config_regression.cjs
```

Check the login/signup/profile flags, logo and browser icon after deployment.
Network requests should use the current domain's `/api/` and, on this hosting,
`/public/flags/pk.svg`. Changing the live prefix requires a config refresh, not
another JavaScript build. Deploy the new Blade shell and config/app.php with the
new build once so these runtime settings are available.
