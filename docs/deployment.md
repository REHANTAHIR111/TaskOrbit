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
   | DEPLOY_URL | Exact HTTPS website base URL, e.g. https://your-domain.example (no trailing path to a page) |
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
   Build and Deploy. A successful deploy job confirms upload, cache clearing and live migration execution.
   After activation, ordinary main pushes require no ZIP extraction. Run workflow
   on main is available for a manual retry.

Missing secrets, failed builds or TLS errors stop deployment rather than falling
back to unencrypted FTP. Jobs are serialized so one upload cannot interrupt another.
After all files upload successfully, the workflow removes only generated Laravel
config/route cache files, compiled Blade views and any stale public/hot pointer.
It does not delete uploads, sessions, .env, services.php or packages.php caches.

**Automatic database updates:** after upload/cache clearing, CI installs a randomly named temporary PHP runner in the hosting root and public directory, then invokes it over verified HTTPS with a fresh secret token. The runner boots the live Laravel application using the host's existing environment and runs only `migrate --force --no-interaction`. Laravel's migration ledger applies pending migrations once; it does not rerun already applied files. No local database credentials or data are uploaded, and there is no fresh/refresh/wipe/seed command.

The runner accepts POST only, expires after ten minutes, validates a token hash, and serializes migration attempts with a server-side lock. CI deletes both temporary copies in a finally block. Redirects are refused so the token cannot be forwarded to another origin. Invalid/non-JSON responses, nonzero migration results, upload errors and cleanup failures fail the deploy job. If an interrupted CI runner leaves a temporary script, remove `taskorbit-migrate-*.php` from the root/public directories; its token expires automatically.

Add `DEPLOY_URL` once under GitHub Settings > Secrets and variables > Actions > Repository secrets. Use the exact HTTPS site URL without a redirect. Push to main or rerun the workflow. Every future new table or column must be delivered as a new Laravel migration; editing an already applied migration or creating a table manually on local does not propagate it.

**Hosting limits:** the host must allow PHP execution and the HTTPS callback from GitHub Actions. A host browser/JavaScript challenge is detected as a failure, not a successful migration. Check the live Laravel log for database permission or migration errors, then rerun after correcting the cause. Earlier migrations can have completed before a later one fails, so retry through Laravel's ledger; never reset the live database. Composer dependency changes still require updating the production vendor directory separately. File upload is not atomic, so a failed migration can leave new code uploaded. Maintain a recoverable hosting/database backup before releases.

Local tests use fake FTPS/HTTPS and a stub Laravel kernel to verify authentication, expiry, exact command arguments, failures and cleanup. They do not connect to your live host or database.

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
