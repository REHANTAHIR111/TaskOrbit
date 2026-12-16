# TaskOrbit team and QA workflow blueprint

## Primary goal

Managers can assign and schedule work for their teams, contributors can submit work to QA, and reviewers can approve or return it with feedback. Personal tasks, schedules and recycle bins continue to work for existing accounts.

### Workspace navigation and settings

- Keep one Settings entry group for Profile, Working hours and Team settings. Individual use requires no workspace or separate personal settings area.
- Workspace navigation separates Overview, Team tasks, QA queue and authorized Activity from Team Settings: People and roles, Departments and teams, Scheduling and availability, Workflow and QA rules, and Notifications. These are persistent sections, not sequential setup steps.
- The overview uses existing authorized team-task endpoints. My assignments contains the signed-in member's open assignments; managed teams show open estimates per member. Failed loads are unavailable, never zero. Estimates are not available capacity or cross-workspace occupancy.
- Workspace IDs remain in section links. Creation, invitations, approval, scoped grants, inherited hours, workflow publishing, notification preferences and task delete/restore reflow retain their existing APIs and behavior.
- The advanced features, capacity reporting, exports and verification described in the later phases remain planned. This navigation change does not mark those phases complete or reduce their scope.

## Phase 0 — Establish the baseline

**How this serves the primary goal:** A tested baseline makes it possible to distinguish new organization behavior from existing personal scheduling behavior.

The original `TaskOrbit — Complete Architecture.txt` describes a personal productivity roadmap. This blueprint sequences the newer organization requirements around the existing implementations of that roadmap. It is based on the local `main` working tree at `c8a182c`, including the uncommitted calendar and sidebar work.

| Existing capability | Evidence and contract to preserve |
| --- | --- |
| Session identity | `app/Http/Controllers/Api/UserController.php` (`login`, `logout`, `session`) and `app/Http/Controllers/SocialAuthController.php` (`callback`) use Laravel sessions. `DefaultLayout.tsx` checks `account/session`. Browser storage is a compatibility cache for display and existing routes. |
| Personal ownership | `routes/api.php` and `AuthorizeTaskWorkspace::handle` enforce session, ownership and bulk ID checks for the task APIs. The middleware forces `user_id` to the authenticated account and serializes scheduling mutations. |
| Scheduling | `TaskSchedulingService::allocate`, `allocateManual`, `allocateBackward`, `hasOverlap` and `availabilityReport` work with dated segments. `TaskController::store`, `update` and `previewTaskSchedule` handle working windows, collisions and edit previews. Explicit manual scheduling works with missing or inactive availability. |
| History and completion | `TaskActivityObserver` records authenticated actor and changes. `AuthorizeTaskWorkspace::schedules` captures segment changes. `TaskController::setCompletion` uses `completed_at`. `status`, completion and `due_date` have different meanings. |
| Delete, reflow and restore | `TaskController::destroy`, `multidelete`, `previewRestore`, `restoreData` and `restoreMultiData` keep schedule previews and work in transactions. `Task` soft deletes, and `task_segments` cascade only on permanent deletion. |
| Workspace UI | `router/routes.tsx`, `DefaultLayout.tsx`, `WorkspaceDrawer.tsx` and `WorkspaceLink.tsx` provide routes and contextual drawers. `Index.tsx` and `Calendar.tsx` consume personal tasks, settings and segments. `ApiCalls.ts` supplies the existing JSON and CSRF conventions. |

Use the existing Laravel `Route::middleware`, request validation, policies, Eloquent relationships and `DB::transaction` patterns for new routes. Use the existing React router, workspace shell, form controls and feedback patterns on the client. Preserve task IDs, dates, allocation and delete/restore payloads. Use explicit authorization and scope instead of a global mutable workspace context or a browser role check.

