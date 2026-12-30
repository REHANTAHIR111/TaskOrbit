import TaskViewTabs, { type TaskView } from '../components/TaskViewTabs';
import Knowledge from '../components/Knowledge';
import Calendar from './Calendar';
import TaskListToolbar, { SubtaskLinks, useListName, type ListTools } from '../components/TaskListToolbar';
import TaskVoice from '../components/TaskVoice';
import TaskModalExpand from '../components/TaskModalExpand';
import { uploadTaskFile } from '../components/uploadTaskFile';
import { TaskAdvancedDraft, type AdvancedValues, type TaskField } from '../components/TaskAdvanced';
import DateField, { nonWorkingDate, enhanceDateInputs } from '../components/DateField';
import { WorkflowPanel, workflowLabels } from '../components/TaskWorkflow';
import { GitBranch, X } from '../components/Icons';
import RepeatedHourFields from '../components/RepeatedHourFields';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { UsersRound, Search, Plus, Trash2, RotateCcw } from '../components/Icons';
import SelectField from '../components/SelectField';
import { get, post } from './api/ApiCalls';
import Swal from 'sweetalert2';
import { Api } from './api/Api';
import AttachmentPicker from '../components/AttachmentPicker';
import { toYmd } from './dashboard/dashboardData';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle2, Copy, RefreshCw } from '../components/Icons';
import { useContextMenu } from '../components/ContextMenu';
import { Pencil } from '../components/Icons';
import '../components/Layouts/WorkspaceDrawer.css';
import TaskTable, { compareTaskGroups, taskCustomText, type TaskSort } from '../components/TaskTable';
import TaskBoard, { type BoardTask } from '../components/TaskBoard';
import TaskBulkReview from '../components/TaskBulkReview';
import TaskSavedViews from '../components/TaskSavedViews';
import TaskRuleFilters, { matchesTaskRules, type TaskRule, type TaskRuleMode } from '../components/TaskRuleFilters';
import AssigneePicker from '../components/AssigneePicker';
import { PageHeading } from '../components/Workspace';

type Member = { id: number; first_name: string; last_name: string };
type Team = { id: number; name: string; can_manage: boolean; can_view_all?: boolean; can_assign?: boolean; permissions?: string[]; self_member_id?: number | null; members: Member[] };
type Task = { subtask_ids?: number[]; workflow_enabled?: boolean; workflow_state?: string; workflow_version?: number; id: number; task_name: string; description?: string; priority?: string; due_date?: string; assignee_id: number; estimated_minutes: number; completed_at: string | null; timezone?: string; custom_values?: Record<string, unknown>; segments: { segment_date: string; start_time: string; end_time: string; display_start_date?: string; display_start_time?: string; display_end_date?: string; display_end_time?: string; display_start_offset?: string; display_end_offset?: string }[] };
type TrashedTask = { id: number; task_name: string; deleted_at: string; assignee_id: number };
type Save = (path: string, data: Record<string, unknown>) => Promise<boolean>;

const teamTaskSwal = Swal.mixin({
    customClass: { confirmButton: 'btn btn-primary', denyButton: 'btn btn-primary', cancelButton: 'btn btn-outline-secondary', popup: 'sweet-alerts' },
    buttonsStyling: false,
});

