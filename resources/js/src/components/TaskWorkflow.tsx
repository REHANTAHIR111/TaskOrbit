import TaskAttachments from './TaskAttachments';
import { useRealtimeForm } from './Workspace';
import { useCallback, useEffect, useState, useRef } from 'react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { CheckCircle2, GitBranch, History, MessageSquare, Search, ShieldCheck, X, ArrowRight, Settings2, UserRound } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import SelectField from './SelectField';
import TaskRuleFilters, { type TaskRule, type TaskRuleMode } from './TaskRuleFilters';
import TaskSavedViews from './TaskSavedViews';
import TaskTable from './TaskTable';
import TaskBulkReview from './TaskBulkReview';
import { FormSection } from './Workspace';
import { get, post } from '../pages/api/ApiCalls';
import './Layouts/WorkspaceDrawer.css';
import './task-workflow.css';

export const workflowLabels: Record<string, string> = { backlog: 'Backlog', assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', ready: 'Ready for QA', in_review: 'In review', rejected: 'Changes requested', approved: 'Approved', completed: 'Completed' };
const actionLabels: Record<string, string> = { backlog: 'Move to backlog', assigned: 'Assign', in_progress: 'Start / return to development', blocked: 'Mark blocked', ready: 'Ready for QA', in_review: 'Submit to QA', rejected: 'Request changes', approved: 'Approve review', completed: 'Complete task' };
type Person = { id: number; first_name: string; last_name: string };
type WorkflowData = { enabled: boolean; task_id: number; task_name: string; description?: string; assignee_id: number; assignee?: Person; state: string; version: number; definition?: { states: Record<string, string> }; definition_version?: number; can_edit: boolean; can_assign_review: boolean; reviewers: Person[]; reviewer?: Person; review?: { id: number; status: string; round: number; feedback?: string }; allowed_transitions: string[]; history: { id: number; action: string; details: string; created_at: string; first_name: string; last_name: string }[] };

export function WorkflowPanel({ workspace, team, task, onChanged }: { workspace: number; team: number; task: number; onChanged?: () => void }) {
    const [data, setData] = useState<WorkflowData | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [busy, setBusy] = useState(false);
    const [feedback, setFeedback] = useState('');
    const [reviewer, setReviewer] = useState('');
    const path = `workspaces/${workspace}/teams/${team}/tasks/${task}/workflow`;
    const scope = useRef(path); scope.current = path;
    const sequence = useRef(0);
    const load = useCallback(async () => { const request = ++sequence.current;
        setError('');
        try { const result: any = await get(path); if (scope.current !== path || request !== sequence.current) return; if (!result?.success || !result.data) throw new Error(); setData(result.data); setReviewer(String(result.data.reviewer?.id || '')); }
        catch { if (request !== sequence.current) return; setError('Unable to load this workflow. Your access may have changed.'); }
    }, [path]);
    useEffect(() => { setData(null); void load(); return () => { sequence.current++; }; }, [load]);
    useEffect(() => { const refresh = () => { void load(); }; window.addEventListener('taskorbit:data-changed', refresh); return () => window.removeEventListener('taskorbit:data-changed', refresh); }, [load]);
    const mutate = async (endpoint: string, payload: Record<string, unknown>) => {
        if (!data || busy) return;
        setBusy(true); setError(''); setNotice('');
        try {
            const result: any = await post(endpoint, { ...payload, expected_version: data.version });
            if (scope.current !== path) return;
            if (!result?.success || !result.data) { setError(Object.values(result?.errors || {}).flat().join(' ') || result?.message || 'Unable to save. Reload and try again.'); return; }
            setData(result.data); setFeedback(''); setNotice('Workflow updated.'); onChanged?.(); window.dispatchEvent(new Event('taskorbit:notifications-changed'));
        } catch { setError('Unable to save. Reload this task before trying again.'); }
        finally { setBusy(false); }
    };
    if (!data) return <div className="qa-workflow" aria-live="polite">{error ? <div className="qa-message is-error" role="alert">{error}<button className="btn btn-outline-secondary" onClick={load}>Retry</button></div> : <p role="status">Loading workflow…</p>}</div>;
    if (!data.enabled) return <div className="qa-empty"><GitBranch size={26} /><strong>No QA workflow configured</strong><p>A team manager can choose a QA destination and publish the team's workflow.</p><Link className="btn btn-outline-secondary" to={`/workspaces?section=workflow&workspace=${workspace}`}>Open workflow settings</Link></div>;
    const labels = data.definition?.states || workflowLabels;
    return <section className="qa-workflow" aria-busy={busy}>
        <div className="qa-summary"><span className="qa-stage" data-state={data.state}><ShieldCheck size={16} />{labels[data.state] || data.state}</span><small>Workflow v{data.definition_version} · Revision {data.version}</small></div>
        <h3>{data.task_name}</h3>{data.description && <p className="qa-description">{data.description}</p>}
        <div className="qa-review-summary"><div><small>Developer</small><strong>{data.assignee ? `${data.assignee.first_name} ${data.assignee.last_name}` : `Member #${data.assignee_id}`}</strong></div><div><small>QA reviewer</small><strong>{data.reviewer ? `${data.reviewer.first_name} ${data.reviewer.last_name}` : 'Not assigned'}</strong></div>{data.review && <div><small>Review round {data.review.round}</small><strong>{data.review.status.replace(/_/g, ' ')}</strong></div>}</div>
        {data.review?.feedback && <div className="qa-feedback"><MessageSquare size={17} /><p>{data.review.feedback}</p></div>}
        {error && <div className="qa-message is-error" role="alert">{error}<button className="btn btn-outline-secondary" disabled={busy} onClick={load}>Reload latest</button></div>}
        {notice && <p className="qa-message is-success" role="status">{notice}</p>}
        {data.can_assign_review && <form className="qa-review-assignment" onSubmit={event => { event.preventDefault(); void mutate(`workspaces/${workspace}/qa/reviews/${data.review!.id}/assign`, { reviewer_id: Number(reviewer) }); }}><label>Assign an independent reviewer<SelectField aria-label="QA reviewer" value={reviewer} disabled={busy} onChange={event => setReviewer(event.target.value)}><option value="">Choose a QA member</option>{data.reviewers.map(person => <option key={person.id} value={person.id}>{person.first_name} {person.last_name}</option>)}</SelectField></label><button className="btn btn-outline-secondary" disabled={busy || !reviewer || String(data.reviewer?.id || '') === reviewer}>Assign review</button>{!data.reviewers.length && <small>Add an eligible member to the designated QA team first.</small>}</form>}
        <section className="qa-evidence"><h4>Evidence files</h4><TaskAttachments taskId={task} readOnly /></section>
        {data.allowed_transitions.length > 0 && <div className="qa-actions"><label>Feedback / handover notes<textarea className="form-textarea" rows={3} value={feedback} disabled={busy} onChange={event => setFeedback(event.target.value)} placeholder="Explain changes or review results. Required when requesting changes." maxLength={10000} /></label><div className="qa-action-buttons">{data.allowed_transitions.map(target => <button type="button" key={target} className={target === 'rejected' ? 'btn btn-outline-danger' : 'btn btn-primary'} disabled={busy || target === 'rejected' && !feedback.trim()} onClick={() => void mutate(path, { state: target, feedback: feedback.trim() || null })}>{target === 'approved' || target === 'completed' ? <CheckCircle2 size={16} /> : <ArrowRight size={16} />}{target === 'in_review' && data.state === 'in_review' ? 'Start review' : target === 'in_progress' && data.state === 'completed' ? 'Reopen task' : target === 'in_progress' && data.state === 'in_review' ? 'Withdraw from QA' : actionLabels[target] || labels[target]}</button>)}</div></div>}
        {data.can_edit && <Link className="qa-editor-link" to={`/workspaces/${workspace}/teams/${team}/tasks/${task}/edit`}>Open task editor <ArrowRight size={15} /></Link>}
        <div className="qa-history"><h4><History size={17} /> Activity & handovers</h4>{data.history.length ? <ol>{data.history.map(item => {
            let change: { before?: string; after?: string; feedback?: string } = {}; try { change = JSON.parse(item.details); } catch { /* Historic non-JSON payloads remain readable. */ }
            return <li key={item.id}><span className="qa-history-dot" /><div><strong>{item.first_name} {item.last_name}</strong><span>{item.action.replace(/_/g, ' ')}{typeof change.before === 'string' && typeof change.after === 'string' ? ` · ${labels[change.before] || change.before} → ${labels[change.after] || change.after}` : ''}</span>{change.feedback && <p>{change.feedback}</p>}<time>{new Date(item.created_at.replace(' ', 'T')).toLocaleString()}</time></div></li>;
        })}</ol> : <p>No workflow events yet.</p>}</div>
    </section>;
}

export function WorkflowSettings({ workspace, team }: { workspace: number; team: number }) {
    const [data, setData] = useState<any>(null);
    const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
    const [name, setName] = useState('Development to QA'); const [qaTeam, setQaTeam] = useState(''); const [rule, setRule] = useState('manual'); const [labels, setLabels] = useState(workflowLabels); const [customize, setCustomize] = useState(false);
    const path = `workspaces/${workspace}/teams/${team}/workflow`;
    const live = useRealtimeForm(() => load(), path);
    const scope = useRef(path); scope.current = path;
    const sequence = useRef(0);
    const load = useCallback(async () => { const request = ++sequence.current; setError(''); const result: any = await get(path); if (scope.current !== path || request !== sequence.current) return; if (!result?.success || !result.data) { setError('Unable to load workflow settings.'); return; } setData(result.data); const current = result.data.current; setName(current?.name || 'Development to QA'); setQaTeam(String(current?.qa_team_id || '')); setRule(current?.completion_rule || 'manual'); if (current?.definition) { const definition = typeof current.definition === 'string' ? JSON.parse(current.definition) : current.definition; setLabels(definition.states); } else setLabels(workflowLabels); }, [path]);
    useEffect(() => { setData(null); void load(); return () => { sequence.current++; }; }, [load]);

    const submit = async (event: React.FormEvent) => { event.preventDefault(); if (!data || busy) return; setBusy(true); setError(''); setNotice(''); try { const result: any = await post(path, { name: name.trim(), qa_team_id: Number(qaTeam), completion_rule: rule, labels, expected_version: data.current?.version || 0 }); if (scope.current !== path) return; if (!result?.success) { setError(Object.values(result?.errors || {}).flat().join(' ') || result?.message || 'Unable to publish this workflow.'); return; } live.markSaved(); await load(); setNotice('New workflow version published. Existing tasks keep their original definition.'); } catch { setError('Unable to publish. Reload and try again.'); } finally { setBusy(false); } };
    return <div className="qa-settings">{live.notice}{error && <p className="qa-message is-error" role="alert">{error}<button className="btn btn-outline-secondary" onClick={load}>Reload</button></p>}{notice && <p className="qa-message is-success" role="status">{notice}</p>}{!data ? <p role="status">Loading workflow settings…</p> : !data.can_manage ? <div className="qa-empty"><ShieldCheck size={26} /><strong>Managed by your team lead</strong><p>Only scoped team managers can change QA routing and completion rules.</p></div> : <form onSubmit={submit} aria-busy={busy} onChangeCapture={live.markDirty} onClickCapture={live.markDirty}><div className="qa-definition-heading"><GitBranch size={22} /><div><h3>Development → QA → completion</h3><p>{data.current ? `Current version ${data.current.version}` : 'Publish your first team workflow'}</p></div></div><div className="qa-settings-grid"><label>Workflow name<input className="form-input" required maxLength={100} value={name} onChange={event => setName(event.target.value)} disabled={busy} /></label><label>Designated QA team<SelectField aria-label="Designated QA team" value={qaTeam} onChange={event => setQaTeam(event.target.value)} disabled={busy}><option value="">Choose a QA team</option>{data.qa_teams.map((item: { id: number; name: string }) => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label><label>Completion rule<SelectField aria-label="QA completion rule" value={rule} onChange={event => setRule(event.target.value)} disabled={busy}><option value="manual">Developer completes after approval</option><option value="on_approval">Complete automatically on QA approval</option></SelectField></label></div>{!data.qa_teams.length && <p className="qa-message">Create a team marked as QA in Departments & teams first.</p>}<button type="button" className="qa-customize" aria-expanded={customize} onClick={() => setCustomize(!customize)}><Settings2 size={16} /> Customize stage labels</button>{customize && <div className="qa-label-grid">{Object.keys(workflowLabels).map(key => <label key={key}>{workflowLabels[key]}<input className="form-input" maxLength={60} required value={labels[key] || ''} disabled={busy} onChange={event => setLabels(value => ({ ...value, [key]: event.target.value }))} /></label>)}</div>}<div className="qa-stage-preview">{Object.entries(labels).map(([key, label]) => <span key={key} className="qa-stage" data-state={key}>{label}</span>)}</div><button className="btn btn-primary" disabled={busy || !qaTeam || !name.trim()}><GitBranch size={16} />{busy ? 'Publishing…' : 'Publish workflow version'}</button></form>}</div>;
}

type QueueRow = { id: number; team_id: number; task_name: string; estimated_minutes: number; state: string; first_name: string; last_name: string; workflow: WorkflowData };
export function QAQueue({ workspace, department, team, assignee }: { workspace: number; department?: number; team?: number; assignee?: number }) {
    const location = useLocation();
    const navigate = useNavigate();
    const [rows, setRows] = useState<QueueRow[]>([]); const [error, setError] = useState(''); const [loading, setLoading] = useState(true);
    const [state, setState] = useState(''); const [search, setSearch] = useState(''); const [page, setPage] = useState(1); const [lastPage, setLastPage] = useState(1); const [total, setTotal] = useState(0); const [revision, setRevision] = useState(0);
    const [sort, setSort] = useState<'id' | 'task_name' | 'state' | 'assignee'>('id');
    const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
    const [secondarySort, setSecondarySort] = useState('');
    const [perPage, setPerPage] = useState(25);
    const [rules, setRules] = useState<TaskRule[]>([]);
    const [ruleMode, setRuleMode] = useState<TaskRuleMode>('all');
    const [canShareViews, setCanShareViews] = useState(false);
    const [opened, setOpened] = useState<QueueRow | null>(null);
    const [selectedRows, setSelectedRows] = useState<QueueRow[]>([]);
    const [groupByStage, setGroupByStage] = useState(false);
    const [bulkReview, setBulkReview] = useState(false);
    const [bulkBusy, setBulkBusy] = useState(false);
    const sequence = useRef(0);
    const load = useCallback(async () => {
        const request = ++sequence.current;
        setLoading(true); setError('');
        try {
            const requested = Number(new URLSearchParams(location.search).get('task'));
            const params = new URLSearchParams({ page: String(page), per_page: String(perPage), state, search: search.trim(), sort, direction, rule_mode: ruleMode });
            if (secondarySort) {
                const [column, order] = secondarySort.split(':');
                if (column !== sort) { params.set('secondary_sort', column); params.set('secondary_direction', order); }
            }
            const activeRules = rules.filter(rule => rule.value.trim());
            if (activeRules.length) params.set('rules', JSON.stringify(activeRules));
            if (department) params.set('department_id', String(department));
            if (team) params.set('team_id', String(team));
            if (assignee) params.set('assignee_id', String(assignee));
            if (requested > 0) params.set('task_id', String(requested));
            const result: any = await get(`workspaces/${workspace}/qa?${params}`);
            if (request !== sequence.current) return;
            if (!result?.success || !Array.isArray(result.data?.data)) throw new Error();
            setRows(result.data.data); setLastPage(result.data.last_page); setTotal(result.data.total);
            setCanShareViews(Boolean(result.can_share_views));
            const row = result.data.data.find((item: QueueRow) => String(item.id) === String(requested));
            if (row) setOpened(row);
        } catch {
            if (request !== sequence.current) return;
            setRows([]); setCanShareViews(false);
            setError('Unable to load the QA queue. Check your access or retry.');
        } finally { if (request === sequence.current) setLoading(false); }
    }, [workspace, page, perPage, state, search, sort, direction, secondarySort, rules, ruleMode, revision, location.search, department, team, assignee]);
    useEffect(() => { const timer = setTimeout(() => { void load(); }, 180); return () => { clearTimeout(timer); sequence.current++; }; }, [load]);
    useEffect(() => { setRows([]); setOpened(null); setSelectedRows([]); setCanShareViews(false); setPage(1); }, [workspace, department, team, assignee]);
    useEffect(() => { const refresh = () => { setSelectedRows([]); setRevision(value => value + 1); }; window.addEventListener('taskorbit:data-changed', refresh); return () => window.removeEventListener('taskorbit:data-changed', refresh); }, []);
    useEffect(() => { setSelectedRows([]); }, [workspace, department, team, assignee, search, state, rules, ruleMode]);
    const approveSelected = async () => {
        setBulkBusy(true);
        let approved = 0;
        try {
            for (const row of selectedRows) {
                const endpoint = `workspaces/${workspace}/teams/${row.team_id}/tasks/${row.id}/workflow`;
                const current: any = await get(endpoint);
                if (!current?.success || !current.data?.allowed_transitions?.includes('approved')) {
                    setSelectedRows(selectedRows.slice(approved)); setRevision(value => value + 1);
                    return { success: false, message: `${approved} approved. ${row.task_name} can no longer be approved with your current access or state. Refresh and review the remaining selection.` };
                }
                const result: any = await post(endpoint, { state: 'approved', expected_version: current.data.version });
                if (!result?.success) {
                    setSelectedRows(selectedRows.slice(approved)); setRevision(value => value + 1);
                    return { success: false, message: `${approved} approved. ${row.task_name}: ${result?.message || 'The workflow changed. Refresh and review the remaining selection.'}` };
                }
                approved++;
            }
            setSelectedRows([]); setRevision(value => value + 1);
            return { success: true };
        } catch {
            setSelectedRows(selectedRows.slice(approved)); setRevision(value => value + 1);
            return { success: false, message: `${approved} approved. A later task could not be updated; review the remaining selection.` };
        } finally { setBulkBusy(false); }
    };
    const queueTable = <TaskTable
        layoutKey={`qa-${workspace}`}
        taskHref={row => `${location.pathname}?task=${row.id}`}
        contextActions={row => [{ label: 'Open workflow', icon: GitBranch, run: () => setOpened(row) }]}
        records={rows} selectedRecords={selectedRows} onSelectedRecordsChange={setSelectedRows}
        sortStatus={{ columnAccessor: sort === 'assignee' ? 'assignee_id' : sort, direction }}
        onSortStatusChange={next => { setSort(next.columnAccessor === 'assignee_id' ? 'assignee' : next.columnAccessor as typeof sort); setDirection(next.direction); setPage(1); }}
        page={page} recordsPerPage={perPage} totalRecords={total} onPageChange={setPage}
        recordsPerPageOptions={[10, 25, 50]} onRecordsPerPageChange={size => { setPerPage(size); setPage(1); }}
        fetching={loading} noRecordsText="No work in this queue. Try another stage or search."
        group={groupByStage ? row => row.workflow.definition?.states[row.state] || workflowLabels[row.state] || row.state : undefined}
        columns={[
            { accessor: 'task_name', title: 'Task', sortable: true, render: row => <button type="button" className="team-task-link" onClick={() => setOpened(row)}>{row.task_name}</button> },
            { accessor: 'assignee_id', title: 'Assignee', sortable: true, render: row => `${row.first_name} ${row.last_name}` },
            { accessor: 'state', title: 'Workflow stage', sortable: true, render: row => <span className="qa-stage" data-state={row.state}>{row.workflow.definition?.states[row.state] || workflowLabels[row.state] || row.state}</span> },
            { accessor: 'estimated_minutes', title: 'Duration', render: row => `${Math.round(row.estimated_minutes / 60 * 100) / 100}h` },
            { accessor: 'reviewer', title: 'Reviewer', render: row => row.workflow.reviewer ? `${row.workflow.reviewer.first_name} ${row.workflow.reviewer.last_name}` : 'Unassigned' },
            { accessor: 'action', title: 'Actions', render: row => <button type="button" className="btn btn-outline-secondary" onClick={() => setOpened(row)}>Open workflow <ArrowRight size={15} /></button> },
        ]}
    />;
    const queueBody = <>
        {selectedRows.length > 0 && <div className="team-bulk-actions"><span>{selectedRows.length} selected across queue pages</span><button type="button" className="btn btn-outline-secondary" disabled={bulkBusy} onClick={() => setBulkReview(true)}><CheckCircle2 size={15} /> Review approval</button><button type="button" className="btn btn-outline-secondary" disabled={bulkBusy} onClick={() => setSelectedRows([])}>Clear</button></div>}
        {queueTable}
        <TaskBulkReview open={bulkReview && selectedRows.length > 0} onClose={() => setBulkReview(false)} items={selectedRows.map(row => ({ id: row.id, name: row.task_name, detail: `${row.first_name} ${row.last_name}`, blocked: row.workflow.allowed_transitions?.includes('approved') ? undefined : 'Approval is not available for this task or your role.' }))} title="Review QA approvals" description="Each selected workflow is checked against your current access and version before approval. Earlier approvals remain saved if a later task changes." choices={[{ key: 'approve', label: 'Approve selected', description: 'Approve eligible reviews one task at a time.' }]} onAction={approveSelected} />
    </>;
    return <div className="qa-queue"><div className="team-list-toolbar"><label className="team-list-search"><Search size={17} /><input aria-label="Search QA tasks" placeholder="Search QA tasks" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} /></label><SelectField aria-label="Filter workflow stage" value={state} onChange={event => { setState(event.target.value); setPage(1); }}><option value="">All workflow stages</option>{Object.entries(workflowLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</SelectField><SelectField aria-label="Sort QA tasks" value={sort} onChange={event => { setSort(event.target.value as typeof sort); setPage(1); }}><option value="id">Recently created</option><option value="task_name">Task name</option><option value="state">Workflow stage</option><option value="assignee">Assignee</option></SelectField><button type="button" className="btn btn-outline-secondary" aria-label={direction === "asc" ? "Sort descending" : "Sort ascending"} onClick={() => { setDirection(value => value === "asc" ? "desc" : "asc"); setPage(1); }}>{direction === "asc" ? "Ascending" : "Descending"}</button><SelectField aria-label="Then sort QA tasks by" value={secondarySort} onChange={event => { setSecondarySort(event.target.value); setPage(1); }}><option value="">Then sort by…</option><option value="id:desc">Newest first</option><option value="id:asc">Oldest first</option><option value="task_name:asc">Name A–Z</option><option value="task_name:desc">Name Z–A</option><option value="state:asc">Stage A–Z</option><option value="state:desc">Stage Z–A</option><option value="assignee:asc">Assignee A–Z</option><option value="assignee:desc">Assignee Z–A</option></SelectField><SelectField aria-label="QA tasks per page" value={perPage} onChange={event => { setPerPage(Number(event.target.value)); setPage(1); }}><option value={10}>10 per page</option><option value={25}>25 per page</option><option value={50}>50 per page</option></SelectField></div><TaskRuleFilters rules={rules} mode={ruleMode} onChange={next => { setRules(next); setPage(1); }} onModeChange={next => { setRuleMode(next); setPage(1); }} /><div className="orbit-table-tools"><SelectField aria-label="Group QA tasks by" value={groupByStage ? "stage" : "none"} onChange={event => setGroupByStage(event.target.value === "stage")}><option value="none">No grouping</option><option value="stage">Workflow stage</option></SelectField><TaskSavedViews workspace={workspace} canShare={canShareViews} layoutKey={'qa-' + workspace} definition={{ search, stage: state, sort, direction, group: groupByStage, ...(secondarySort ? { secondary_sort: secondarySort.split(':')[0], secondary_direction: (secondarySort.split(':')[1] === 'desc' ? 'desc' : 'asc') } : {}), per_page: perPage, rules: rules.filter(rule => rule.value.trim()), rule_mode: ruleMode }} onApply={saved => { setSearch(saved.search || ""); setState(saved.stage || ""); setSort(saved.sort === "task_name" || saved.sort === "state" || saved.sort === "assignee" ? saved.sort : "id"); setDirection(saved.direction || "desc"); setSecondarySort(saved.secondary_sort ? `${saved.secondary_sort}:${saved.secondary_direction || "asc"}` : ""); setPerPage(saved.per_page || 25); setRules(saved.rules || []); setRuleMode(saved.rule_mode || "all"); setGroupByStage(Boolean(saved.group)); setSelectedRows([]); setPage(1); }} /></div>{error ? <div className="qa-message is-error" role="alert">{error}<button className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div> : queueBody}<Dialog transition open={Boolean(opened)} onClose={() => { setOpened(null); const query = new URLSearchParams(location.search); if (query.has('task')) { query.delete('task'); navigate(`${location.pathname}?${query}`, { replace: true }); } }} className="workspace-drawer"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><ShieldCheck size={20} /></span><DialogTitle>Task workflow</DialogTitle></div><button className="orbit-icon-button" aria-label="Close workflow" onClick={() => { setOpened(null); const query = new URLSearchParams(location.search); if (query.has('task')) { query.delete('task'); navigate(`${location.pathname}?${query}`, { replace: true }); } }}><X size={19} /></button></header><div className="workspace-drawer-body">{opened && <WorkflowPanel workspace={workspace} team={opened.team_id} task={opened.id} onChanged={() => setRevision(value => value + 1)} />}</div></DialogPanel></Dialog></div>;
}