Baseline results on the current local tree: 36 session/ownership/activity checks, 23 scheduling/reflow checks, and the calendar mutation regression passed against in-memory SQLite. The 27 React UI checks, dashboard calculations, and TypeScript check passed. Vite built a production bundle using a clean temporary config with output outside the repository. This bypassed the repository build entry points containing unreviewed obfuscated code. These results do not establish MySQL concurrency, real browser drag, or the live release workflow.

## Phase 1 — Workspace and permissions foundation

**How this serves the primary goal:** An owner can set up a real organization, authorize department and team managers, and bring in staff before any team task data is introduced.

- **Schema.** Add `workspaces`, `workspace_memberships`, `departments`, `department_memberships`, `teams`, `team_memberships`, `workspace_invitations` or join requests, and `workspace_events`. Reference accounts by the same unsigned bigint type as `users.id`. Index active memberships by user and scope, unique `(scope_id, user_id)` grants, and audit by `(workspace_id, created_at)`. Enforce consistency between a team's department and workspace and require an active parent workspace membership for scoped grants. Archive resources and revoke grants with audit history. No existing-task or personal-settings backfill is needed.
- **Authorization.** Validate the session and scope at every organization endpoint. Use separate policies for workspace, department, team and membership management. Scope collection queries as well as object lookups. Evaluate permissions through active grants on the relevant resource, even when an account belongs to several workspaces. Scoped managers cannot grant roles outside their own management scope. Preserve at least one active owner.
- **Usable first slice.** Add a workspace picker with Personal as the default and an organization area for creating a workspace, departments and teams, managing authorized membership and assigning scoped roles. Use expiring, single-use invitations attached to a workspace, redeemed by a signed-in account with an owner/admin approval step. Keep invitation tokens hashed and out of activity payloads. Departments and teams can be marked for QA routing in a later phase. Existing personal create/edit/settings routes stay available.
- **Feedback.** Show invalid/expired invitations, pending membership, empty departments, actionable authorization errors and confirmation for revocations. Audit the authenticated actor, affected scope and before/after changes transactionally.
- **Acceptance.** An owner creates two departments and teams, adds a real account, and sets a manager for one department and a lead for one team. The manager and lead can manage their own scope while access to sibling scopes and another workspace is denied. The API rejects an unauthenticated request, mixed-scope IDs, unauthorized role escalation and last-owner removal. Revocation takes effect on the next request. An isolated database populated with existing personal tasks, segments and settings has the same records after the additive migrations. Personal regression checks and the production bundle pass.

### Starting permission model

| Grant and scope | Permission |
| --- | --- |
| Workspace owner | Manage all workspace structure and grants, including owner changes subject to preserving an owner. |
| Workspace admin | Manage departments, teams, membership and defaults throughout the workspace. Owner grants are reserved for owners. |
| Department manager | Manage the department's staff grants, teams, schedules and reports within that department. |
| Team manager or lead | Manage eligible team membership, assignments, team schedule and team reports inside that team. |
| Team member | See assigned tasks and team-visible work, update their assigned work through permitted workflow actions, and submit it for QA. |
| QA lead / QA reviewer | QA leads manage the designated QA queue and assign reviews. QA reviewers act on reviews assigned to them. These grants apply only to tasks formally routed to their QA team. |

The later phases add the capabilities in this matrix as their resources become available. Task delete/restore, reassignment, report exports and QA stage changes all require their own action permission. An organization grant never grants access to a person's private tasks.

## Phase 2 — Team assignment, availability and scheduling

**How this serves the primary goal:** A manager can create and assign work that fits real availability while the member keeps a coherent schedule across personal and team work.

