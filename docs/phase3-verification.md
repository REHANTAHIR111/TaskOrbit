# Phase 3 â€” QA workflow and notifications

Status: Phase 3 implementation and local verification complete (100%). This is not a claim of live deployment or real-recipient SMTP verification.

## Steps

1. Contract and additive schema: implemented. The new migration has been applied to the verified localhost TaskOrbit database; hashes of existing task, segment and assignment rows were unchanged.
2. QA workflow/security: implemented. Immutable per-team versions, designated same-workspace QA routing, independent reviewer assignment, optimistic task versions, feedback, completion rules, and actor history are connected to authenticated APIs.
3. Event notifications: implemented. Recipient preferences and in-app/email outbox rows are transactional and deduplicated. Normal authenticated HTTP responses can drain three committed email messages after response termination, with visibility checks, timeout, leases and retries. This accommodates the documented free-host callback restriction without bypassing it.
4. Frontend: connected. Workspaces has QA queue, workflow and notification preference pages; team listings and the shared editor open the QA workflow drawer. The inbox has read/unread actions and the header has an unread badge. Existing glass/light/dark tokens and shared controls are reused.
5. Deadline reminders and final audit: complete. Due-today/overdue reminders use assignment timezone, transactional deduplication, recipient preferences and honest System activity. Two real minute ticks are required to activate reminders; stale runners deactivate. A real isolated Laravel scheduler process completed two ticks and the reminder heartbeat was checked.

## Evidence executed

- `php tests/Support/qa_workflow_regression.php`: 110 authenticated HTTP/notification checks passed on SQLite memory, including the real HTTP termination path with the existing in-memory mail transport.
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
