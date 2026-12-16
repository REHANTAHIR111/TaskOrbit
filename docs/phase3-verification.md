# Phase 3 â€” QA workflow and notifications

Status: Phase 3 implementation and local verification complete (100%). This is not a claim of live deployment or real-recipient SMTP verification.

## Steps

1. Contract and additive schema: implemented. The new migration has been applied to the verified localhost TaskOrbit database; hashes of existing task, segment and assignment rows were unchanged.
2. QA workflow/security: implemented. Immutable per-team versions, designated same-workspace QA routing, independent reviewer assignment, optimistic task versions, feedback, completion rules, and actor history are connected to authenticated APIs.
3. Event notifications: implemented. Recipient preferences and in-app/email outbox rows are transactional and deduplicated. Normal authenticated HTTP responses can process one committed email outbox row after response termination, with visibility checks, timeout, leases and retries. This accommodates the documented free-host callback restriction without bypassing it.
4. Frontend: connected. Workspaces has QA queue, workflow and notification preference pages; team listings and the shared editor open the QA workflow drawer. The inbox has read/unread actions and the header has an unread badge. Existing glass/light/dark tokens and shared controls are reused.
5. Deadline reminders and final audit: complete. Due-today/overdue reminders use assignment timezone, transactional deduplication, recipient preferences and honest System activity. Two real minute ticks are required to activate reminders; stale runners deactivate. A real isolated Laravel scheduler process completed two ticks and the reminder heartbeat was checked.

## Evidence executed

- `php tests/Support/qa_workflow_regression.php`: 113 authenticated HTTP/notification checks passed on SQLite memory, including the real HTTP termination path with the existing in-memory mail transport.
- `php tests/Support/workspace_access_regression.php`: 233 existing workspace HTTP and private-data isolation checks passed on SQLite memory.
- `node tests/Support/task_ui_regression.cjs`: 129 React UI checks passed with in-memory API fixtures, including reviewer assignment and stale asynchronous task responses.
- PHP syntax checks passed for Phase 3 services, controllers, middleware, command, migration and routes.
- `php tests/Support/generate_migration_contracts.php`: 20 contracts generated exclusively against SQLite memory.
- `php tests/Support/deployment_schema_regression.php`: fresh/imported schema, partial Phase 3 recovery, repeat deployment and incompatible-schema rejection passed.
- `php tests/Support/deployment_migration_regression.php`: trusted deployment marker, error isolation, retries and locking passed without a database.
- `scripts/test-isolated-mariadb.ps1 -RegressionScript tests/Support/mysql_deployment_schema_regression.php`: full chain and imported-history data preservation passed on a separately initialized temporary MariaDB instance; cleanup completed.
- Browser fixtures rendered actual React components with local API data in desktop dark/light and exact 390px mobile viewports. Screenshots were inspected; a narrow mobile inbox column was fixed and rerendered.
- `php tests/Support/workspace_deadline_regression.php`: 26 focused checks passed on SQLite memory, covering warm-up/stale/backwards runner clocks, timezone and DST boundaries, exclusion rules, category preferences, revoked recipients, bounded batches, changed deadlines, deduplication, transaction rollback and System history/API health.
- `powershell -NoProfile -ExecutionPolicy Bypass -File tests/Support/verify_phase3_scheduler.ps1`: two actual successful minute ticks plus healthy deadline heartbeat passed on a temporary SQLite file and in-memory mail. The worker and temporary files were cleaned up. Windows initially refused the script under its default execution policy; the successful run used only a process-scoped setting.
- Final `npm run build`: TypeScript passed and Vite production build passed. Non-blocking warnings remain for dependency `use client` directives, stale Browserslist data, existing auth map runtime asset and chunks over 500 kB.
- Final UI fixture rerun: 129 checks passed. jsdom reports an unsupported pseudo-element computed-style diagnostic from the scrollbar dependency; it did not fail the suite, and real browser rendering was checked separately.
- Local deadline migration applied after isolated SQLite and MariaDB verification. Hashes of existing task, task-segment, assignment and workspace-event rows were unchanged.

## Boundaries