- **Backend and data.** Add organization/team scope, creator and assignee to the existing task record with additive nullable references and indexes for team/assignee filters. Define a personal task by absent workspace scope. Keep the legacy personal `user_id` meaning and audit every existing personal query before introducing org tasks. Persist assignment history and estimated minutes. Use the existing `task_segments` relation and add scheduling context only as needed for immutable timezone and UTC interval interpretation of new allocations. Use separate organization task endpoints and policies. Reuse the allocator and validation via an explicit scheduling context carrying actor, assignee, workspace and effective availability. Separate quota/capacity from collision checking.
- **Settings and precedence.** Resolve each policy field from team override, then department default, then workspace default. Unset means inherit. Replacing a list and explicitly clearing it are distinct. Named holiday/non-working exceptions layer by date, with narrowing exceptions applied by default. Apply member availability and dated exceptions last within team boundaries. Extending hours or reopening holidays requires explicit authorized approval. If no valid schedule resolves, explain automatic scheduling is unavailable and offer manual dates and times. Validate internal timing and conflicts for manual saves. Keep existing personal availability semantics.
- **Capacity and concurrency.** Treat each assignee as the scheduling resource. Cover their personal and assigned occupancy across permitted workspaces while showing callers only an unavailable time for private work. Acquire assignee locks in stable order for reassignment and re-check conflicts under lock. Reflow can move only authorized tasks. A preview and commit must use the same scope, settings and schedule snapshot. Deadline and priority affect suggestions and allocation where the policy calls for it. New work cannot change stored historical wall-clock dates.
- **Frontend.** Use the existing task form and drawers for department, team, assignee, priority, deadline, duration and mode. Show a preview with effective availability, impact and affected scope before reflow. Keep the current personal entry points available. Show actual suggested slots or a clear manual alternative.
- **Acceptance.** Test assignment/reassignment, each inheritance level, all-day holidays, breaks, multiple days, daylight saving boundaries, overlap against private time, shared capacity and two competing writes. Invalid or stale saves leave assignments and every segment intact. Existing personal edit, calendar move, deletion, restore and reflow checks still pass.

## Phase 3 — QA workflow and notifications

**How this serves the primary goal:** Tasks move through development and review with clear responsibility, feedback and timely notifications.

- **Backend and data.** Add versioned workflow definitions, states and allowed transitions for each workspace/team, with a default development-to-QA workflow. Store task state and active QA review separately from assignee. Route only to a designated QA team in the same workspace. Validate stage, actor, membership and expected task version in one transaction. Write activity with actor, state change, timestamp and feedback. Reject QA submissions without an authorized route, and reject a failed review without feedback. Link approved work to a configurable completion rule. The QA queue must cover backlog, assigned, in progress, blocked, ready, in review, rejected, approved and completed work.
- **Notifications.** Persist per-recipient notifications and preferences with a uniqueness key for event, recipient and delivery type. Emit after a successful transaction or use the same transaction for in-app delivery. Notify on assignment, reassignment, significant updates, deadlines, QA transitions and completion. Implement upcoming/overdue reminders only after verifying a host scheduler or other reliable runner. Check task visibility at notification read and when following its link.
- **Frontend.** Add permission-aware transitions, QA queue and review assignment, feedback form, status timeline, notification inbox and read/unread actions. Make review status and developer assignment visible at the same time.
- **Acceptance.** Run the full assign → work → QA → reject → fix → approve → complete path with distinct accounts. Deny unauthorized and stale transitions. Audit every successful action once and deliver one relevant notification per recipient. Confirm retries and rolled-back changes cannot create duplicate alerts.

## Phase 4 — Advanced task options and private files

**How this serves the primary goal:** Teams can send complete instructions and supporting material with the work they assign.

- **Backend and data.** Add scoped task comments, attachment metadata, checklist items, parent/subtask relations, tags, dependency edges, templates, workflow requirements, visibility rules and typed custom fields. Use unique indexes for tag/dependency links and reject cycles and cross-workspace relationships. Keep comments and instructions distinct from audit metadata. Derive counts from existing records where practical.
- **Frontend and storage.** Start with the basic task form. Expand advanced fields on request. Store file content on private storage, validate count/type/size, use generated paths, authorize every download against the task, and handle upload/delete failure without orphan records. Prefer existing Laravel validation and storage plus the current frontend components. Show upload progress and actionable validation for invalid or missing files.
- **Acceptance.** Support multiple attachments with repeatable validation and error recovery, and prove that another workspace or a revoked member cannot retrieve them. Test dependency cycles, template scoping, saved preferences, comments and private-task visibility across list, detail, calendar and search.

