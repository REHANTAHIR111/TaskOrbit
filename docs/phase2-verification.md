# Phase 2 verification — team assignment, availability and scheduling

Phase 2 acceptance: complete for the current project configuration. Verified locally on 2026-12-08. This record covers the current TaskOrbit configuration, whose canonical application timezone is Asia/Karachi. It does not certify deployment to live hosting.

## Acceptance evidence

| Requirement | Implementation and evidence |
| --- | --- |
| Authenticated team task ownership | WorkspaceTaskAccess and workspace-scoped routes enforce active membership, management scope and eligible assignees. workspace_access_regression.php exercises separate owner, manager, lead, member and outsider accounts, including personal-data isolation. |
| Assignment and reassignment | WorkspaceTaskController uses authenticated actors, stable assignee locking, expected-assignee checks and workspace events. API and isolated MariaDB regressions verify reassignment and stale writes. |
| Workspace, department, team and member availability | TeamSchedulePolicy resolves inheritance and field sources. Weekly schedules, common-hour overrides, member overrides and explicit clearing are tested by policy and HTTP regressions. |
| Dated exceptions, holidays and breaks | Narrowing exceptions layer across scopes. HTTP and zoned availability regressions exercise partial-day and full-day exceptions, holidays, breaks and mixed weekly schedules. |
| Timezones and DST | Member timezone selectors and assignee timezone guards feed UTC allocation. New segments preserve source timezone and immutable UTC endpoints. Regressions cover gaps, repeated hours, fractional offsets, skipped dates, explicit first/second manual occurrences, multi-day allocation and existing schedule preservation. |
| Shared personal/team capacity | Allocators account for the assignee's personal and team occupancy. Private work blocks time without exposing its details. API and MariaDB checks cover competing personal/team allocations. |
| Workspace delete/restore with reflow | Scoped preview/commit validates signed schedule snapshots and current policy under locks, preserves duration/order, excludes unauthorized/manual/completed work, and rolls back failed plans. API and MariaDB checks cover stale previews and lock waits. |
| Deadlines and stale edits | Existing deadlines remain enforced when omitted by clients. Task deadline, priority and completion constraints participate in the edit snapshot. HTTP checks verify rejection without changing saved segments. |
| Frontend integration | Shared task editor, themed assignee controls, hours-based duration, attachments, timezone-aware schedule listing and expandable segments are connected to scoped APIs. React regressions exercise real components. |
| Personal calendar compatibility | calendar_regression.php verifies ownership, multi-day moves, stale state, activity, breaks, holidays, overlap and completion. manual_scheduling_regression.php covers 25 manual/automatic scheduling and reflow cases. |
| Non-destructive database changes | Additive workspace and UTC-context migrations are exercised on isolated databases. UTC migration regression compares historical segment values before and after migration. No reset or wipe command was used. |

## Executed verification

- `php tests/Support/workspace_access_regression.php`: 233 authenticated HTTP checks passed using SQLite in memory.
- `node tests/Support/task_ui_regression.cjs`: 73 React UI checks passed using jsdom and in-memory API fixtures.
- `php tests/Support/team_schedule_policy_regression.php`: workspace/department/team/member precedence and isolation passed.
- `php tests/Support/manual_scheduling_regression.php`: 25 checks passed using SQLite in memory.
- `php tests/Support/calendar_regression.php`: calendar mutation regression passed using SQLite in memory.
- Local-time resolver, zoned availability and UTC planner regressions passed.
- `scripts/test-isolated-mariadb.ps1`: real competing-write and forced lock-wait checks passed on a separately initialized temporary MariaDB instance, including creation, settings, edit, restoration, reassignment and reflow. The instance and its verified temporary data directory were removed by the runner.
- PHP syntax checks passed for modified scheduling controllers/services.
- Final `npm run build` (`tsc && vite build`): passed with exit code 0. Vite transformed 3,011 modules and generated the production manifest and assets in `public/build`, including the timezone-aware team schedule listing.

## Authenticated browser observations

A loopback-only server and disposable SQLite fixture were used, with no application database writes:

1. Password login succeeded; workspace and team selection opened the task listing.
2. A manual task in New York's repeated hour saved using the second occurrence and opened in the shared editor.
3. Native time input synchronization was corrected and retested: editing to 01:45 with 0.25 hours produced a 01:45–02:00 preview and persisted the new duration.
4. Delete-only moved a task to the team recycle bin; restoring saved times returned it to the list.
5. Deleting an automatic 09:00–10:00 anchor previewed and committed moving its successor from 10:00–11:00 to 09:00–10:00. The successor editor confirmed the saved result.
6. Restoring that anchor with reflow previewed and committed moving the successor back to 10:00–11:00. The successor editor confirmed the saved result.
7. The browser tab and fixture server were closed; the exact temporary fixture database/session directory was verified and removed.

## Operational boundaries

The canonical application timezone remains unchanged. Assignee timezones may use DST; existing ambiguous legacy wall-clock rows or an administrator changing the canonical timezone require explicit data interpretation rather than silent conversion. Such unsafe legacy cases are rejected. This preserves historical schedules.

Build warnings about dependency module directives, existing chunk sizes and the legacy map image are separate from build failure. No new dependency, environment secret, production database setting or live deployment was required for this work.
