# Phase 4 — advanced task options and request intake

Status: implemented; automated checks and authenticated local browser UI smoke verification pass. Next phase has not started. Cross-account socket delivery remains a separate unverified integration boundary.

## Task workflow

Personal and team Create/Edit use the same themed task tools. Custom fields/templates are configured directly through Customize in the modal header. Task forms retain normal bordered controls and responsive label-above-control layouts. Task Name spans the available width; Edit duration/due date share a responsive metadata row. Comments have a separate, spaced submit action.

Create/Edit panels share a 740px desktop width and full-screen maximize/restore controls. Resizing preserves draft state. Edit Save/Cancel is attached outside the scrolling body. Description, related work, attachments and comments use flat sections; QA/notification controls remain secondary expandable settings. There is no duplicate Advanced heading or required separate task-options module.

Supported options: instructions/acceptance criteria, tags, checklists, existing-task subtasks/dependencies, typed custom fields, reusable templates, visibility, QA evidence/checklist requirements and per-task notification preferences. Templates include title, description, estimated hours and advanced defaults. Each linked subtask keeps its own assignee, schedule and completion status.

Initial advanced details are saved atomically with personal/team task creation. The main Edit Save action saves pending advanced details/comments before the normal task update. Advanced and core scheduling updates use separate secured requests; if a later core save fails, already-saved advanced changes remain saved and the modal stays open. Server invalidations refresh authorized data and preserve dirty drafts with a reload notice.

## Access and storage

Migration: `2026_12_16_000002_create_advanced_task_resources.php` adds metadata, links, comments, field definitions/templates, request forms and versioned submissions. No existing task data is destroyed.

All reads/writes use server-authenticated identity and existing scoped permissions. Private tasks are restricted to the assignee and built-in managers. Related tasks require matching tenancy and appropriate access; cycles and multiple subtask parents are rejected. Pending/deleted prerequisites block completion and QA handover. QA handover also enforces required checklist items and evidence files.

Custom field types: text, number, date, checkbox and single select. Archived values remain readable and cannot be rewritten. Task/configuration versions reject stale writes. Comments and attachment add/remove events record authenticated actors. Protected QA review freezes evidence mutations. Attachment removal metadata/history is transactional; private file cleanup runs after commit and logs failures.

Files use the private disk, with authentication and permission checks on each download. Routed QA reviewers/managers have read-only evidence access; unrelated users and reviewer mutations remain denied. Upload validation enforces supported MIME types, 10 MB per file and 20 files per task. Upload progress/errors and retries remain in the task screens.

## Request intake

Workspace → Request forms allows authorized managers to choose a team, publish a scoped form and review requests. Supported custom fields and their requirements are snapshotted with each form version. Existing submissions retain their original version/fields even when forms change or are archived.

External access is explicitly off by default. Published external links expose only safe form metadata, accept only supported submitted fields, are rate-limited and never expose member directories or private tasks. Anonymous submitters cannot forge an authenticated actor. Submissions create reviewable requests, not automatic assignments or schedules. Reviewing/dismissing is manager-only and conflict-checked. Normal task creation follows review. Source integrations/unattended intake remain later roadmap work.

## Document → task

Shared task tools extract PDF text, OCR scanned PDFs/images, read Word DOCX paragraphs and parse TXT/Markdown/CSV/JSON. Legacy `.doc` must be converted to `.docx`. OCR options: English, Urdu or both; model/language packs download on first use. Documents are processed in the browser. PDF fonts/CMaps/WASM/workers are bundled and respect the public asset prefix.

Extraction includes progress/cancellation, warnings, original text, checklist review and editable title/description/duration preview. Apply fills an unsaved draft; the normal Save action remains necessary. File cap: 10 MB. PDF cap: 20 pages, at most 10 OCR pages. Image cap: 16 megapixels. DOCX expansion cap: 32 MB/2,000 entries. Text cap: 100,000 characters. CSV/JSON supports up to 100 draft candidates; one selected draft is applied at a time.

## Final audit fixes

- Moved initial advanced-details middleware onto the personal task creation routes, with atomic rollback tests for personal/team creation.
- Unified attachment read authorization with routed QA task access, while retaining edit restrictions; exposed read-only evidence files in the QA workflow screen.
- Added transactional authenticated attachment-removal activity and post-commit private-file cleanup.
- Added default description editing/saving to inline templates.
- Added public-form opt-in, stale version, actor-forgery and preserved-history checks.

## Verification

All database regression helpers explicitly use SQLite `:memory:`. They do not write persistent databases or prove real MySQL concurrent-write behavior.

- Advanced task/intake/access HTTP regression: 92 checks pass.
- QA workflow/notification/evidence regression with Phase 4 installed: 143 checks pass.
- Existing workspace/ownership regression: 245 checks pass.
- Existing task UI regression: 167 checks pass.
- Focused advanced-task UI/realtime checks: 35 pass, including inline template description persistence.
- Real generated PDF/DOCX/image/scanned-PDF OCR and cancellation checks: 8 pass (Node adapter harness).
- PHP syntax, TypeScript and production build checks pass (non-blocking bundle-size warning). Final local assets include the audited QA evidence display/protection.

Authenticated local browser verification completed after manual login:
- Personal Create: extracted pasted document text, edited preview title, applied the reviewed draft and discarded it without creating a record.
- Personal and team Edit: real existing task data loaded, bordered fields and attached Save/Cancel footer rendered; maximize/restore worked.
- Comment submit spacing measured 12px between textarea and button.
- Team Create: shared advanced fields, attachments and header tools rendered; full-screen mode worked.
- Desktop dark and 390px mobile light layouts inspected; mobile fields stacked with the attached footer accessible. Original dark theme and default viewport restored.
- No browser console errors were captured. No existing task data was changed.

This is a UI smoke check, not a browser persistence or cross-account socket test. Actual PDF/DOCX/OCR execution remains covered by the extraction harness, not by browser file uploads in this smoke run. Component transport tests do not substitute for real cross-account socket delivery. No live deployment or environment/secret changes are part of this audit.