export default function TeamTasks({ workspace, team, busy, save, create, onManageMembers, creationError }: { creationError?: string; workspace: number; team: Team; busy: boolean; save: Save; create: (path: string, data: Record<string, unknown>) => Promise<number | null>; onManageMembers: () => void }) {
    const navigate = useNavigate();
    const context = useContextMenu();
    const [tasks, setTasks] = useState<Task[] | null>(null);
    const [customFields, setCustomFields] = useState<TaskField[]>([]);
    const [error, setError] = useState('');
    const [boardError, setBoardError] = useState('');
    const [boardMoving, setBoardMoving] = useState(false);
    const [revision, setRevision] = useState(0);
    const [assignee, setAssignee] = useState('');
    const [mode, setMode] = useState('automatic');
    const [priority, setPriority] = useState('');
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState('all');
    const [assigneeFilter, setAssigneeFilter] = useState('');
    const [rules, setRules] = useState<TaskRule[]>([]);
    const [ruleMode, setRuleMode] = useState<TaskRuleMode>('all');
    const [view, setView] = useState<TaskView>('list');
    const [workflowTask, setWorkflowTask] = useState<number | null>(null);
    const [creating, setCreating] = useState(false);
    const [creationGroup, setCreationGroup] = useState<{ label: string; stage?: string; completed?: boolean; overdue?: boolean }>();
    const [creationAttempted, setCreationAttempted] = useState(false);
    const creationForm = useRef<HTMLFormElement>(null);
    const [advanced, setAdvanced] = useState<AdvancedValues>({});
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const [voiceBusy, setVoiceBusy] = useState(false);
    const [voiceFile, setVoiceFile] = useState<File | null>(null);
    const [deadline, setDeadline] = useState('');
    const [files, setFiles] = useState<File[]>([]);
    const [fileNotice, setFileNotice] = useState('');
    const [uploading, setUploading] = useState(false);
    const [selectedTasks, setSelectedTasks] = useState<Task[]>([]);
    const [bulkMode, setBulkMode] = useState<'delete' | 'complete' | 'reopen' | null>(null);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(10);
    const [sort, setSort] = useState<TaskSort>({ columnAccessor: 'task_name', direction: 'asc' });
    const [secondarySort, setSecondarySort] = useState<TaskSort | null>(null);
    const [groupBy, setGroupBy] = useState<'none' | 'schedule' | 'progress' | 'priority' | 'assignee' | 'due_date'>('progress');
    const orderKey = `taskorbit:team-task-order:${localStorage.getItem('user_id')}:${workspace}:${team.id}`;
    const [manualIds, setManualIds] = useState<string[]>([]);
    useEffect(() => {
        try { const saved = JSON.parse(localStorage.getItem(orderKey) || '[]'); setManualIds(Array.isArray(saved) ? saved.filter((id: unknown) => typeof id === 'string') : []); } catch { setManualIds([]); }
    }, [orderKey]);
    const [showTrash, setShowTrash] = useState(false);
    const [trashSearch, setTrashSearch] = useState('');
    const [trashSort, setTrashSort] = useState<'newest' | 'oldest' | 'name'>('newest');
    const [trashPage, setTrashPage] = useState(1);
    const [trashPageSize, setTrashPageSize] = useState(10);
    const [selectedTrash, setSelectedTrash] = useState<TrashedTask[]>([]);
    const [trashBulkOpen, setTrashBulkOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [trashed, setTrashed] = useState<TrashedTask[] | null>(null);
    const [timezoneInfo, setTimezoneInfo] = useState<{ assignee: string; timezone: string; settings?: any } | null>(null);
    const [timezoneError, setTimezoneError] = useState(false);
    const [timezoneRevision, setTimezoneRevision] = useState(0);
    const [endDay, setEndDay] = useState('');
    const [startClock, setStartClock] = useState('');
    const [endClock, setEndClock] = useState('');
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
            const choice = await teamTaskSwal.fire({ title: 'Move task to recycle bin?', text: 'Keep other schedules as they are, or preview moving later automatic team tasks earlier.', showCancelButton: true, showDenyButton: true, confirmButtonText: 'Preview reflow', denyButtonText: 'Delete only' });
            if (choice.isDenied) {
                if (await save(`${path}/${task.id}/delete`, {})) { setSelectedTasks(items => items.filter(item => item.id !== task.id)); refresh(); }
                return;
            }
            if (!choice.isConfirmed) return;
            const preview: any = await post(`${path}/${task.id}/delete-reflow-preview`, {});
            if (!preview?.success || !preview.data?.expected_hash || !Array.isArray(preview.data.moved)) { setError(preview?.message || 'Unable to preview reflow.'); return; }
            const describe = (segments: any[]) => segments.map(segment => `${String(segment.display_start_date || segment.segment_date).slice(0, 10)} ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${String(segment.display_end_time || segment.end_time).slice(0, 5)}${segment.display_end_date && segment.display_end_date !== segment.display_start_date ? ` (${segment.display_end_date})` : ''}${segment.display_start_offset && segment.display_end_offset && segment.display_start_offset !== segment.display_end_offset ? ` (UTC${segment.display_start_offset} → UTC${segment.display_end_offset})` : ''}`).join(', ');
            const lines = preview.data.moved.map((item: any) => `${item.task_name}: ${describe(item.before)} → ${describe(item.after)}`);
            const confirm = await teamTaskSwal.fire({ title: 'Review schedule changes', text: lines.length ? lines.join('\n') : 'No eligible tasks can move earlier. Other schedules remain unchanged.', showCancelButton: true, confirmButtonText: 'Delete and apply', cancelButtonText: 'Cancel' });
            if (confirm.isConfirmed && await save(`${path}/${task.id}/delete-reflow`, { expected_hash: preview.data.expected_hash })) { setSelectedTasks(items => items.filter(item => item.id !== task.id)); refresh(); }
        } catch {
            setError('Unable to preview or apply the schedule changes. Try again.');
        } finally { setDeleting(false); }
    };
    const restoreTask = async (task: TrashedTask) => {
        if (deleting || busy) return;
        setDeleting(true);
        try {
            const choice = await teamTaskSwal.fire({ title: 'Restore task?', text: 'Restore the saved schedule, or preview moving eligible conflicting team tasks.', showCancelButton: true, showDenyButton: true, confirmButtonText: 'Preview reflow', denyButtonText: 'Restore saved times' });
            if (choice.isDenied) {
                if (await save(`${path}/${task.id}/restore`, {})) refresh();
                return;
            }
            if (!choice.isConfirmed) return;
            const preview: any = await post(`${path}/${task.id}/restore-reflow-preview`, {});
            if (!preview?.success || !preview.data?.expected_hash || !Array.isArray(preview.data.moved)) { setError(preview?.message || 'Unable to preview restore.'); return; }
            const describe = (segments: any[]) => segments.map(segment => `${String(segment.display_start_date || segment.segment_date).slice(0, 10)} ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${String(segment.display_end_time || segment.end_time).slice(0, 5)}${segment.display_end_date && segment.display_end_date !== segment.display_start_date ? ` (${segment.display_end_date})` : ''}${segment.display_start_offset && segment.display_end_offset && segment.display_start_offset !== segment.display_end_offset ? ` (UTC${segment.display_start_offset} → UTC${segment.display_end_offset})` : ''}`).join(', ');
            const lines = preview.data.moved.map((item: any) => `${item.task_name}: ${describe(item.before)} → ${describe(item.after)}`);
            const confirm = await teamTaskSwal.fire({ title: 'Review restore', text: lines.length ? lines.join('\n') : 'The saved schedule is available. Other schedules remain unchanged.', showCancelButton: true, confirmButtonText: 'Restore and apply', cancelButtonText: 'Cancel' });
            if (confirm.isConfirmed && await save(`${path}/${task.id}/restore-reflow`, { expected_hash: preview.data.expected_hash })) refresh();
        } catch {
            setError('Unable to preview or apply the restore. Try again.');
        } finally { setDeleting(false); }
    };
    const restoreSelected = async () => {
        setDeleting(true);
        let restored = 0;
        try {
            for (const task of selectedTrash) {
                if (!can('tasks.restore', task) || !await save(`${path}/${task.id}/restore`, {})) {
                    setSelectedTrash(selectedTrash.slice(restored)); refresh();
                    return { success: false, message: `${restored} restored. ${task.task_name} could not be restored at its saved time. Review the remaining tasks individually for reflow.` };
                }
                restored++;
            }
            setSelectedTrash([]); refresh();
            return { success: true };
        } catch {
            setSelectedTrash(selectedTrash.slice(restored)); refresh();
            return { success: false, message: `${restored} restored. A later task could not be restored; review the remaining selection.` };
        } finally { setDeleting(false); }
    };
    useEffect(() => { setTasks(null); setCustomFields([]); setAssignee(team.can_manage ? '' : String(team.self_member_id || '')); setAssigneeFilter(''); }, [path, team.can_manage, team.self_member_id]);
    useEffect(() => {
        let active = true;
        void (get(path) as Promise<{ success: boolean; data?: Task[] } | undefined>).then(result => {
            if (!active) return;
            if (!result?.success || !result.data) { setError('Unable to load team tasks.'); setCustomFields([]); return; }
            setTasks(result.data); setCustomFields(Array.isArray((result as any).fields) ? (result as any).fields : []); setSelectedTasks(selected => selected.flatMap(item => { const current = result.data?.find(task => task.id === item.id); return current ? [current] : []; })); setError('');
        });
        return () => { active = false; };
    }, [path, revision, team.can_manage, team.self_member_id]);
    useEffect(() => { setTrashed(null); setSelectedTrash([]); setTrashPage(1); }, [showTrash, workspace, team.id]);
    useEffect(() => {
        if (!showTrash) return;
        let active = true;
        void (get(`workspaces/${workspace}/teams/${team.id}/trash`) as Promise<{ success: boolean; data?: TrashedTask[] } | undefined>).then(result => {
            if (!active) return;
            if (!result?.success || !result.data) { setTrashed([]); setSelectedTrash([]); setError('Unable to load the team recycle bin.'); return; }
            setTrashed(result.data); setSelectedTrash(selected => selected.flatMap(item => { const current = result.data?.find(task => task.id === item.id); return current ? [current] : []; })); setError('');
        });
        return () => { active = false; };
    }, [showTrash, workspace, team.id, revision]);
    useEffect(() => { setSelectedTrash([]); setTrashPage(1); }, [trashSearch, trashSort]);
    const openCreate = (label?: string, task?: Task, boardStage?: string) => {
        const progress = Boolean(boardStage || (label && groupBy === 'progress'));
        const target = label && task && groupBy === 'assignee' ? task.assignee_id : undefined;
        const eligible = target && team.members.some(member => member.id === target) && (team.can_assign || team.can_manage || target === team.self_member_id);
        setAssignee(eligible ? String(target) : team.can_assign || team.can_manage ? '' : String(team.self_member_id || ''));
        setPriority(label && groupBy === 'priority' ? task?.priority || '' : '');
        setVoiceFile(null);
        setEndDay(''); setStartClock(''); setEndClock('');
        setDeadline(progress && label === 'Overdue' ? toYmd(new Date(new Date().setDate(new Date().getDate() - 1))) : groupBy === 'due_date' && label ? task?.due_date?.slice(0, 10) || '' : '');
        setMode('automatic'); setStartDay(''); setAdvanced({}); setCreationAttempted(false);
        setCreationGroup(label ? { label: groupBy === 'priority' && !boardStage ? label.charAt(0).toUpperCase() + label.slice(1) : label, stage: boardStage ? (boardStage === 'pending' || (boardStage === 'completed' && !tasks?.some(row => row.workflow_enabled)) ? undefined : boardStage) : progress && task?.workflow_enabled ? task.workflow_state : undefined, completed: progress && label === 'Completed', overdue: progress && label === 'Overdue' } : undefined);
        setCreating(true);
    };
    const applyCreationGroup = async (id: number) => {
        const stage = creationGroup?.stage;
        if (!stage && !creationGroup?.completed) return '';
        const endpoint = `${path}/${id}`;
        try {
            if (!stage) {
                const result: any = await post(`${endpoint}/completion`, { completed: true });
                return result?.success ? '' : 'Task created. Check completion permissions and requirements.';
            }
            const current: any = await get(`${endpoint}/workflow`);
            if (current?.success && current.data?.state === stage) return '';
            if (current?.success && current.data?.allowed_transitions?.includes(stage) && ['in_progress', 'backlog'].includes(stage)) {
                const result: any = await post(`${endpoint}/workflow`, { state: stage, expected_version: current.data.version });
                if (result?.success) return '';
            }
            setWorkflowTask(id);
            return `Task created. Follow the workflow to reach ${creationGroup?.label}.`;
        } catch { return 'Task created. Check its progress before continuing.'; }
    };
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (uploading || voiceBusy || !assigneeTimezone || !team.members.some(member => String(member.id) === assignee)) return;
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
            for (const file of voiceFile ? [...files, voiceFile] : files) {
                try { await uploadTaskFile(taskId, file, setUploadProgress); } catch { failed++; }
            }
            setUploadProgress(null);
            const groupNotice = await applyCreationGroup(taskId);
            setFileNotice([groupNotice, failed ? `Task created, but ${failed} file(s) failed to upload. Open its details to retry.` : ''].filter(Boolean).join(' '));
            form.reset(); setFiles([]); setMode('automatic'); setPriority(''); setAssignee(''); setCreating(false); refresh();
        } else setTimezoneRevision(value => value + 1); } finally { setUploading(false); }
    };
    const visible = (tasks || []).filter(task => {
        const name = `${task.task_name} ${team.members.find(member => member.id === task.assignee_id)?.first_name || ''} ${team.members.find(member => member.id === task.assignee_id)?.last_name || ''}`.toLowerCase();
        const overdue = !task.completed_at && Boolean(task.due_date && String(task.due_date).slice(0, 10) < toYmd(new Date()));
        const assignee = team.members.find(member => member.id === task.assignee_id);
        return name.includes(search.trim().toLowerCase()) && (!assigneeFilter || task.assignee_id === Number(assigneeFilter)) && (filter === 'all' || (filter === 'completed' ? Boolean(task.completed_at) : filter === 'overdue' ? overdue : !task.completed_at && !overdue))
            && matchesTaskRules({ task_name: task.task_name, priority: task.priority, assignee: assignee ? `${assignee.first_name} ${assignee.last_name}` : '', due_date: task.due_date, completed_at: task.completed_at }, rules, ruleMode);
    });
    const today = toYmd(new Date());
    const progressLabel = (task: Task) => {
        if (task.workflow_enabled) return workflowLabels[task.workflow_state || 'assigned'] || task.workflow_state || 'Assigned';
        return task.completed_at ? 'Completed' : task.due_date && String(task.due_date).slice(0, 10) < today ? 'Overdue' : 'Pending';
    };
    const groupLabel = (task: Task) => {
        if (groupBy === 'due_date') return task.due_date?.slice(0, 10) || 'No due date';
        if (groupBy === 'schedule') return task.segments?.length ? 'Scheduled' : 'Needs planning';
        if (groupBy === 'progress') return progressLabel(task);
        if (groupBy === 'priority') return task.priority ? task.priority.replace(/_/g, ' ') : 'No priority';
        const member = team.members.find(person => person.id === task.assignee_id);
        return member ? `${member.first_name} ${member.last_name}`.trim() : `Member #${task.assignee_id}`;
    };
    const effectiveGroup = groupBy !== 'none' && sort.columnAccessor !== 'manual';
    const ordered = [...visible].sort((a, b) => {
        const groupOrder = effectiveGroup ? compareTaskGroups(groupBy, groupLabel(a), groupLabel(b)) : 0;
        if (groupOrder) return groupOrder;
        if (sort.columnAccessor === 'manual') { const left = manualIds.indexOf(String(a.id)); const right = manualIds.indexOf(String(b.id)); return (left < 0 ? manualIds.length : left) - (right < 0 ? manualIds.length : right); }
        const left = String(a[sort.columnAccessor as keyof Task] ?? '');
        const right = String(b[sort.columnAccessor as keyof Task] ?? '');
        const first = left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }) * (sort.direction === 'asc' ? 1 : -1);
        if (first || !secondarySort || secondarySort.columnAccessor === sort.columnAccessor) return first || a.id - b.id;
        const secondLeft = String(a[secondarySort.columnAccessor as keyof Task] ?? '');
        const secondRight = String(b[secondarySort.columnAccessor as keyof Task] ?? '');
        return secondLeft.localeCompare(secondRight, undefined, { numeric: true, sensitivity: 'base' }) * (secondarySort.direction === 'asc' ? 1 : -1) || a.id - b.id;
    });
    const moveTask = (source: string | number, target: string | number, position: 'before' | 'after') => {
        if (busy || deleting || source === target) return;
        const ids = [...ordered.map(task => String(task.id)), ...(tasks || []).map(task => String(task.id))];
        const order = [...new Set(ids)].filter(id => id !== String(source));
        const index = order.indexOf(String(target));
        if (index < 0) return;
        order.splice(index + (position === 'after' ? 1 : 0), 0, String(source));
        setManualIds(order); setSort({ columnAccessor: 'manual', direction: 'asc' }); setGroupBy('none');
        try { localStorage.setItem(orderKey, JSON.stringify(order)); } catch { void Swal.fire({ toast: true, position: 'top-end', icon: 'info', title: 'Order saved for this session only.', timer: 2500, showConfirmButton: false }); }
    };
    const currentPage = Math.min(page, Math.max(1, Math.ceil(ordered.length / pageSize)));
    const bulkDelete = async () => {
        if (busy || deleting || !selectedTasks.length) return { success: false, message: 'Select at least one task.' };
        const ids = selectedTasks.map(task => task.id);
        const scope = path;
        setDeleting(true);
        try {
            if (await save(`${scope}/bulk-delete`, { ids })) { setSelectedTasks([]); refresh(); return { success: true }; }
            return { success: false, message: 'No tasks were moved. Refresh and review your selection.' };
        } catch { return { success: false, message: 'Unable to move selected tasks. Your selection is still available.' }; }
        finally { setDeleting(false); }
    };
    const bulkCompletion = async (completed: boolean) => {
        if (busy || deleting || !selectedTasks.length) return { success: false, message: 'Select at least one task.' };
        setDeleting(true);
        let changed = 0;
        try {
            for (const task of selectedTasks) {
                if (Boolean(task.completed_at) === completed) continue;
                if (!await save(`${path}/${task.id}/completion`, { completed })) { refresh(); return { success: false, message: changed ? `${changed} task(s) changed before another update failed. Review the refreshed list.` : 'No tasks were changed. Review your permissions and try again.' }; }
                changed++;
            }
            setSelectedTasks([]); refresh(); return { success: true };
        } catch { refresh(); return { success: false, message: changed ? `${changed} task(s) changed before another update failed. Review the refreshed list.` : 'Unable to update selected tasks.' }; }
        finally { setDeleting(false); }
    };
    const moveBoardTask = async (card: BoardTask, target: string) => {
        const task = tasks?.find(item => item.id === card.id);
        if (!task || busy || deleting || boardMoving) return;
        setBoardMoving(true); setBoardError('');
        try {
            if (!task.workflow_enabled) {
                if (!['pending', 'completed'].includes(target)) { setBoardError('Enable a workflow on this task before moving it to a workflow stage.'); return; }
                if (await save(`${path}/${task.id}/completion`, { completed: target === 'completed' })) refresh();
                return;
            }
            if (target === 'pending') { setBoardError('This task uses a workflow. Choose one of its workflow stages.'); return; }
            const endpoint = `${path}/${task.id}/workflow`;
            const current: any = await get(endpoint);
            if (!current?.success || !current.data) { setBoardError('Unable to load current workflow permissions.'); return; }
            if (!current.data.allowed_transitions?.includes(target)) { setBoardError('This move is not available for your role or the current task stage.'); return; }
            if (target === 'rejected' || target === 'in_review') { setWorkflowTask(task.id); return; }
            const result: any = await post(endpoint, { state: target, expected_version: current.data.version });
            if (!result?.success) { setBoardError(result?.message || 'The task changed before this move. Refresh and try again.'); refresh(); return; }
            refresh();
        } catch { setBoardError('Unable to move this task. Refresh and try again.'); }
        finally { setBoardMoving(false); }
    };
    const visibleTrash = (trashed || []).filter(task => `${task.task_name} ${team.members.find(member => member.id === task.assignee_id)?.first_name || ''}`.toLocaleLowerCase().includes(trashSearch.trim().toLocaleLowerCase())).sort((a, b) => trashSort === 'name' ? a.task_name.localeCompare(b.task_name) : trashSort === 'oldest' ? a.deleted_at.localeCompare(b.deleted_at) : b.deleted_at.localeCompare(a.deleted_at));
    const currentTrashPage = Math.min(trashPage, Math.max(1, Math.ceil(visibleTrash.length / trashPageSize)));
    const listName = useListName('team-' + workspace + '-' + team.id);
    const taskLookup = new Map((tasks || []).map(task => [Number(task.id), task] as const));
    const tools: ListTools = {
        ...listName,
        add: (can('tasks.create') || team.can_assign) && team.members.length > 0 && <button type="button" className="btn btn-primary" onClick={() => openCreate()}><Plus size={14} /> Add task</button>,
        search: <label className="team-list-search"><Search size={16} /><input type="search" aria-label="Search team tasks" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search tasks or assignees" /></label>,
        searching: !!search,
        filters: <>
            <SelectField aria-label="Filter team tasks" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}><option value="all">All tasks</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></SelectField>
            <SelectField aria-label="Filter team tasks by assignee" value={assigneeFilter} onChange={event => { setAssigneeFilter(event.target.value); setPage(1); }}><option value="">All assignees</option>{team.members.map(member => <option key={member.id} value={member.id}>{member.first_name} {member.last_name}</option>)}</SelectField>
            <TaskRuleFilters rules={rules} mode={ruleMode} onChange={setRules} onModeChange={setRuleMode} />
        </>,
        filterCount: Number(filter !== 'all') + Number(!!assigneeFilter) + rules.filter(rule => rule.value.trim()).length,
        reset: () => { setSearch(''); setAssigneeFilter(''); setFilter('all'); setRules([]); setRuleMode('all'); setPage(1); },
        sorts: <>
            <SelectField aria-label="Sort team tasks" value={sort.columnAccessor} onChange={event => { setPage(1); setSort({ columnAccessor: event.target.value, direction: 'asc' }); if (event.target.value === 'manual') setGroupBy('none'); }}><option value="manual">Manual order</option><option value="task_name">Task name</option><option value="estimated_minutes">Duration</option><option value="due_date">Due date</option><option value="priority">Priority</option></SelectField>
            {sort.columnAccessor !== 'manual' && <>
                <SelectField aria-label="Sort direction" value={sort.direction} onChange={event => { setSort({ ...sort, direction: event.target.value === 'asc' ? 'asc' : 'desc' }); setPage(1); }}>
                    <option value="asc">Ascending</option><option value="desc">Descending</option>
                </SelectField>
                <SelectField aria-label="Then sort team tasks by" value={secondarySort ? `${secondarySort.columnAccessor}:${secondarySort.direction}` : ''} onChange={event => { const [columnAccessor, direction] = event.target.value.split(':'); setSecondarySort(columnAccessor ? { columnAccessor, direction: direction as 'asc' | 'desc' } : null); }}><option value="">Then sort by…</option><option value="task_name:asc">Name A–Z</option><option value="task_name:desc">Name Z–A</option><option value="estimated_minutes:asc">Duration shortest</option><option value="estimated_minutes:desc">Duration longest</option><option value="due_date:asc">Due date earliest</option><option value="due_date:desc">Due date latest</option><option value="priority:asc">Priority A–Z</option><option value="priority:desc">Priority Z–A</option></SelectField>
            </>}
        </>,
        views: <TaskSavedViews layoutKey="team-tasks" workspace={workspace} team={team.id} canShare={team.can_manage} definition={{ search, filter, ...(assigneeFilter ? { assignee_id: assigneeFilter } : {}), sort: sort.columnAccessor, direction: sort.direction, ...(secondarySort ? { secondary_sort: secondarySort.columnAccessor, secondary_direction: secondarySort.direction } : {}), group_by: effectiveGroup ? groupBy : 'none', rules: rules.filter(rule => rule.value.trim()), rule_mode: ruleMode }} onApply={saved => { setSearch(saved.search || ''); setFilter(saved.filter || 'all'); setAssigneeFilter(saved.assignee_id && team.members.some(member => member.id === Number(saved.assignee_id)) ? String(saved.assignee_id) : ''); const columnAccessor = saved.sort || 'task_name'; setSort({ columnAccessor, direction: saved.direction || 'asc' }); setSecondarySort(saved.secondary_sort ? { columnAccessor: saved.secondary_sort, direction: saved.secondary_direction || 'asc' } : null); setGroupBy(columnAccessor === 'manual' ? 'none' : saved.group_by === 'schedule' || saved.group_by === 'progress' || saved.group_by === 'due_date' || saved.group_by === 'priority' || saved.group_by === 'assignee' ? saved.group_by : 'none'); setRules(saved.rules || []); setRuleMode(saved.rule_mode || 'all'); setPage(1); }} />,
        groups: ['progress', 'due_date', 'priority', 'assignee', 'schedule'],
        group: effectiveGroup ? groupBy : 'none',
        onGroup: key => {
            if (key !== 'none' && sort.columnAccessor === 'manual') setSort({ columnAccessor: 'task_name', direction: 'asc' });
            setGroupBy(key as typeof groupBy);
            setPage(1);
        },
    };
    const [groupTrash, setGroupTrash] = useState(true);
    const trashTools: ListTools = {
        search: <label className="team-list-search"><Search size={16} /><input type="search" aria-label="Search deleted team tasks" value={trashSearch} onChange={event => setTrashSearch(event.target.value)} placeholder="Search deleted tasks or assignees" /></label>,
        searching: !!trashSearch,
        sorts: <SelectField aria-label="Sort deleted team tasks" value={trashSort} onChange={event => setTrashSort(event.target.value as typeof trashSort)}><option value="newest">Recently deleted</option><option value="oldest">Oldest first</option><option value="name">Task name</option></SelectField>,
        groups: ['deleted'], group: groupTrash ? 'deleted' : 'none', onGroup: key => setGroupTrash(key === 'deleted'),
    };
    const trashList = <div className="orbit-page-stack">
        <PageHeading title="Team recycle bin" description="Recover deleted team tasks or remove them permanently." />
        <div className="orbit-open-list">
            <div className="orbit-table-tools orbit-table-actions">
                <span className="orbit-table-count" aria-live="polite">{visibleTrash.length} deleted · {selectedTrash.length} selected</span>
                <div className="orbit-page-actions">
                    <button type="button" className="btn btn-outline-primary gap-2" disabled={!visibleTrash.length || deleting} onClick={() => setSelectedTrash(visibleTrash)}>
                        Select results
                    </button>
                    <button type="button" className="btn btn-outline-secondary gap-2" onClick={() => setSelectedTrash([])} disabled={!selectedTrash.length || deleting}>
                        Clear selection
                    </button>
                    <button type="button" className="btn btn-success gap-2" disabled={!selectedTrash.length || busy || deleting || selectedTrash.some(task => !can('tasks.restore', task))} onClick={() => setTrashBulkOpen(true)}>
                        <RotateCcw size={15} /> Restore
                    </button>
                </div>
            </div>
            <TaskTable tools={trashTools} layoutKey={`team-trash-${workspace}-${team.id}`} group={groupTrash ? task => task.deleted_at?.slice(0, 10) || 'Unknown date' : undefined} groupKey="deletion date" records={visibleTrash.slice((currentTrashPage - 1) * trashPageSize, currentTrashPage * trashPageSize)} allMatchingRecords={visibleTrash.length <= 100 ? visibleTrash : undefined} selectedRecords={selectedTrash} onSelectedRecordsChange={setSelectedTrash} sortStatus={{ columnAccessor: trashSort === 'name' ? 'task_name' : 'deleted_at', direction: trashSort === 'oldest' ? 'asc' : trashSort === 'name' ? 'asc' : 'desc' }} onSortStatusChange={next => { setTrashSort(next.columnAccessor === 'task_name' ? 'name' : next.direction === 'asc' ? 'oldest' : 'newest'); setTrashPage(1); }} page={currentTrashPage} recordsPerPage={trashPageSize} totalRecords={visibleTrash.length} onPageChange={setTrashPage} recordsPerPageOptions={[10, 25, 50]} onRecordsPerPageChange={size => { setTrashPageSize(size); setTrashPage(1); }} fetching={trashed === null || deleting} noRecordsText={trashSearch ? "No deleted team tasks match your search." : "The team recycle bin is empty."} contextActions={task => [{ label: 'Restore task', icon: RotateCcw, disabled: busy || deleting || !can('tasks.restore', task), run: () => restoreTask(task) }]} columns={[
                { accessor: 'task_name', title: 'Task name', sortable: true, render: task => <strong>{task.task_name || '—'}</strong> },
                { accessor: 'id', title: 'ID', sortable: false, render: task => <span className="to-task-duration-pill">{task.id}</span> },
                { accessor: 'assignee_id', title: 'Assignee', render: task => { const member = team.members.find(item => item.id === task.assignee_id); return member ? `${member.first_name} ${member.last_name}` : 'Team member'; } },
                { accessor: 'deleted_at', title: 'Deleted on', sortable: true, render: task => task.deleted_at ? new Date(task.deleted_at).toLocaleString() : '—' },
            ]} />
        </div>
        <TaskBulkReview open={trashBulkOpen && selectedTrash.length > 0} onClose={() => setTrashBulkOpen(false)} items={selectedTrash.map(task => ({ id: task.id, name: task.task_name, detail: team.members.find(member => member.id === task.assignee_id)?.first_name || 'Team member', blocked: can('tasks.restore', task) ? undefined : 'Your role cannot restore this task.' }))} title="Review team task restores" description="Restore selected tasks at their saved times, one at a time. If a saved time conflicts, earlier restores remain and you can preview reflow for the remaining task individually." choices={[{ key: 'restore', label: 'Restore selected', description: 'Existing schedules remain unchanged.' }]} onAction={restoreSelected} />
    </div>;
    return <div className="team-tasks" onContextMenu={event => {
        if (event.shiftKey || (event.target as HTMLElement).closest('input, textarea, [contenteditable="true"]')) return;
        context.open(event, team.name, [
            { label: 'New team task', icon: Plus, disabled: busy || !(can('tasks.create') || team.can_assign) || !team.members.length, run: () => openCreate() },
            { label: 'Refresh tasks', icon: RefreshCw, run: refresh },
            { label: showTrash ? 'Back to tasks' : 'Team recycle bin', icon: Trash2, run: () => { setError(''); setShowTrash(!showTrash); setSelectedTasks([]); } },
        ]);
    }}>{context.view}
        <div className="team-tasks-heading">
            {!showTrash && <TaskViewTabs key={workspace + ":" + team.id} scope={workspace + ":" + team.id} view={view} select={value => { setSelectedTasks([]); setView(value); }} list={<><listName.Glyph size={14} />{listName.title || 'List'}</>} />}
            <div className="team-heading-members">
                {team.members.slice(0, 5).map(member => <span className="orbit-avatar" key={member.id} title={`${member.first_name} ${member.last_name}`}>{member.first_name?.[0]}{member.last_name?.[0]}</span>)}
                <span>{team.members.length} {team.members.length === 1 ? 'member' : 'members'}</span>
            </div>
            <button type="button" className="btn btn-outline-secondary" onClick={() => { setError(''); setShowTrash(!showTrash); setSelectedTasks([]); }}>{showTrash ? 'Back to tasks' : 'Team recycle bin'}</button>
        </div>
        {fileNotice && <p role="alert">{fileNotice}</p>}
        {!showTrash && (view === 'board' || (error && view === 'list')) && <TaskListToolbar tools={{ ...tools, groups: undefined, rename: undefined, title: view === 'board' ? 'Board' : 'List' }} />}
        {error ? <div className="qa-message is-error" role="alert">{error} <button type="button" className="btn btn-outline-secondary" onClick={refresh}>Retry</button></div> : showTrash ? trashList : <>
            {view === 'list' && selectedTasks.length > 0 && <div className="team-bulk-actions"><span>{selectedTasks.length} selected</span><button type="button" className="btn btn-outline-danger" disabled={busy || deleting} onClick={() => setBulkMode('delete')}><Trash2 size={15} /> Review delete</button><button type="button" className="btn btn-outline-secondary" disabled={busy || deleting} onClick={() => setBulkMode('complete')}>Review completion</button><button type="button" className="btn btn-outline-secondary" disabled={busy || deleting} onClick={() => setBulkMode('reopen')}>Review reopen</button><button type="button" className="btn btn-outline-secondary" onClick={() => { setSelectedTasks([]); setBulkMode(null); }}>Clear</button></div>}
            <TaskBulkReview open={bulkMode !== null && selectedTasks.length > 0} onClose={() => setBulkMode(null)} items={selectedTasks.map(task => ({ id: task.id, name: task.task_name, detail: team.members.find(member => member.id === task.assignee_id)?.first_name || `Member #${task.assignee_id}`, blocked: bulkMode === 'delete' ? selectedTasks.length > 100 ? 'Select at most 100 tasks for one delete action.' : !can('tasks.delete', task) ? 'Your role cannot delete this task.' : undefined : task.workflow_enabled ? 'Use Workflow & QA for this task.' : !can('tasks.complete', task) ? 'Your role cannot change this task’s progress.' : undefined }))} title={bulkMode === 'delete' ? 'Review team task deletion' : bulkMode === 'complete' ? 'Review task completion' : 'Review task reopening'} description={bulkMode === 'delete' ? 'Selected tasks will move to the team recycle bin together. Other schedules stay unchanged.' : 'Review every selected task and your permissions before applying this progress change.'} choices={[{ key: bulkMode || 'delete', label: bulkMode === 'delete' ? 'Move to recycle bin' : bulkMode === 'complete' ? 'Complete selected' : 'Reopen selected', description: bulkMode === 'delete' ? 'You can restore these tasks later. For schedule reflow, use the individual task preview.' : 'Progress updates save one task at a time; if a later update fails, earlier changes remain.', danger: bulkMode === 'delete' }]} onAction={() => bulkMode === 'delete' ? bulkDelete() : bulkCompletion(bulkMode === 'complete')} />
            {view === 'calendar' && <Calendar key={path} embedded workspace={workspace} team={team.id} members={team.members} />}
            {view === 'knowledge' && <Knowledge key={path} endpoint={`workspaces/${workspace}/teams/${team.id}/knowledge`} />}
            {view === 'board' && <>{boardError && <div className="qa-message is-error" role="alert">{boardError}<button type="button" className="btn btn-outline-secondary" onClick={() => setBoardError('')}>Dismiss</button></div>}<TaskBoard onAddTask={(can('tasks.create') || team.can_assign) && team.members.length ? stage => openCreate(stage.label, undefined, stage.id) : undefined} tasks={ordered.map(task => ({ id: task.id, task_name: task.task_name, description: task.description, stage: task.workflow_enabled ? task.workflow_state || 'assigned' : task.completed_at ? 'completed' : 'pending', workflow: task.workflow_enabled, assignee: team.members.find(member => member.id === task.assignee_id)?.first_name, priority: task.priority, due_date: task.due_date, href: `/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit` }))} stages={[{ id: 'pending', label: 'Pending' }, ...Object.entries(workflowLabels).filter(([id]) => id !== 'completed').map(([id, label]) => ({ id, label })), { id: 'completed', label: 'Completed' }]} busy={busy || deleting || boardMoving} onMove={moveBoardTask} onOpenStage={card => setWorkflowTask(card.id)} /></>}
            {view === 'list' && <TaskTable tools={tools} layoutKey="team-tasks" taskHref={task => `/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`} canRename={task => can('tasks.edit', task)} onRename={async (task, name, expectedName) => { const result: any = await post(`task/${task.id}/rename`, { task_name: name, expected_name: expectedName }); if (result?.success) refresh(); return { success: Boolean(result?.success), message: result?.message }; }} contextActions={task => [
                { label: 'Edit task', icon: Pencil, disabled: !can('tasks.edit', task), run: () => navigate(`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`) },
                ...(task.workflow_enabled ? [{ label: 'Workflow & QA', icon: GitBranch, run: () => setWorkflowTask(task.id) }] : [{ label: task.completed_at ? 'Reopen task' : 'Complete task', icon: task.completed_at ? RotateCcw : CheckCircle2, disabled: busy || !can('tasks.complete', task), run: async () => { if (await save(`${path}/${task.id}/completion`, { completed: !task.completed_at })) refresh(); } }]),
                { label: 'Copy task link', icon: Copy, run: () => navigator.clipboard.writeText(new URL(`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`, window.location.origin).href) },
                { label: 'Move to recycle bin', icon: Trash2, danger: true, separator: true, disabled: busy || deleting || !can('tasks.delete', task), run: () => removeTask(task) },
            ]} group={effectiveGroup ? groupLabel : undefined} groupKey={groupBy}
                onAddTask={(can('tasks.create') || team.can_assign) && team.members.length && !busy && !uploading ? openCreate : undefined}
                fieldScope={team.can_manage || team.permissions?.includes('tasks.configure') ? { workspace, team: team.id, onSaved: refresh } : undefined}
                onMove={!busy && !deleting ? moveTask : undefined} records={ordered.slice((currentPage - 1) * pageSize, currentPage * pageSize)} allMatchingRecords={ordered.length <= 100 ? ordered : undefined} selectedRecords={selectedTasks} onSelectedRecordsChange={records => { if (!busy && !deleting) setSelectedTasks(records); }} sortStatus={sort} onSortStatusChange={next => { setSort(next); if (next.columnAccessor === 'manual') setGroupBy('none'); }} page={currentPage} recordsPerPage={pageSize} totalRecords={ordered.length} onPageChange={setPage} recordsPerPageOptions={[10, 25, 50]} onRecordsPerPageChange={size => { setPageSize(size); setPage(1); }} fetching={tasks === null} noRecordsText={tasks?.length ? 'No tasks match these filters.' : 'No team tasks yet.'} columns={[
                { accessor: 'task_name', title: 'Task', sortable: true, render: task => <div><Link className="team-task-link" to={`/workspaces/${workspace}/teams/${team.id}/tasks/${task.id}/edit`}>{task.task_name}</Link>
                    <SubtaskLinks key={String(listName.expanded)} expanded={listName.expanded} ids={task.subtask_ids} tasks={taskLookup} path={`/workspaces/${workspace}/teams/${team.id}/tasks/:id/edit`} />
                </div> },
                { accessor: 'assignee_id', title: 'Assignee', render: task => {
                    const member = team.members.find(person => person.id === task.assignee_id);
                    return member ? <span className="task-assignee" title={`${member.first_name} ${member.last_name}`}>
                        <span className="orbit-avatar" aria-hidden="true">{member.first_name?.[0]}{member.last_name?.[0]}</span>{member.first_name}
                    </span> : `Member #${task.assignee_id}`;
                } },
                { accessor: 'estimated_minutes', title: 'Duration', sortable: true, render: task => <span className="to-task-duration-pill">{Number((task.estimated_minutes / 60).toFixed(2))} h</span> },
                { accessor: 'schedule', title: 'Schedule', render: task => task.segments?.length ? <div>{task.segments.map((segment, index) => {
                    const startDate = String(segment.display_start_date || segment.segment_date).slice(0, 10);
                    const endDate = String(segment.display_end_date || startDate).slice(0, 10);
                    const label = `${startDate} · ${String(segment.display_start_time || segment.start_time).slice(0, 5)}–${endDate !== startDate ? `${endDate} ` : ''}${String(segment.display_end_time || segment.end_time).slice(0, 5)}`;
                    const content = <><span>{label}</span>{segment.display_start_offset && <small className="block editor-muted">UTC{segment.display_start_offset}{segment.display_end_offset && segment.display_end_offset !== segment.display_start_offset ? ` to UTC${segment.display_end_offset}` : ''}</small>}</>;
                    return index === 0 ? <div key={index}>{content}<small className="block editor-muted">{task.timezone}</small></div> : <details key={index}><summary>Segment {index + 1}</summary>{content}</details>;
                })}</div> : <span className="editor-muted">Unscheduled</span> },
                { accessor: 'due_date', title: 'Due date', sortable: true, render: task => task.due_date ? <span className="task-due-date">{String(task.due_date).slice(0, 10)}</span> : <span className="to-table-muted">{ '\u2014' }</span> },
                { accessor: 'priority', title: 'Priority', sortable: true, render: task => { const value = task.priority || 'Not set'; const tone = String(task.priority || '').toLowerCase(); return <span className={`to-priority-pill${['urgent', 'high', 'medium', 'low'].includes(tone) ? ` is-${tone}` : ''}`}><i aria-hidden="true" />{value}</span>; } },
                { accessor: 'progress', title: 'Progress', render: task => task.workflow_enabled ? <button className="qa-stage" data-state={task.workflow_state} onClick={() => setWorkflowTask(task.id)}><GitBranch size={14} />{progressLabel(task)}</button> : (() => { const status = progressLabel(task); return <button type="button" className={`to-status-pill${status === 'Completed' ? ' is-enabled' : status === 'Overdue' ? ' is-overdue' : ''}`} disabled={busy || !can('tasks.complete', task)} onClick={() => void save(`${path}/${task.id}/completion`, { completed: !task.completed_at }).then(ok => { if (ok) refresh(); })}><i aria-hidden="true" />{status}</button>; })() },
                ...customFields.map(field => ({ accessor: `custom_${field.id}`, title: field.name, render: (task: Task) => <span className="task-custom-value" title={taskCustomText(task.custom_values?.[field.id], field.type)}>{taskCustomText(task.custom_values?.[field.id], field.type)}</span> })),
            ]} />}
        </>}
        {team.can_manage && team.members.length === 0 && <div className="team-members-empty"><UsersRound size={20} /><div><strong>Add people to this team first</strong><p>Only active members of this team can be assigned tasks. Workspace or department membership alone does not add them to a team.</p><button type="button" className="btn btn-outline-secondary" onClick={onManageMembers}>Manage team members</button></div></div>}
        <Dialog transition open={workflowTask !== null} onClose={() => setWorkflowTask(null)} className="workspace-drawer"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><GitBranch size={19} /></span><DialogTitle>Workflow & QA</DialogTitle></div><button className="orbit-icon-button" aria-label="Close task workflow" onClick={() => setWorkflowTask(null)}><X size={18} /></button></header><div className="workspace-drawer-body">{workflowTask !== null && <WorkflowPanel workspace={workspace} team={team.id} task={workflowTask} onChanged={refresh} />}</div></DialogPanel></Dialog>
        <Dialog transition open={creating} onClose={() => { if (!uploading) setCreating(false); }} className="workspace-drawer team-create-drawer"><div className="workspace-drawer-backdrop" aria-hidden="true" /><DialogPanel className="workspace-drawer-panel team-create-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><Plus size={18} /></span><DialogTitle>New task</DialogTitle></div><div className="task-modal-header-actions"><div data-task-tools-host /><TaskModalExpand /><button type="button" className="orbit-icon-button" aria-label="Close panel" disabled={uploading} onClick={() => setCreating(false)}><span aria-hidden="true" style={{ fontSize: 25, lineHeight: 1 }}>×</span></button></div></header><form ref={creationForm} onSubmit={submit} className="drawer-form team-create-form"><div className="workspace-drawer-body team-create-body">
            {creationGroup && <p className="task-create-context">Adding to <strong>{creationGroup.label}</strong>
                {creationGroup.stage && creationGroup.stage !== 'assigned' && ' · If this stage requires earlier steps, the workflow will open after creation.'}
                {creationGroup.completed && !creationGroup.stage && ' · Completion will be requested after creation.'}
                {creationGroup.overdue && ' · A past deadline is required. Scheduling rules still apply.'}
                {creationGroup.label === 'Needs planning' && ' · This form requires a schedule. Tasks with allocated time appear in Scheduled.'}
            </p>}
            {creating && <TaskVoice timeZone={assigneeTimezone || undefined} onBusy={setVoiceBusy} onAttachment={setVoiceFile} disabled={busy || uploading} onApply={draft => {
                const form = creationForm.current;
                if (!form) return;
                const title = form.elements.namedItem('task_name') as HTMLInputElement;
                const hours = form.elements.namedItem('duration_hours') as HTMLInputElement;
                const description = form.elements.namedItem('description') as HTMLTextAreaElement;
                if (!title.value.trim()) title.value = draft.name;
                if (!hours.value && draft.hours) hours.value = draft.hours;
                if (!priority && draft.priority) setPriority(draft.priority);
                if (!assignee && draft.assignee && (team.can_manage || team.can_assign)) {
                    const label = draft.assignee.toLowerCase();
                    const exact = team.members.filter(person => (person.first_name + ' ' + person.last_name).toLowerCase() === label);
                    const matches = exact.length ? exact : team.members.filter(person => person.first_name.toLowerCase() === label);
                    if (matches.length === 1) setAssignee(String(matches[0].id));
                }
                if (!startDay && draft.startDate) setStartDay(draft.startDate);
                if (!endDay && draft.endDate) setEndDay(draft.endDate);
                if (draft.startTime && !startClock && !endClock) {
                    setMode('manual');
                    setStartClock(draft.startTime);
                    setEndClock(draft.endTime);
                }
                if (!deadline && draft.dueDate) setDeadline(draft.dueDate);
                if (!description.value.trim().endsWith(draft.description)) description.value = [description.value.trim(), draft.description].filter(Boolean).join('\n');
            }} />}
            <div className="team-create-intro"><h4>Task details</h4><p>Add the information your team needs to get started.</p></div>
            <div className="task-field-row">
                <label>Task name<input className="form-input mt-1 w-full" name="task_name" required maxLength={255} disabled={busy} /></label>
                <AssigneePicker id="team-task-assignee" members={team.members.filter(member => team.can_manage || team.can_assign || member.id === team.self_member_id)} value={assignee} onChange={setAssignee} disabled={busy || !(team.can_manage || team.can_assign)} selfId={team.self_member_id} />
            </div>
            <div className="task-field-row task-field-trio">
                <label>Priority<SelectField aria-label="Task priority" value={priority} onChange={event => setPriority(event.target.value)} disabled={busy}><option value="">No priority</option>{priority && !['low', 'medium', 'high', 'urgent'].includes(priority) && <option value={priority}>{priority}</option>}<option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></SelectField></label>
                <div className="team-form-grid"><label>Duration (hours)<input className="form-input mt-1 w-full" type="number" name="duration_hours" min="0.0166666667" max="168" step="any" placeholder="e.g. 1.5" required disabled={busy} /></label><label>Scheduling<SelectField aria-label="Scheduling mode" value={mode} onChange={event => setMode(event.target.value)} disabled={busy}><option value="automatic">Automatic</option><option value="manual">Manual</option></SelectField></label></div>
            </div>
            <p className="editor-muted">{assigneeTimezone ? `Dates and times use ${assigneeTimezone}.` : assignee ? (timezoneError ? 'Could not load the assignee timezone.' : 'Loading the assignee timezone…') : 'Choose an assignee to see their timezone.'} {timezoneError && <button type="button" className="text-primary" onClick={() => setTimezoneRevision(value => value + 1)}>Retry</button>}</p>
            <div className="task-field-row task-field-trio">
                <div className="team-form-grid"><label>Start date<DateField className="form-input mt-1 w-full"  name="start_date" value={startDay} isDateDisabled={blockedDate} onChange={event => setStartDay(event.target.value)} required disabled={busy} /></label><label>End date<DateField className="form-input mt-1 w-full"  name="end_date" value={endDay} onChange={event => setEndDay(event.target.value)} min={startDay} isDateDisabled={blockedDate} required disabled={busy} /></label></div>
                <label>Deadline (optional)<DateField className="form-input mt-1 w-full"  name="due_date" value={deadline} onChange={event => setDeadline(event.target.value)} disabled={busy} /></label>
            </div>
            {mode === 'automatic' && <p className="editor-muted">Non-working days, holidays and full-day leave are unavailable in the calendar.</p>}
            {mode === 'manual' && <div className="team-form-grid"><label>Start time<input className="form-input mt-1 w-full" type="time" name="start_time" value={startClock} onChange={event => setStartClock(event.target.value)} required disabled={busy} /></label><label>End time<input className="form-input mt-1 w-full" type="time" name="end_time" value={endClock} onChange={event => setEndClock(event.target.value)} required disabled={busy} /></label></div>}
            {mode === 'manual' && <RepeatedHourFields disabled={busy} />}
            <label>Description<textarea className="form-textarea mt-1 w-full" name="description" rows={3} placeholder="Add context or instructions" disabled={busy} /></label>
            <section className="task-create-advanced"><div className="advanced-section-body"><TaskAdvancedDraft workspace={workspace} team={team.id} value={advanced} onChange={setAdvanced} onTemplate={template => { const form = creationForm.current; if (!form) return; for (const key of ['task_name', 'description', 'duration_hours'] as const) { const input = form.elements.namedItem(key) as HTMLInputElement | null; if (input) input.value = String(template.definition[key] || ''); } }} /></div></section>
            <AttachmentPicker files={files} onChange={setFiles} disabled={busy || uploading} />{uploadProgress !== null && <div className="advanced-upload-progress" role="progressbar" aria-label="File upload progress" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}><span>Uploading files {uploadProgress}%</span><i style={{ width: `${uploadProgress}%` }} /></div>}
            </div><div className="drawer-form-footer" style={{ flexWrap: 'wrap' }}>{creationAttempted && !busy && creationError && <div className="qa-message is-error" role="alert" style={{ width: '100%', margin: 0 }}>{creationError}</div>}<button type="button" className="btn btn-outline-secondary" disabled={uploading} onClick={() => setCreating(false)}>Cancel</button><button className="btn btn-primary" disabled={busy || uploading || voiceBusy || !assignee || !assigneeTimezone}>{uploading ? 'Saving…' : 'Create task'}</button></div>
        </form></DialogPanel></Dialog>
    </div>;
}