Tests did not send real email, use live application data, or change `.env`/secrets. SMTP delivery to a real recipient is not certified by an in-memory transport test. Live migration/deployment is not certified by a local build. A real periodic runner is required for time-based reminders; browser visits alone are not treated as a scheduler. Ordinary event emails can use the bounded request-termination fallback.

## Migration and deployment handoff

The additive migrations are `2026_12_10_000001_create_workspace_qa_workflows.php` and `2026_12_11_000001_create_workspace_deadline_reminders.php`. Both are applied locally; the deployment contract contains all 20 migrations. New reminder tables are `workspace_scheduler_heartbeats` and `workspace_task_reminders`; `workspace_events.actor_id` becomes nullable for System events. Existing applied migrations were not rewritten. Imported/partial schema reconciliation recognizes this specific forward-compatible change without relaxing unrelated column validation.

Deploy code, contracts and assets together through the existing pipeline. The existing `taskorbit:deploy-migrate` flow handles pending schema changes; no rollback, schema reset, seeder or `.env` change was used. Live scheduler/SMTP availability must be verified on the target host. Workflow definition labels and manual/on-approval completion are configurable; arbitrary custom workflow graphs, custom fields and task comments remain in later roadmap phases.

Phase 3 has no remaining local implementation blocker. Live deployment, real email delivery and continuous host scheduling are operational checks not established by these local tests.

HTTP delivery correction (2026-12-12): the visible walkthrough exposed a Windows console terminal-detection timeout during post-response email delivery. HTTP termination now invokes the delivery service directly (one outbox row, SMTP timeout retained); the scheduled CLI command reuses that service and keeps its batch limit. No Artisan command or console formatting runs from HTTP. No response parser workaround or environment change was introduced.

## Visible two-account walkthrough — 2026-12-11 to 2026-12-12

The visible in-app browser walkthrough used a new local workspace, Walkthrough Academy - Phase 1 (workspace 2), and existing Owner/QA lead and Rehan Developer accounts. Passwords were entered only by the user.

