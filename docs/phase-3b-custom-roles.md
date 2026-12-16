# Phase 3B: custom roles

The workspace Owner opens Team Settings → Custom roles. Create a role, select a workspace/department/team scope type, choose supported actions and review the permission preview. Grant it to an active workspace member for a specific scope. Editing shows affected people/scopes; archiving revokes all grants while retaining the role and audit history.

Custom permissions are additive. Existing built-in Owner, Admin, Manager, Lead and Member permissions remain intact; a custom role does not restrict an existing built-in role. Only Owners can create, edit, archive or grant custom roles. Membership managers can change ordinary scoped memberships, never promote a manager/lead or grant ownership. Assignees and reviewers still require eligible team membership, independence and existing scheduling/workflow validation.

API permissions are checked against the current active membership and live grants. Team grants never apply to siblings. Department grants apply to child teams. Archived roles and revoked grants stop authorizing immediately. Revoking workspace membership removes custom grants. Role versions prevent stale edits, grants and archives. Mutations and audit records share transactions and workspace locks. Authenticated socket invalidations reload clean views; dirty role drafts are preserved with a reload notice.

## Database and deployment

Run the non-destructive migration `php artisan migrate --path=database/migrations/2026_12_16_000001_create_workspace_custom_roles.php` on the intended environment before using Roles. It adds `workspace_custom_roles` and `workspace_custom_role_grants`; existing memberships and task data are retained. The migration has been applied locally. No live deployment or environment changes were made.

## Verification

- `php tests/Support/workspace_roles_regression.php`: authenticated role CRUD, grant boundaries, stale writes, revocation, archive, task editing/completion and scheduling separation using SQLite memory only.
- `php tests/Support/workspace_access_regression.php`: existing workspace, task, scheduling and personal-data protections.
- `php tests/Support/qa_workflow_regression.php`: QA routing, independent reviews, custom review assignment and rejection of completion without permission.
- `node tests/Support/task_ui_regression.cjs --roles`: role editor, impact preview, permission toggles, save, revoke, dirty draft preservation and access loss.
- TypeScript and a production bundle using a temporary clean Vite configuration. Live socket transport requires separate environment verification; mocked UI invalidations do not prove live delivery.
