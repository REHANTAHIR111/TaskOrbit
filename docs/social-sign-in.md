# Google and Facebook sign-in

The providers use server-side authorization-code flows. Google identity tokens are
signature-verified with Google's public keys, including audience, issuer, expiry,
nonce and verified email checks, with a bounded 30-second clock tolerance.
Facebook tokens are checked against this app's
ID and the returned user ID. State is single-use, provider-specific and expires
after ten minutes. Provider credentials and tokens are never sent to the frontend
or stored in the database. No new Composer or npm packages are needed.

## Configure the apps

Set the live `.env` values; do not put secrets in frontend files or share them in chat:

```dotenv
APP_URL=https://YOUR-ACTUAL-DOMAIN
SESSION_DRIVER=file
SESSION_SECURE_COOKIE=true
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=https://YOUR-ACTUAL-DOMAIN/auth/social/google/callback
FACEBOOK_CLIENT_ID=
FACEBOOK_CLIENT_SECRET=
FACEBOOK_REDIRECT_URI=https://YOUR-ACTUAL-DOMAIN/auth/social/facebook/callback
FACEBOOK_GRAPH_VERSION=v27.0
```

Use the same domain for TaskOrbit and the callback, including www if applicable.
The browser must allow first-party cookies and storage. `storage/framework/sessions`
must be writable. On local HTTP development leave `SESSION_SECURE_COOKIE=false`.
Use the Laravel origin (normally http://127.0.0.1:8001), where the application and
callback share browser storage, rather than opening the Vite dev-server URL directly.

Google: create a Web application OAuth client in Google Cloud / Google Auth
Platform. Configure branding, audience/test users and the exact authorized redirect
URI above. Request only openid, email and profile. Publish/configure access as
required for your audience.

Meta: create an app with Facebook Login for a website. Configure the app domain,
website URL, privacy policy and user-data deletion instructions. Add the exact
Facebook callback under Valid OAuth Redirect URIs. Request public_profile and
email. In development, test with app-role/test accounts. Complete the platform's
current access/review requirements before offering it to everyone. Use the Graph
version supported by your app (the default is v27.0).

Official references:
- https://developers.google.com/identity/openid-connect/openid-connect
- https://developers.facebook.com/documentation/facebook-login/guides/advanced/manual-flow

## Deploy on this File Manager + phpMyAdmin hosting

1. Back up the database and the files you replace.
2. Extract `taskorbit-social-auth-update.zip` in the Laravel project root (`htdocs`,
   alongside app, routes, config and resources), with overwrite enabled. Do not
   extract inside public. The package omits .env, vendor, index.php, .htaccess,
   storage and caches so the hosting-specific layout and secrets are preserved.
   The same compiled build is included at build/ and public/build/ because this
   hosting uses a root index.php alongside Laravel's public directory.
3. In phpMyAdmin select the live TaskOrbit database and import
   `database/deployment/social-accounts.sql`. It creates one additional table.
   On a terminal-equipped host use `php artisan migrate --force` instead.
   Do not run migrate:fresh or import a local database over live data.
4. Add the provider settings to live .env as above. Configure both providers'
   dashboards with the exact callback URLs. Leave the existing APP_KEY unchanged.
5. With terminal access run `php artisan optimize:clear`. Without terminal,
   back up then remove only generated `bootstrap/cache/config.php` and
   `bootstrap/cache/routes-v7.php` if present. Do not delete the cache directory.
6. Refresh login/signup. Both options read availability from
   `/auth/social/providers`; without credentials they display an unavailable
   message rather than starting a broken provider redirect.

## Account behavior and checks

New social users receive a TaskOrbit account with a random, unguessable password
and no phone number. They can add their phone from Profile by first setting a
password with Forgot Password. Existing password accounts keep their current login.
An email match does not automatically merge accounts: the UI asks those users to
sign in with their password. The same restriction applies if a user tries another
provider with an email already used by a different TaskOrbit account. Account
linking is not included in this change.

Test each provider with a new account, sign out, then return with the same provider
and verify it opens the same workspace. Test cancellation, denied/missing email,
existing-email collisions, and email/password login and password reset. Missing
email permission cannot create a social account. Provider tokens are discarded
after the callback. Success uses the existing TaskOrbit localStorage login handoff;
it does not change authorization on existing APIs.

Automated isolated regression: `php tests/Support/social_auth_regression.php`.
It boots Laravel, uses only an in-memory SQLite database and fake HTTP responses,
and never contacts a provider or writes to the configured application database.
Frontend validation: `npm run build`.