Verified invitation, pending access restriction, Owner approval, department/team membership and assignee eligibility. Saved shared weekday hours 09:00–18:00, break 13:00–14:00, Asia/Karachi. Fixed workspace automatic Create/Edit calls to use the next current minute in the existing local/UTC planners. Demo A (#12) started at 17:48 and split its remaining 48 minutes into Monday 09:00–09:48; explicit manual timing remains unchanged.

Demo B (#13) was Monday 09:48–10:48 and C (#14) 10:48–11:48, same team/assignee. Delete/reflow preview and commit moved C earlier into B's slot. Restore/reflow preview and commit restored B and moved C back. A stale minute-sensitive preview was rejected and refreshed successfully. The reported no-eligible-tasks case did not reproduce with eligible future tasks; elapsed time remains protected.

Published Development → Quality Review workflow v1, manual completion after approval. Developer inbox/read/deep links, In progress, Ready for QA and submission worked. Developer could not publish workflow settings or approve their review; editor Save was blocked during QA. QA lead assigned an independent reviewer and rejected with required feedback. Developer resubmitted into round 2 with the original rejection/history preserved. QA lead approved; approval did not automatically complete. Developer then completed A: Completed, revision 12, also confirmed in the team listing. B/C stayed Assigned with restored timings. These were demo work/review decisions, not implementation of the sample task's imagined feature.

The walkthrough exposed a Windows console terminal-detection timeout during HTTP termination, appending fatal output after JSON. HTTP delivery now processes one committed outbox row directly through the shared service, while the CLI worker retains batch delivery. Subsequent correction, submission, approval and completion succeeded. Final isolated QA regression: 113 passed, including revoked-recipient cancellation, subsequent eligible delivery and no console output in HTTP JSON. Scheduling regressions: 233 existing workspace HTTP checks and 16 isolated clock-controlled checks passed. Focused PHP syntax/diff checks passed. All regression writes used SQLite memory; .env/secrets/vendor files were untouched. Frontend source was unchanged by these backend fixes; the previously recorded frontend build was not rerun.

This completes the selected workspace/task/QA scenario, not an exhaustive certification of every screen or live deployment. Browser/request delays occurred. Real recipient email inbox delivery and live host behavior remain unverified.

## Live release closeout — 2026-12-15

- GitHub Actions run #63 (`5fff68c6ac78e961b12170b34d40e0b3dcf0cd8b`) completed successfully: https://github.com/REHANTAHIR111/TaskOrbit/actions/runs/49304468785 . Both build and FTPS deployment succeeded. All 507 files uploaded; generated caches cleared. The deployment queued pending migrations for the next ordinary website request; its green status alone does not certify database state.
- The deployed application at https://taskorbit.infy.click opened in the real browser and reached its TaskOrbit login screen. This confirms the deployed public shell loads; authenticated Pusher, task mutation and recipient inbox checks still require a signed-in session.
- Fresh isolated verification passed: 113 QA/workflow/notification HTTP checks, 26 deadline-reminder checks, 8 hosted Pusher SDK checks with mocked HTTP, and realtime client lifecycle/provider checks. These checks did not write to a persistent database or send actual email.
- Pusher integration supports hosted HTTPS cluster endpoints and local Reverb. Notification-only events remain separate from task invalidations. Published events contain only a revision; authenticated APIs and private-channel ownership remain authoritative.
- Hosting boundary: InfinityFree documents that its free plan provides no cron/scheduled tasks or persistent workers. The implementation must keep reminder health inactive until a real supported periodic runner is verified; browser visits are not a scheduler. Source: https://forum.infinityfree.com/t/how-to-install-a-laravel-site-on-infinityfree/118578 . No host protection was bypassed, and no fake heartbeat was created.
- Remaining live acceptance: authenticated two-user task/review and realtime verification; explicitly authorized email delivery to a real test recipient with inbox confirmation; a compatible host/runner for automatic deadline reminders. Full live Phase 3 completion is not yet certified.
- Existing uncommitted workspace navigation/overview/theme changes were preserved and were not treated as part of this closeout or published automatically.


### 2026-12-16 — Realtime screens, role dashboard and team bulk delete

- The shared settings helper reconciles clean forms on authenticated socket invalidation. Dirty forms show a themed Reload latest notice and retain input. Scope changes/unmounts invalidate queued refreshes. Weekly availability, notification preferences, workflow settings, personal availability, profile and task editors now use this behavior. Creation availability and attachment metadata also reconcile socket changes without tab-focus polling.
- Team dashboard rollups use existing server-authorized team-task APIs. Members see their own assignments; scoped managers see their permitted staff. Completion, pending, due-date overdue, QA-stage, estimates, scheduled segment minutes and daily task-count charts use real responses. Failed team loads stay unavailable rather than presenting zero totals. The existing secured QA queue supplies actual reviewer work separately from development assignments.
- Context menus now have exclusive ownership across page, row, text and nested screen menus. Handled native events do not open the global fallback a second time.
- Team bulk recycle-bin action uses one authenticated transaction. Every selected ID must belong to the requested team and be authorized before any row is soft-deleted; mixed/foreign/stale selections roll back. Audit rows retain the authenticated actor. Other schedules are preserved. Bulk reflow is not implemented; existing individual preview/commit remains available.
- Verification: 245 workspace HTTP checks on SQLite memory; 113 authenticated QA/notification checks on SQLite memory; 22 team settings/dashboard React checks; 12 realtime form/menu/bulk React checks; realtime client lifecycle checks; 7 middleware invalidation-scope checks; PHP syntax and TypeScript checks passed. Test limiter counters use array storage and the reflow test clock is fixed so preview tokens do not expire at a minute boundary.
- Production bundling uses a clean temporary Vite configuration and a fresh temporary output directory. The repository's pre-existing custom npm init/obfuscated Vite startup is not executed by this verification. Existing use-client, chunk-size and runtime auth-map warnings are non-blocking.
- No migrations, environment/secrets changes, destructive database operations, production writes, push or deployment were performed for this increment. A live cross-account verification after deployment remains necessary. These dashboard additions do not certify the rest of roadmap Phase 5 (capacity reports, exports and wider hierarchical reporting).
