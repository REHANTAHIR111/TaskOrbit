# Phase 3 — QA workflow and notifications

Status: implementation in progress, approximately 90%. This percentage describes roadmap work, not live deployment readiness.

## Steps

1. Contract and additive schema: implemented. The new migration has been applied to the verified localhost TaskOrbit database; hashes of existing task, segment and assignment rows were unchanged.
2. QA workflow/security: implemented. Immutable per-team versions, designated same-workspace QA routing, independent reviewer assignment, optimistic task versions, feedback, completion rules, and actor history are connected to authenticated APIs.
3. Event notifications: implemented. Recipient preferences and in-app/email outbox rows are transactional and deduplicated. Normal authenticated HTTP responses can drain three committed email messages after response termination, with visibility checks, timeout, leases and retries. This accommodates the documented free-host callback restriction without bypassing it.
4. Frontend: connected. Workspaces has QA queue, workflow and notification preference pages; team listings and the shared editor open the QA workflow drawer. The inbox has read/unread actions and the header has an unread badge. Existing glass/light/dark tokens and shared controls are reused.
5. Deadline reminders and final audit: in progress. An actual isolated scheduler process is being verified before adding upcoming/overdue automation. No unverified scheduler is presented as active.

## Evidence executed

- `php tests/Support/qa_workflow_regression.php`: 110 authenticated HTTP/notification checks passed on SQLite memory, including the real HTTP termination path with the existing in-memory mail transport.
- `php tests/Support/workspace_access_regression.php`: 233 existing workspace HTTP and private-data isolation checks passed on SQLite memory.
- `node tests/Support/task_ui_regression.cjs`: 129 React UI checks passed with in-memory API fixtures, including reviewer assignment and stale asynchronous task responses.
- PHP syntax checks passed for Phase 3 services, controllers, middleware, command, migration and routes.
- `php tests/Support/generate_migration_contracts.php`: 19 contracts generated exclusively against SQLite memory.
- `php tests/Support/deployment_schema_regression.php`: fresh/imported schema, partial Phase 3 recovery, repeat deployment and incompatible-schema rejection passed.
- `php tests/Support/deployment_migration_regression.php`: trusted deployment marker, error isolation, retries and locking passed without a database.
- `scripts/test-isolated-mariadb.ps1 -RegressionScript tests/Support/mysql_deployment_schema_regression.php`: full chain and imported-history data preservation passed on a separately initialized temporary MariaDB instance; cleanup completed.
- Browser fixtures rendered actual React components with local API data in desktop dark/light and exact 390px mobile viewports. Screenshots were inspected; a narrow mobile inbox column was fixed and rerendered.
- A production build passed during integration; a final build is required after the remaining changes.

## Boundaries

Tests did not send real email, use live application data, or change `.env`/secrets. SMTP delivery to a real recipient is not certified by an in-memory transport test. Live migration/deployment is not certified by a local build. A real periodic runner is required for time-based reminders; browser visits alone are not treated as a scheduler. Ordinary event emails can use the bounded request-termination fallback.
