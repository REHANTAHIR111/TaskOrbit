# Phase 3 API contract â€” QA workflow and notifications

All routes use the existing authenticated browser session and CSRF protection. Actor IDs come exclusively from the session. Organization resources are workspace-scoped; inaccessible resources return 404, action permission failures 403, stale versions 409, and invalid workflow/feedback 422. Existing personal scheduling contracts remain unchanged.

## Workflow configuration

- GET /api/workspaces/{workspace}/teams/{team}/workflow: current immutable definition, default template, eligible QA teams and management permission.
- POST same route: managers publish a new version using name, qa_team_id, completion_rule (manual or on_approval), optional state labels, and expected_version (0 for initial publication). Existing tasks retain their definition version. State keys and allowed transitions retain the default QA security semantics; labels are configurable. Transitions cannot bypass review approval or reopen completed work implicitly.
- GET /api/workspaces/{workspace}/teams/{team}/tasks/{task}/workflow: task state, optimistic version, developer assignee, active review and assigned reviewer, authorized actions and chronological actor/feedback history. For an unconfigured team returns enabled=false.
- POST same route: target state, expected_version, optional feedback. All validation, review creation, completion changes, activity and notification insertion occur in one locked transaction. Repeating a successful request with its old version returns 409 without another event.
- POST /api/workspaces/{workspace}/qa/reviews/{review}/assign: reviewer_id, expected_version. Only authorized QA managers can assign an active member of the designated QA team; developers cannot review their own work.
- GET /api/workspaces/{workspace}/qa: paginated source/QA queue (page, state, search). Source managers/assignees see authorized development work; QA reviewers see reviews formally routed to them, QA leads see their designated team's queue. No cross-workspace or private task exposure.

Default stages: backlog, assigned, in_progress, blocked, ready, in_review, rejected, approved, completed. Submission opens a numbered review round. A rejected review requires feedback. Approval requires an assigned authorized reviewer. The developer assignee remains unchanged by QA routing. Manual completion is allowed only after approval; on_approval completes in the same transaction. Reopening preserves historical rounds and clears completion explicitly.

## Notifications

- GET /api/notifications?page=1&unread=1: current recipient's visibility-filtered in-app inbox, unread count and pagination.
- POST /api/notifications/{id}/read: read=true/false; only the recipient may change it and task visibility is rechecked.
- GET/POST /api/workspaces/{workspace}/notification-preferences: own in_app/email booleans and assignment/updates/workflow/deadlines categories. No client-supplied recipient ID.

Events have a unique event/recipient/channel key. In-app alerts and email outbox records are inserted transactionally. A normal authenticated HTTP response can drain one committed outbox row after response termination, so event mail does not require a server-to-server hosting callback. The same leased command can run through Laravel scheduling on a host with cron. Only committed, still-visible notifications are sent; retries never create a second outbox record. SMTP delivery is at-least-once (an SMTP acknowledgement followed by worker failure cannot guarantee exactly-once delivery). Upcoming/overdue reminders stay dormant until a reliable scheduler/runner is verified; no browser timers pretend to be a scheduler.

## Scheduled deadlines

`workspace:deadline-reminders --limit=200` runs every minute before the email outbox command. A verified runner requires two observed ticks 40–130 seconds apart; duplicate immediate invocations cannot verify it. Health expires after 180 seconds and a stale or backwards clock requires verification again. `reminders_active` in preferences reports this observed health, not a configured boolean.

Each active, incomplete, non-deleted workspace task emits one due-today event on its assignment's local due date and one overdue event once that date has passed. A date-only deadline remains pending through its local calendar day, including DST changes. No reminders are generated for private tasks or invalid stored timezones. The unique task/kind/due-date key, event and recipient notifications commit together; changed deadlines have a new key. System events use a nullable actor and display **System**, never an invented user. Recipient visibility and category/channel preferences remain enforced.

On a scheduler-capable host use cron to execute `php artisan schedule:run` every minute; locally keep `php artisan schedule:work` running. Normal browser visits only drain event email; they do not activate time-based reminders. If the host cannot run scheduled commands, event notifications work but timed reminders correctly remain inactive.

## Verification boundary

Regression fixtures use isolated SQLite in memory, never the configured application database. Mail tests use the installed in-memory ArrayTransport. Deployment and real email delivery require the hosting runner and existing live mail configuration; no environment secrets are changed by this phase.

HTTP delivery correction (2026-12-12): the visible walkthrough exposed a Windows console terminal-detection timeout during post-response email delivery. HTTP termination now invokes the delivery service directly (one outbox row, SMTP timeout retained); the scheduled CLI command reuses that service and keeps its batch limit. No Artisan command or console formatting runs from HTTP. No response parser workaround or environment change was introduced.

Team task create/update scheduling failures retain HTTP 422 and {success:false,message}. Single-day automatic day-off and holiday rejections now identify the date/effective schedule and corrective action. Capacity failures explain the requested duration/date boundary; manual conflicts explain the free-time requirement. Existing allocation and reflow rules are unchanged.
