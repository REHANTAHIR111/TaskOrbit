# TaskOrbit realtime and notification dropdown

## Local development

Run `php artisan realtime:local`. It starts the application at `http://127.0.0.1:8002` and Reverb on port 8080. Open that application address and sign in normally. The existing server on 8001 is left alone. Stop both servers with Ctrl+C. To use 8001 instead, stop your old application server first and run `php artisan realtime:local --port=8001`.

The launcher generates matching process-only credentials; it does not edit `.env`, print secrets, modify database configuration, run migrations or stop existing processes. It refuses production, cached local configuration and occupied ports. Build frontend changes with `npm run build`, or use the normal Vite dev server. Google OAuth callbacks must match the application port; use 8001 if your OAuth app already allows only that port.

## Contract and security

`GET /api/realtime/config` requires the authenticated browser session and returns `success`, `enabled`, `user_id`, public Reverb `key`, `host`, `port`, `scheme`, and `auth_endpoint`. No secret is returned. Disabled configuration is explicitly reported; the bell displays Periodic updates instead of Live updates.

`POST /broadcasting/auth` requires the browser session; a user may subscribe only to `private-App.Models.User.{their own server-authenticated ID}`. Other IDs return 403; anonymous requests return 401. The browser sends its CSRF token. Laravel's standard broadcasting endpoint handles channel authorization.

`data.changed` and `notifications.changed` carry only an opaque revision UUID. Notification read/preference writes invalidate only the actor’s notification UI; they do not invalidate task pages. Successful authenticated writes publish invalidations to the actor and server-derived workspace members, including membership recipients captured before revocation. No task content is broadcast. All refetches still enforce existing API permissions. Transaction callbacks publish after commit; rollback publishes nothing. Scheduler-created task events also invalidate workspace recipients. Transport failure is isolated from committed task writes with short HTTP timeouts.

The browser reconnects automatically, refetches after successful subscription only after an actual reconnect gap, and coalesces bursts. Initial subscription and tab focus do not force global refetches. Task lists, dashboard, calendar, workspace directory, team tasks, recycle bin, task workflow and QA queue refresh without page reload. Editable workflow definitions do not get overwritten by incoming events. The bell synchronizes read/unread state across tabs, with a 30-second fallback while disconnected. An invalidation is not a durable event log; database notification/activity records remain authoritative.

## Live deployment (manual hosting setup required)

Existing frontend/backend deployment includes the transport code and Pusher client. A build alone cannot start a persistent WebSocket process. The live host must support a long-running PHP process and WebSocket reverse proxy, or use a separate supported Reverb server. File-Manager-only free hosting has not been verified for this capability.

Set production-only `BROADCAST_CONNECTION=reverb`, `REVERB_APP_ID`, `REVERB_APP_KEY`, `REVERB_APP_SECRET`, `REVERB_HOST`, `REVERB_PORT=443`, and `REVERB_SCHEME=https` in the host environment. Never copy local temporary credentials or expose the secret to Vite. Keep APP_URL/FRONTEND_BASE_URL on the real HTTPS application origin. Run `php artisan reverb:start` under Supervisor/systemd with an internal listener; proxy `/app` and `/apps` over TLS to it, enable WebSocket upgrade headers, set REVERB_ALLOWED_ORIGINS to your application hostname (comma-separated if needed; the default derives from APP_URL), and restart the worker after deployment. Keep queue/scheduler/email workers configured independently: sockets do not deliver email or create deadline reminders.

Use the official Laravel 11 [broadcasting](https://laravel.com/docs/11.x/broadcasting) and [Reverb deployment](https://laravel.com/docs/11.x/reverb) instructions. Verify two signed-in sessions before enabling live reporting. No production `.env` or hosting settings were changed by this work.

## Verification commands

- `node tests/Support/task_ui_regression.cjs`
- `node tests/Support/cursor_browser_regression.cjs`
- `php tests/Support/realtime_auth_regression.php` — SQLite :memory:, authenticated HTTP kernel
- `node tests/Support/realtime_transport_regression.cjs` — real temporary Reverb listener on 8094; SQLite :memory: publisher
- `npm run build` — TypeScript and Vite

Verified on 2026-12-12: 129 React UI checks, 55 real Chromium cursor checks, 113 isolated QA/notification HTTP checks, authenticated private-channel denial/ownership/configuration checks, and four real Reverb delivery/isolation/payload/rollback checks passed. Production TypeScript/Vite build passed. In the actual signed-in application on port 8002, both browser tabs reported Live updates and unread count synchronized from 7 to 6 after marking an item read. The test item was then marked unread again. Browser preview checked dark/light dropdowns, settings, compact workspace navigation and Escape dismissal.

Notification read behavior: opening the bell marks only rows at least 60% visible for 800 ms as read through the existing authenticated endpoint. Closed-dropdown fetches, offscreen rows and unopened pages stay unread. Counts are refreshed from the server, and an explicit Mark unread is preserved until the dropdown is reopened. Focused UI regression now includes 135 checks.

Refresh lifecycle regression: `node tests/Support/realtime_client_regression.cjs` checks initial subscription, tab focus/visibility, scoped notification events, coalescing, genuine reconnect and cleanup. Notification read bursts share the existing debounced refresh instead of issuing one extra GET per row. New page mounts still make their normal initial API requests.

## InfinityFree: hosted Pusher Channels

The same deployment now supports `BROADCAST_CONNECTION=pusher`. In the LIVE environment only, set:

```ini
BROADCAST_CONNECTION=pusher
PUSHER_APP_ID="your-app-id"
PUSHER_APP_KEY="your-public-key"
PUSHER_APP_SECRET="your-private-secret"
PUSHER_APP_CLUSTER="your-actual-cluster"
```

The backend publishes through Pusher's cluster HTTPS API on port 443. The browser connects securely to that cluster. No Reverb/background socket process or new database migration is needed for this transport. Local `php artisan realtime:local` continues to select Reverb through process-only settings. No local `.env` was modified.

Push this change and wait for the existing Build and Deploy action to succeed (both PHP and compiled frontend assets must deploy). Keep the live environment file on the server; do not replace it with the local one. If Laravel configuration is cached, clear it with `php artisan config:clear` when a terminal is available; with File Manager only, remove only the generated `bootstrap/cache/config.php` if it exists. Do not delete any other cache/application files. Then hard-refresh the browser and open the bell: Live updates is shown only after the private channel subscription succeeds.

Check two signed-in users who can access the same team: create/change a task in one session and observe the authorized listing in the other. Check Pusher Debug Console and browser network if the private subscription fails. `/api/realtime/config` must show driver pusher, enabled true and the actual public cluster; it never returns the secret. Browser auth is still same-origin and requires the existing signed-in session; cross-user subscriptions remain forbidden. No VITE_PUSHER variables or secrets in frontend bundles are required. Hosting outbound HTTPS reachability and the real Pusher credentials must be verified on the deployed host; local fixture checks cannot establish live delivery.
