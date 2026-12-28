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

## Background schedule

Recurring tasks, deadline reminders, and notification delivery need Laravel's
schedule to run every minute. On a host with cron, schedule `php artisan
schedule:run` once per minute from the project root. For local development, keep
`php artisan schedule:work` running in a separate terminal. Deploy the new
migrations before starting the schedule. If the host cannot run scheduled
commands, recurring occurrences and timed notifications will not be generated
automatically; the web app alone cannot replace the background schedule.
Use a CLI PHP binary with the application's required extensions, including
`mbstring` and the configured PDO database driver. Check `php -m` before starting
the runner; on machines with multiple PHP installations, invoke the intended
`php.exe` by its absolute path so the scheduled child commands use that runtime.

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
   | DEPLOY_URL | Optional for callback mode only; request mode does not need this secret |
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
   Build and Deploy. A successful deploy job confirms upload, cache clearing and a queued database update. Migration completion is recorded separately after a normal website request.
   After activation, ordinary main pushes require no ZIP extraction. Run workflow
   on main is available for a manual retry.

Missing secrets, failed builds or TLS errors stop deployment rather than falling
back to unencrypted FTP. Jobs are serialized so one upload cannot interrupt another.
After all files upload successfully, the workflow removes only generated Laravel
config/route cache files, compiled Blade views and any stale public/hot pointer.
It does not delete uploads, sessions, .env, services.php or packages.php caches.

**Automatic database updates on InfinityFree:** the workflow uses `DEPLOY_MIGRATION_MODE: request`. GitHub uploads a small migration marker into the protected `storage/framework` directory after all release files and cache clearing finish. The next normal website request runs pending Laravel migrations using the live environment before it continues to routing/authentication. A visitor only needs to open the website normally; no SQL import or manual Artisan command is required. The marker cannot be created from URL/query/body input.

The middleware uses a server-side lock to prevent simultaneous migration runs, executes only the schema-checked `taskorbit:deploy-migrate` command, and stores the release result in `storage/framework/taskorbit-deployment-result.json`. A successful run removes the pending marker. Failed releases return 503 and are not retried on every visit; fix the logged migration cause and deploy again to queue a fresh release. Laravel's migration ledger preserves completed migrations and runs only remaining ones. No fresh/refresh/wipe/seed command is used.

CI prints a warning that migrations are queued, not confirmed. A green file deployment does not establish database completion. If no one visits the website, the database update stays queued. Check the result JSON or live Laravel log through File Manager when diagnosing an update. Existing `DEPLOY_URL` can stay configured, but is unused in request mode.

Each new table or column still needs a new committed Laravel migration. Editing an already applied migration or adding a local table manually does not propagate schema changes. File upload is not atomic, so maintain a recoverable hosting/database backup before releases.

**Optional callback mode:** hosts permitting server-to-server HTTPS can set `DEPLOY_MIGRATION_MODE: callback` and configure the exact HTTPS `DEPLOY_URL`. This uses an expiring token-protected temporary runner and confirms migration execution before CI succeeds. InfinityFree free hosting's browser security blocks this callback, so the supplied workflow deliberately uses request mode. Do not attempt to bypass that host protection.

Composer dependency changes still require updating the production vendor directory separately. Local tests use fake FTPS/HTTPS, a stub PHP kernel and a recording Artisan facade; they do not connect to the live host/database.

Local dry run and tests:

```powershell
python scripts/deploy_ftps.py
python -m unittest discover -s tests/Support -p test_deploy_ftps.py
php tests/Support/deployment_migration_regression.php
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

## Retired server migration recovery

The older server-only `2026_12_03_000001_create_personal_access_tokens_table.php` is not part of the current session-authentication project. A malformed copy on live caused Laravel's migration loader to fail before pending migrations could run. Deployment now archives only that exact retired filename, and only when it is absent from the checkout, into `storage/framework/taskorbit-retired-migrations/` with a unique `.disabled` suffix. Existing tables, data and the migration ledger are untouched. Unrelated historical migrations are never pruned.

After the fixed deployment finishes, the fresh queue release retries through the normal migration ledger on the next website visit. CI also syntax-checks every committed migration before deployment. Verified locally: 19 deployment tests, the no-database migration-queue regression, and syntax checks for all 18 current migrations.

## Existing schema with missing migration history

Deployment now runs `taskorbit:deploy-migrate`. It reads the versioned `resources/deployment-migrations.json` contracts and checks existing column types/nullability/defaults, required indexes and foreign keys before reconciling a known migration. Existing compatible effects are recorded as baseline batch 0; missing migrations run through Laravel normally, one file at a time. The legacy duplicate `deleted_at` is consequently recognized after the original task migration has already created it.

Known partial additive changes (completion/activity, due dates, schedule windows and UTC context) resume without recreating existing columns or deleting rows. Required missing indexes/keys are added; incompatible definitions or incomplete base tables stop with an explicit error rather than falsely marking the migration complete. The task-segment data backfill still executes through its original idempotent migration. Already recorded migrations stay recorded, unknown future migrations run normally, and old applied migration files are not edited.

Contracts are generated only against SQLite memory with `php tests/Support/generate_migration_contracts.php`; source hashes normalize line endings and are checked in CI. Commit the contracts, new deployment command/service and migrations together. No migration history is blanket-reset, no production table is dropped and no seeder is run. Baseline adoption must not be treated as permission to roll back imported historical tables; this deployment flow never runs rollback.

Verification: full 18-migration fresh and imported-schema runs passed on SQLite memory and on a guarded temporary MariaDB instance. Existing task deletion/completion values and row contents were preserved; repeated deployments did not replay recorded changes. Partial completion and incompatible-schema refusal were also tested in memory.
