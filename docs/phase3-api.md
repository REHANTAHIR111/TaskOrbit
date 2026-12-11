# Phase 3 API contract — QA workflow and notifications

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

Events have a unique event/recipient/channel key. In-app alerts and email outbox records are inserted transactionally. A normal authenticated HTTP response can drain up to three committed messages after response termination, so event mail does not require a server-to-server hosting callback. The same leased command can run through Laravel scheduling on a host with cron. Only committed, still-visible notifications are sent; retries never create a second outbox record. SMTP delivery is at-least-once (an SMTP acknowledgement followed by worker failure cannot guarantee exactly-once delivery). Upcoming/overdue reminders stay dormant until a reliable scheduler/runner is verified; no browser timers pretend to be a scheduler.

## Verification boundary

Regression fixtures use isolated SQLite in memory, never the configured application database. SMTP tests use Laravel mail fakes. Deployment and real email delivery require the hosting runner and existing live mail configuration; no environment secrets are changed by this phase.
