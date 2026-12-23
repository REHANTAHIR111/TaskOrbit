import TaskModalExpand from '../components/TaskModalExpand';
import { uploadTaskFile } from '../components/uploadTaskFile';
import { TaskAdvancedDraft, type AdvancedValues } from '../components/TaskAdvanced';
import DateField, { nonWorkingDate, enhanceDateInputs } from '../components/DateField';
import { WorkflowPanel, workflowLabels } from '../components/TaskWorkflow';
import { GitBranch, X } from 'lucide-react';
import RepeatedHourFields from '../components/RepeatedHourFields';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ClipboardList, UsersRound, Search, Plus, Trash2, RotateCcw } from 'lucide-react';
import SelectField from '../components/SelectField';
import { get, post } from './api/ApiCalls';
import Swal from 'sweetalert2';
import { Api } from './api/Api';
import AttachmentPicker from '../components/AttachmentPicker';
import { toYmd } from './dashboard/dashboardData';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, RefreshCw } from 'lucide-react';
import { useContextMenu } from '../components/ContextMenu';
import { Pencil } from 'lucide-react';
import '../components/Layouts/WorkspaceDrawer.css';
import TaskTable, { type TaskSort } from '../components/TaskTable';
import AssigneePicker from '../components/AssigneePicker';

type Member = { id: number; first_name: string; last_name: string };
type Team = { id: number; name: string; can_manage: boolean; can_view_all?: boolean; can_assign?: boolean; permissions?: string[]; self_member_id?: number | null; members: Member[] };
type Task = { workflow_enabled?: boolean; workflow_state?: string; workflow_version?: number; id: number; task_name: string; description?: string; priority?: string; due_date?: string; assignee_id: number; estimated_minutes: number; completed_at: string | null; timezone?: string; segments: { segment_date: string; start_time: string; end_time: string; display_start_date?: string; display_start_time?: string; display_end_date?: string; display_end_time?: string; display_start_offset?: string; display_end_offset?: string }[] };
type TrashedTask = { id: number; task_name: string; deleted_at: string; assignee_id: number };
type Save = (path: string, data: Record<string, unknown>) => Promise<boolean>;

