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

A Git push updates the repository. This script prepares a deployment package; it
does not upload files or configure automatic deployment on the hosting provider.
Automatic deployment requires a separate hosting integration and credentials.

## Verification

```powershell
node tests/Support/runtime_config_regression.cjs
```

Check the login/signup/profile flags, logo and browser icon after deployment.
Network requests should use the current domain's `/api/` and, on this hosting,
`/public/flags/pk.svg`. Changing the live prefix requires a config refresh, not
another JavaScript build. Deploy the new Blade shell and config/app.php with the
new build once so these runtime settings are available.