## Phase 5 — Team dashboard, reports and hierarchical settings

**How this serves the primary goal:** Leads can spot bottlenecks and capacity limits, and contributors can find their next work and reviews.

- **Backend and data.** Build scoped reporting queries over assignments, `task_segments`, time policies, QA reviews and activity. Calculate scheduled time from segment minutes and occupied time from the union of intervals. Define estimated versus scheduled versus completed time explicitly. Add a derived aggregate only if queries and indexes cannot meet measured needs. Exports must use the same access rules as the visible report.
- **Frontend.** Add views for my assignments, team workload/capacity, department status, overdue work, QA and awaiting review, recent completions and activity. Reuse the existing dashboard and calendar components. Provide organization, department, team and personal settings surfaces that show where each inherited value comes from, along with eligible overrides and clear save feedback.
- **Acceptance.** Fixture reports reconcile with stored segments and assignments. Members see their authorized workload only, while managers see authorized rollups. Verify empty, loading, partial failure and revoked access, and keyboard, mobile and theme behavior.

## Phase 6 — Verification and rollout

**How this serves the primary goal:** A staged rollout protects existing users and checks the complete team workflow on the target stack.

- Verify policies via HTTP with separate accounts and a cross-workspace access matrix. Exercise complete personal and organization scheduling lifecycles, transactional rollbacks, reminder deduplication, private downloads, and browser smoke tests. Use isolated MySQL for FK/index, schema parity and concurrency checks. SQLite provides a fast baseline for business rules.
- Verify PHP syntax, TypeScript, real UI interactions and production bundling. Use non-destructive release sequencing with a schema backup and additive migrations applied before exposing dependent features. `docs/deployment.md` and `scripts/deploy_ftps.py` document that FTPS does not run database migrations. Validate and exercise the actual build workflow before a release; the local clean-config bundle is a separate check.
- Keep the older roadmap's focus mode, personal planning, broader insights and backup/export work separate from this transformation. Each phase should centralize useful success, validation, error, loading and confirmation feedback without disclosing internal errors or unrelated tenant information.

## Dependency decisions

- Reuse installed and used Headless UI, Lucide React, FullCalendar, ApexCharts, the custom task table and existing feedback components. They cover the current first phase without adding dependencies.
- `date-fns` and React Hook Form are declared. No adoption is needed for Phase 1. Consider them only if the inherited schedule or larger forms benefit and behavior can be verified. Laravel validation remains authoritative.
- shadcn/ui, Radix UI, Recharts, TanStack Table, Sonner, Zod and Motion are outside the first phase. The project already has functional alternatives for the relevant controls, charts and interactions. Evaluate a replacement only against a specific unmet requirement.

## Approval point

This blueprint is the reviewable Phase 1 proposal. The older architecture document asks for explicit approval before implementation, and the newer brief refers to an approved foundation. Approval covers Phase 1 only. Team task mutations, workflow and notifications depend on that foundation and are separate implementation phases.

### Manual repeated-hour API choices

Team creation accepts optional `start_occurrence` and `end_occurrence`; schedule edits accept these under `schedule`. Each is nullable or `first`/`second`. For a repeated local minute, first chooses the earlier UTC instant and second the later instant. Without an explicit choice, ambiguous times remain invalid. Choices do not make nonexistent local times valid, bypass ownership/conflict checks, or change automatic allocation. The UTC planner applies these choices when the assignee timezone differs from the canonical application timezone; ambiguous canonical storage remains restricted until legacy consumers support it.

Verification: `php tests/Support/zoned_task_planner_regression.php` checks distinct instants and invalid/gap rejection; `php tests/Support/workspace_access_regression.php` checks authenticated creation and persisted UTC timestamps using SQLite in memory.