export default function TeamTasks({ workspace, team, busy, save, create, onManageMembers, creationError }: { creationError?: string; workspace: number; team: Team; busy: boolean; save: Save; create: (path: string, data: Record<string, unknown>) => Promise<number | null>; onManageMembers: () => void }) {
    const navigate = useNavigate();
    const context = useContextMenu();
    const [tasks, setTasks] = useState<Task[] | null>(null);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    const [assignee, setAssignee] = useState('');
    const [mode, setMode] = useState('automatic');
    const [priority, setPriority] = useState('');
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('all');
    const [workflowTask, setWorkflowTask] = useState<number | null>(null);
    const [creating, setCreating] = useState(false);
    const [creationAttempted, setCreationAttempted] = useState(false);
    const creationForm = useRef<HTMLFormElement>(null);
    const [advanced, setAdvanced] = useState<AdvancedValues>({});
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [files, setFiles] = useState<File[]>([]);
    const [fileNotice, setFileNotice] = useState('');
    const [uploading, setUploading] = useState(false);
    const [selectedTasks, setSelectedTasks] = useState<Task[]>([]);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [sort, setSort] = useState<TaskSort>({ columnAccessor: 'task_name', direction: 'asc' });
    const orderKey = `taskorbit:team-task-order:${localStorage.getItem('user_id')}:${workspace}:${team.id}`;
    const [manualIds, setManualIds] = useState<string[]>([]);
    useEffect(() => {
        try { const saved = JSON.parse(localStorage.getItem(orderKey) || '[]'); setManualIds(Array.isArray(saved) ? saved.filter((id: unknown) => typeof id === 'string') : []); } catch { setManualIds([]); }
    }, [orderKey]);
    const [showTrash, setShowTrash] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [trashed, setTrashed] = useState<TrashedTask[] | null>(null);
    const [timezoneInfo, setTimezoneInfo] = useState<{ assignee: string; timezone: string; settings?: any } | null>(null);
    const [timezoneError, setTimezoneError] = useState(false);
    const [timezoneRevision, setTimezoneRevision] = useState(0);
    const [startDay, setStartDay] = useState('');
    const blockedDate = (date: Date) => mode === 'automatic' && nonWorkingDate(timezoneInfo?.assignee === assignee ? timezoneInfo.settings : null, date);
    const assigneeTimezone = timezoneInfo?.assignee === assignee ? timezoneInfo.timezone : '';
    const can = (permission: string, task?: Pick<Task, 'assignee_id'>) => team.can_manage || (task ? task.assignee_id === team.self_member_id : Boolean(team.self_member_id)) || Boolean(team.permissions?.includes(permission));
    const path = `workspaces/${workspace}/teams/${team.id}/tasks`;
    const refresh = () => setRevision(value => value + 1);
    useEffect(() => { const update = () => { setRevision(value => value + 1); setTimezoneRevision(value => value + 1); }; window.addEventListener('taskorbit:data-changed', update); return () => window.removeEventListener('taskorbit:data-changed', update); }, []);
    useEffect(() => {
        let active = true;
        setTimezoneInfo(null); setTimezoneError(false);
        if (assignee) void (get(`workspaces/${workspace}/teams/${team.id}/members/${assignee}/schedule`) as Promise<any>).then(result => {
            if (!active) return;
            if (result?.success && typeof result.data?.resolved_timezone === 'string') setTimezoneInfo({ assignee, timezone: result.data.resolved_timezone, settings: result.data.effective?.settings });
            else setTimezoneError(true);
        });
        return () => { active = false; };
    }, [workspace, team.id, assignee, timezoneRevision]);
    const removeTask = async (task: Task) => {
        if (deleting || busy) return;
        setDeleting(true);
        try {
            const choice = await Swal.fire({ title: 'Move task to recycle bin?', text: 'Keep other schedules as they are, or preview moving later automatic team tasks earlier.', showCancelButton: true, showDenyButton: true, confirmButtonText: 'Preview reflow', denyButtonText: 'Delete only' });
            if (choice.isDenied) {
                if (await save(`${path}/${task.id}/delete`, {})) { setSelectedTasks(items => items.filter(item => item.id !== task.id)); refresh(); }
                return;
            }
            if (!choice.isConfirmed) return;
            const preview: any = await post(`${path}/${task.id}/delete-reflow-preview`, {});
            if (!preview?.success || !preview.data?.expected_hash || !Array.isArray(preview.data.moved)) { setError(preview?.message || 'Unable to preview reflow.'); return; }
            const describe = (segments: any[]) => segments.map(segment => `${String(segment.display_start_date || segment.segment_date).slice(0, 10)} ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${String(segment.display_end_time || segment.end_time).slice(0, 5)}${segment.display_end_date && segment.display_end_date !== segment.display_start_date ? ` (${segment.display_end_date})` : ''}${segment.display_start_offset && segment.display_end_offset && segment.display_start_offset !== segment.display_end_offset ? ` (UTC${segment.display_start_offset} → UTC${segment.display_end_offset})` : ''}`).join(', ');
            const lines = preview.data.moved.map((item: any) => `${item.task_name}: ${describe(item.before)} → ${describe(item.after)}`);
            const confirm = await Swal.fire({ title: 'Review schedule changes', text: lines.length ? lines.join('\n') : 'No eligible tasks can move earlier. Other schedules remain unchanged.', showCancelButton: true, confirmButtonText: 'Delete and apply', cancelButtonText: 'Cancel' });
            if (confirm.isConfirmed && await save(`${path}/${task.id}/delete-reflow`, { expected_hash: preview.data.expected_hash })) { setSelectedTasks(items => items.filter(item => item.id !== task.id)); refresh(); }
        } catch {
            setError('Unable to preview or apply the schedule changes. Try again.');
        } finally { setDeleting(false); }
    };
    const restoreTask = async (task: TrashedTask) => {
        if (deleting || busy) return;
        setDeleting(true);
        try {
            const choice = await Swal.fire({ title: 'Restore task?', text: 'Restore the saved schedule, or preview moving eligible conflicting team tasks.', showCancelButton: true, showDenyButton: true, confirmButtonText: 'Preview reflow', denyButtonText: 'Restore saved times' });
            if (choice.isDenied) {
                if (await save(`${path}/${task.id}/restore`, {})) refresh();
                return;
            }
            if (!choice.isConfirmed) return;
            const preview: any = await post(`${path}/${task.id}/restore-reflow-preview`, {});
            if (!preview?.success || !preview.data?.expected_hash || !Array.isArray(preview.data.moved)) { setError(preview?.message || 'Unable to preview restore.'); return; }
            const describe = (segments: any[]) => segments.map(segment => `${String(segment.display_start_date || segment.segment_date).slice(0, 10)} ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${String(segment.display_end_time || segment.end_time).slice(0, 5)}${segment.display_end_date && segment.display_end_date !== segment.display_start_date ? ` (${segment.display_end_date})` : ''}${segment.display_start_offset && segment.display_end_offset && segment.display_start_offset !== segment.display_end_offset ? ` (UTC${segment.display_start_offset} → UTC${segment.display_end_offset})` : ''}`).join(', ');
            const lines = preview.data.moved.map((item: any) => `${item.task_name}: ${describe(item.before)} → ${describe(item.after)}`);
            const confirm = await Swal.fire({ title: 'Review restore', text: lines.length ? lines.join('\n') : 'The saved schedule is available. Other schedules remain unchanged.', showCancelButton: true, confirmButtonText: 'Restore and apply', cancelButtonText: 'Cancel' });
            if (confirm.isConfirmed && await save(`${path}/${task.id}/restore-reflow`, { expected_hash: preview.data.expected_hash })) refresh();
        } catch {
            setError('Unable to preview or apply the restore. Try again.');
        } finally { setDeleting(false); }
    };
    useEffect(() => { setTasks(null); setAssignee(team.can_manage ? '' : String(team.self_member_id || '')); }, [path, team.can_manage, team.self_member_id]);
    useEffect(() => {
        let active = true;
        void (get(path) as Promise<{ success: boolean; data?: Task[] } | undefined>).then(result => {
            if (!active) return;
            if (!result?.success || !result.data) { setError('Unable to load team tasks.'); return; }
            setTasks(result.data); setSelectedTasks(selected => selected.flatMap(item => { const current = result.data?.find(task => task.id === item.id); return current ? [current] : []; })); setError('');
        });
        return () => { active = false; };
    }, [path, revision, team.can_manage, team.self_member_id]);
    useEffect(() => { setTrashed(null); }, [showTrash, workspace, team.id]);
    useEffect(() => {
        if (!showTrash) return;
        let active = true;
        void (get(`workspaces/${workspace}/teams/${team.id}/trash`) as Promise<{ success: boolean; data?: TrashedTask[] } | undefined>).then(result => {
            if (!active) return;
            if (!result?.success || !result.data) { setError('Unable to load the team recycle bin.'); return; }
            setTrashed(result.data); setError('');
        });
        return () => { active = false; };
    }, [showTrash, workspace, team.id, revision]);
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (uploading || !assigneeTimezone || !team.members.some(member => String(member.id) === assignee)) return;
        const form = event.currentTarget;
        const payload: Record<string, unknown> = Object.fromEntries(new FormData(form).entries());
        const minutes = Math.round(Number(payload.duration_hours) * 60);
        if (!Number.isFinite(minutes) || minutes < 1 || minutes > 10080) return;
        delete payload.duration_hours;
        payload.advanced = advanced;
        payload.assignee_id = Number(assignee); payload.schedule_mode = mode; payload.estimated_minutes = minutes; payload.priority = priority || null; payload.expected_timezone = assigneeTimezone;
        setCreationAttempted(true);
        setUploading(true);
        try { const taskId = await create(path, payload);
        if (taskId) {
            let failed = 0;
            for (const file of files) {
                try { await uploadTaskFile(taskId, file, setUploadProgress); } catch { failed++; }
            }
            setUploadProgress(null);
            setFileNotice(failed ? `Task created, but ${failed} file(s) failed to upload. Open its details to retry.` : '');
            form.reset(); setFiles([]); setMode('automatic'); setPriority(''); setAssignee(''); setCreating(false); refresh();
        } else setTimezoneRevision(value => value + 1); } finally { setUploading(false); }
    };
    const visible = (tasks || []).filter(task => {
        const name = `${task.task_name} ${team.members.find(member => member.id === task.assignee_id)?.first_name || ''}`.toLowerCase();
        const overdue = !task.completed_at && Boolean(task.due_date && String(task.due_date).slice(0, 10) < toYmd(new Date()));
        return name.includes(search.trim().toLowerCase()) && (filter === 'all' || (filter === 'completed' ? Boolean(task.completed_at) : filter === 'overdue' ? overdue : !task.completed_at && !overdue));
    });
    const ordered = [...visible].sort((a, b) => {
        if (sort.columnAccessor === 'manual') { const left = manualIds.indexOf(String(a.id)); const right = manualIds.indexOf(String(b.id)); return (left < 0 ? manualIds.length : left) - (right < 0 ? manualIds.length : right); }
        const left = String(a[sort.columnAccessor as keyof Task] ?? '');
        const right = String(b[sort.columnAccessor as keyof Task] ?? '');
        return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }) * (sort.direction === 'asc' ? 1 : -1);
    });
    const moveTask = (source: string | number, target: string | number, position: 'before' | 'after') => {
        if (busy || deleting || source === target) return;
        const ids = [...ordered.map(task => String(task.id)), ...(tasks || []).map(task => String(task.id))];
        const order = [...new Set(ids)].filter(id => id !== String(source));
        const index = order.indexOf(String(target));
        if (index < 0) return;
        order.splice(index + (position === 'after' ? 1 : 0), 0, String(source));
        setManualIds(order); setSort({ columnAccessor: 'manual', direction: 'asc' });
        try { localStorage.setItem(orderKey, JSON.stringify(order)); } catch { void Swal.fire({ toast: true, position: 'top-end', icon: 'info', title: 'Order saved for this session only.', timer: 2500, showConfirmButton: false }); }
    };
    const currentPage = Math.min(page, Math.max(1, Math.ceil(ordered.length / pageSize)));
    const bulkDelete = async () => {
        if (busy || deleting || !selectedTasks.length) return;
        const ids = selectedTasks.map(task => task.id);
        const scope = path;
        setDeleting(true);
        try {
            const result = await Swal.fire({ title: `Move ${ids.length} tasks to recycle bin?`, text: 'All selected tasks will stay recoverable. Other task schedules remain unchanged. For reflow, use the individual task preview.', showCancelButton: true, confirmButtonText: 'Move selected tasks', cancelButtonText: 'Cancel', icon: 'warning' });
            if (!result.isConfirmed) return;
            if (await save(`${scope}/bulk-delete`, { ids })) { setSelectedTasks([]); refresh(); }
        } catch { setError('Unable to move selected tasks. No selection was cleared. Please refresh and retry.'); }
        finally { setDeleting(false); }
    };
    const bulkCompletion = async (completed: boolean) => {
        if (busy || deleting) return;
        for (const task of selectedTasks) {
            if (Boolean(task.completed_at) !== completed && !await save(`${path}/${task.id}/completion`, { completed })) { refresh(); return; }
        }
        setSelectedTasks([]); refresh();
    };
    return <div className="team-tasks" onContextMenu={event => {
        if (event.shiftKey || (event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
        context.open(event, team.name, [
            { label: 'New team task', icon: Plus, disabled: busy || !(can('tasks.create') || team.can_assign) || !team.members.length, run: () => { setAdvanced({}); setCreating(true); setCreationAttempted(false); } },
            { label: 'Refresh tasks', icon: RefreshCw, run: refresh },
            { label: showTrash ? 'Back to tasks' : 'Team recycle bin', icon: Trash2, run: () => { setError(''); setShowTrash(!showTrash); setSelectedTasks([]); } },
        ]);
    }}>{context.view}
        <div className="team-tasks-heading"><span className="team-tasks-icon"><ClipboardList size={18} /></span><div className="team-heading-copy"><h3>Tasks for {team.name}</h3><p>Review scheduled work and assign new tasks.</p></div>{(can('tasks.create') || team.can_assign) && team.members.length > 0 && <button type="button" className="btn btn-primary" onClick={() => { setAdvanced({}); setCreating(true); setCreationAttempted(false); }}><Plus size={16} /> New task</button>}</div>
        {fileNotice && <p role="alert">{fileNotice}</p>}
        <div className="team-list-toolbar">{!showTrash && <><label className="team-list-search"><Search size={16} /><input aria-label="Search team tasks" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search tasks or assignees" /></label><SelectField aria-label="Sort team tasks" value={sort.columnAccessor} onChange={event => setSort({ columnAccessor: event.target.value, direction: 'asc' })}><option value="manual">Manual order</option><option value="task_name">Task name</option><option value="estimated_minutes">Duration</option><option value="due_date">Due date</option><option value="priority">Priority</option></SelectField><SelectField aria-label="Filter team tasks" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All tasks</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></SelectField></>}<button type="button" className="btn btn-outline-secondary" onClick={() => { setError(''); setShowTrash(!showTrash); setSelectedTasks([]); }}>{showTrash ? 'Back to tasks' : 'Team recycle bin'}</button></div>
        {error ? <div className="qa-message is-error" role="alert">{error} <button type="button" className="btn btn-outline-secondary" onClick={refresh}>Retry</button></div> : showTrash ? <section className="team-trash"><div className="team-trash-header"><span className="team-trash-symbol"><Trash2 size={20} /></span><div><h4>Team recycle bin <span>{trashed?.length ?? '—'}</span></h4><p>Deleted work stays recoverable. Restore its schedule or preview reflow before applying changes.</p></div></div>{trashed === null ? <div className="team-trash-empty" role="status"><RefreshCw size={22} className="is-spinning" /><strong>Loading deleted tasks…</strong></div> : trashed.length ? <div className="team-trash-list">{trashed.map(task => <div className="team-trash-row" key={task.id} onContextMenu={event => context.open(event, task.task_name, [{ label: 'Restore task', icon: RotateCcw, disabled: busy || deleting || !can('tasks.restore', task), run: () => restoreTask(task) }])}><span className="team-trash-row-icon"><ClipboardList size={17} /></span><div className="team-trash-copy"><strong>{task.task_name}</strong><span>{team.members.find(member => member.id === task.assignee_id)?.first_name || 'Team task'}<i />Deleted {new Date(task.deleted_at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span></div><button type="button" className="btn btn-outline-secondary" disabled={busy || deleting || !can('tasks.restore', task)} onClick={() => void restoreTask(task)}><RotateCcw size={15} /> Restore</button></div>)}</div> : <div className="team-trash-empty"><span><Trash2 size={25} /></span><strong>Your team recycle bin is clear</strong><p>Tasks moved to the recycle bin will appear here. You can restore them whenever needed.</p><button className="btn btn-outline-secondary" onClick={() => setShowTrash(false)}>Back to team tasks</button></div>}</section> : <>
            {selectedTasks.length > 0 && <div className="team-bulk-actions"><span>{selectedTasks.length} selected</span><button type="button" className="btn btn-outline-danger" disabled={busy || deleting || selectedTasks.length > 100 || selectedTasks.some(task => !can('tasks.delete', task))} onClick={() => void bulkDelete()}><Trash2 size={15} /> Move selected to recycle bin</button><button type="button" className="btn btn-outline-secondary" disabled={busy || deleting || selectedTasks.some(task => task.workflow_enabled || !can('tasks.complete', task))} onClick={() => void bulkCompletion(true)}>Complete selected</button><button type="button" className="btn btn-outline-secondary" disabled={busy || deleting || selectedTasks.some(task => task.workflow_enabled || !can('tasks.complete', task))} onClick={() => void bulkCompletion(false)}>Reopen selected</button><button type="button" className="btn btn-outline-secondary" onClick={() => setSelectedTasks([])}>Clear</button></div>}
            <TaskTable contextActions={task => [
                { label: 'Edit task', icon: Pencil, disabled: !can('tasks.edit', task), run: () => navigate(`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`) },
                ...(task.workflow_enabled ? [{ label: 'Workflow & QA', icon: GitBranch, run: () => setWorkflowTask(task.id) }] : [{ label: task.completed_at ? 'Reopen task' : 'Complete task', icon: task.completed_at ? RotateCcw : CheckCircle2, disabled: busy || !can('tasks.complete', task), run: async () => { if (await save(`${path}/${task.id}/completion`, { completed: !task.completed_at })) refresh(); } }]),
                { label: 'Copy task link', icon: Copy, run: () => navigator.clipboard.writeText(new URL(`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`, window.location.origin).href) },
                { label: 'Move to recycle bin', icon: Trash2, danger: true, separator: true, disabled: busy || deleting || !can('tasks.delete', task), run: () => removeTask(task) },
            ]} onMove={!busy && !deleting ? moveTask : undefined} records={ordered.slice((currentPage - 1) * pageSize, currentPage * pageSize)} selectedRecords={selectedTasks} onSelectedRecordsChange={records => { if (!busy && !deleting) setSelectedTasks(records); }} sortStatus={sort} onSortStatusChange={setSort} page={currentPage} recordsPerPage={pageSize} totalRecords={ordered.length} onPageChange={setPage} recordsPerPageOptions={[10, 25, 50]} onRecordsPerPageChange={size => { setPageSize(size); setPage(1); }} fetching={tasks === null} noRecordsText={tasks?.length ? 'No tasks match these filters.' : 'No team tasks yet.'} columns={[
                { accessor: 'task_name', title: 'Task', sortable: true, render: task => <Link className="team-task-link" to={`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`}>{task.task_name}</Link> },
                { accessor: 'assignee_id', title: 'Assignee', render: task => team.members.find(member => member.id === task.assignee_id)?.first_name || `Member #${task.assignee_id}` },
                { accessor: 'estimated_minutes', title: 'Duration', sortable: true, render: task => `${Number((task.estimated_minutes / 60).toFixed(2))} h` },
                { accessor: 'schedule', title: 'Schedule', render: task => task.segments?.length ? <div>{task.segments.map((segment, index) => {
                    const startDate = String(segment.display_start_date || segment.segment_date).slice(0, 10);
                    const endDate = String(segment.display_end_date || startDate).slice(0, 10);
                    const label = `${startDate} · ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${endDate !== startDate ? `${endDate} ` : ''}${String(segment.display_end_time || segment.end_time).slice(0, 5)}`;
                    const content = <><span>{label}</span>{segment.display_start_offset && <small className="block editor-muted">UTC{segment.display_start_offset}{segment.display_end_offset && segment.display_end_offset !== segment.display_start_offset ? ` to UTC${segment.display_end_offset}` : ''}</small>}</>;
                    return index === 0 ? <div key={index}>{content}<small className="block editor-muted">{task.timezone}</small></div> : <details key={index}><summary>Segment {index + 1}</summary>{content}</details>;
                })}</div> : <span className="editor-muted">Unscheduled</span> },
                { accessor: 'due_date', title: 'Due date', sortable: true, render: task => task.due_date ? String(task.due_date).slice(0, 10) : <span className="to-table-muted">{ '\u2014' }</span> },
                { accessor: 'priority', title: 'Priority', sortable: true, render: task => { const value = task.priority || 'Not set'; const tone = String(task.priority || '').toLowerCase(); return <span className={`to-priority-pill${['urgent', 'high', 'medium', 'low'].includes(tone) ? ` is-${tone}` : ''}`}><i aria-hidden="true" />{value}</span>; } },
                { accessor: 'progress', title: 'Progress', render: task => task.workflow_enabled ? <button className="qa-stage" data-state={task.workflow_state} onClick={() => setWorkflowTask(task.id)}><GitBranch size={14} />{workflowLabels[task.workflow_state || 'assigned']}</button> : (() => { const status = task.completed_at ? 'Completed' : task.due_date && String(task.due_date).slice(0, 10) < toYmd(new Date()) ? 'Overdue' : 'Pending'; return <button type="button" className={`to-status-pill${status === 'Completed' ? ' is-enabled' : status === 'Overdue' ? ' is-overdue' : ''}`} disabled={busy || !can('tasks.complete', task)} onClick={() => void save(`${path}/${task.id}/completion`, { completed: !task.completed_at }).then(ok => { if (ok) refresh(); })}><i aria-hidden="true" />{status}</button>; })() },
                { accessor: 'action', title: 'Actions', render: task => <div className="to-task-row-actions">{can('tasks.edit', task) && <Link to={`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`} aria-label={`Edit ${task.task_name}`} data-orbit-tooltip="Edit task" className="actionButton"><Pencil size={16} /></Link>}{can('tasks.delete', task) && <button type="button" aria-label={`Move ${task.task_name} to recycle bin`} data-orbit-tooltip="Move to recycle bin" className="actionButton is-delete" disabled={busy || deleting} onClick={() => void removeTask(task)}><Trash2 size={16} /></button>}</div> },
            ]} />
        </>}
        {team.can_manage && team.members.length === 0 && <div className="team-members-empty"><UsersRound size={20} /><div><strong>Add people to this team first</strong><p>Only active members of this team can be assigned tasks. Workspace or department membership alone does not add them to a team.</p><button type="button" className="btn btn-outline-secondary" onClick={onManageMembers}>Manage team members</button></div></div>}
        <Dialog transition open={workflowTask !== null} onClose={() => setWorkflowTask(null)} className="workspace-drawer"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><GitBranch size={19} /></span><DialogTitle>Workflow & QA</DialogTitle></div><button className="orbit-icon-button" aria-label="Close task workflow" onClick={() => setWorkflowTask(null)}><X size={18} /></button></header><div className="workspace-drawer-body">{workflowTask !== null && <WorkflowPanel workspace={workspace} team={team.id} task={workflowTask} onChanged={refresh} />}</div></DialogPanel></Dialog>
        <Dialog transition open={creating} onClose={() => { if (!uploading) setCreating(false); }} className="workspace-drawer team-create-drawer"><div className="workspace-drawer-backdrop" aria-hidden="true" /><DialogPanel className="workspace-drawer-panel team-create-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><Plus size={18} /></span><DialogTitle>New task</DialogTitle></div><div className="task-modal-header-actions"><div data-task-tools-host /><TaskModalExpand /><button type="button" className="orbit-icon-button" aria-label="Close panel" disabled={uploading} onClick={() => setCreating(false)}><span aria-hidden="true" style={{ fontSize: 25, lineHeight: 1 }}>×</span></button></div></header><form ref={creationForm} onSubmit={submit} className="drawer-form team-create-form"><div className="workspace-drawer-body team-create-body">
            <div className="team-create-intro"><h4>Task details</h4><p>Add the information your team needs to get started.</p></div>
            <label>Task name<input className="form-input mt-1 w-full" name="task_name" required maxLength={255} disabled={busy} /></label>
            <AssigneePicker id="team-task-assignee" members={team.members.filter(member => team.can_manage || team.can_assign || member.id === team.self_member_id)} value={assignee} onChange={setAssignee} disabled={busy || !(team.can_manage || team.can_assign)} selfId={team.self_member_id} />
            <label>Priority<SelectField aria-label="Task priority" value={priority} onChange={event => setPriority(event.target.value)} disabled={busy}><option value="">No priority</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></SelectField></label>
            <div className="team-form-grid"><label>Duration (hours)<input className="form-input mt-1 w-full" type="number" name="duration_hours" min="0.0166666667" max="168" step="any" placeholder="e.g. 1.5" required disabled={busy} /></label><label>Scheduling<SelectField aria-label="Scheduling mode" value={mode} onChange={event => setMode(event.target.value)} disabled={busy}><option value="automatic">Automatic</option><option value="manual">Manual</option></SelectField></label></div>
            <p className="editor-muted">{assigneeTimezone ? `Dates and times use ${assigneeTimezone}.` : assignee ? (timezoneError ? 'Could not load the assignee timezone.' : 'Loading the assignee timezone…') : 'Choose an assignee to see their timezone.'} {timezoneError && <button type="button" className="text-primary" onClick={() => setTimezoneRevision(value => value + 1)}>Retry</button>}</p><div className="team-form-grid"><label>Start date<DateField className="form-input mt-1 w-full"  name="start_date" isDateDisabled={blockedDate} onChange={event => setStartDay(event.target.value)} required disabled={busy} /></label><label>End date<DateField className="form-input mt-1 w-full"  name="end_date" min={startDay} isDateDisabled={blockedDate} required disabled={busy} /></label></div>
            {mode === 'automatic' && <p className="editor-muted">Non-working days, holidays and full-day leave are unavailable in the calendar.</p>}
            {mode === 'manual' && <div className="team-form-grid"><label>Start time<input className="form-input mt-1 w-full" type="time" name="start_time" required disabled={busy} /></label><label>End time<input className="form-input mt-1 w-full" type="time" name="end_time" required disabled={busy} /></label></div>}
            {mode === 'manual' && <RepeatedHourFields disabled={busy} />}
            <label>Deadline (optional)<DateField className="form-input mt-1 w-full"  name="due_date" disabled={busy} /></label>
            <label>Description<textarea className="form-textarea mt-1 w-full" name="description" rows={3} placeholder="Add context or instructions" disabled={busy} /></label>
            <section className="task-create-advanced"><div className="advanced-section-body"><TaskAdvancedDraft workspace={workspace} team={team.id} value={advanced} onChange={setAdvanced} onTemplate={template => { const form = creationForm.current; if (!form) return; for (const key of ['task_name', 'description', 'duration_hours'] as const) { const input = form.elements.namedItem(key) as HTMLInputElement | null; if (input) input.value = String(template.definition[key] || ''); } }} /></div></section>
            <AttachmentPicker files={files} onChange={setFiles} disabled={busy || uploading} />{uploadProgress !== null && <div className="advanced-upload-progress" role="progressbar" aria-label="File upload progress" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}><span>Uploading files {uploadProgress}%</span><i style={{ width: `${uploadProgress}%` }} /></div>}
            </div><div className="drawer-form-footer" style={{ flexWrap: 'wrap' }}>{creationAttempted && !busy && creationError && <div className="qa-message is-error" role="alert" style={{ width: '100%', margin: 0 }}>{creationError}</div>}<button type="button" className="btn btn-outline-secondary" disabled={uploading} onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={busy || uploading || !assignee || !assigneeTimezone}>{uploading ? 'Saving…' : 'Create task'}</button></div>
        </form></DialogPanel></Dialog>
    </div>;
}
