import TaskViewTabs, { type TaskView } from '../../components/TaskViewTabs';
import Knowledge from '../../components/Knowledge';
import Calendar from '../Calendar';
import TaskListToolbar, { SubtaskLinks, useListName, type ListTools } from '../../components/TaskListToolbar';
import SelectField from '../../components/SelectField';
import WorkspaceLink, { workspaceDestination } from '../../components/WorkspaceLink';
import TaskTable, { compareTaskGroups, taskCustomText, type TaskSort } from '../../components/TaskTable';
import type { TaskField } from '../../components/TaskAdvanced';
import TaskBoard from '../../components/TaskBoard';
import TaskBulkReview from '../../components/TaskBulkReview';
import TaskSavedViews from '../../components/TaskSavedViews';
import TaskRuleFilters, { matchesTaskRules, type TaskRule, type TaskRuleMode } from '../../components/TaskRuleFilters';
import { LoadError, PageHeading, taskCreatedEvent, taskOrderPreferencePrefix } from '../../components/Workspace';
import { useCallback, useEffect, useRef, useState, useContext } from 'react';
import { useDispatch } from 'react-redux';
import { setPageTitle } from '../../store/themeConfigSlice';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Trash2 as IconTrashLines, Plus as IconPlus, Search as IconSearch, Pencil, CheckCircle2, RotateCcw, Trash2, Copy, ExternalLink } from '../../components/Icons';
import { get, post } from '../api/ApiCalls';
import Swal from 'sweetalert2';
import { useTranslation } from 'react-i18next';
import GlobalContext from '../../GlobalContext';
import { Icon } from '../dashboard/DashboardIcons';
import { taskProgress, toYmd } from '../dashboard/dashboardData';

const TaskListing = () => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const location = useLocation();
    const { t } = useTranslation();
    const { verifyAuth } = useContext(GlobalContext);
    const userId = localStorage.getItem('user_id');

    const orderKey = taskOrderPreferencePrefix + userId;
    const [manualIds, setManualIds] = useState<string[]>(() => {
        try {
            const saved: unknown = JSON.parse(localStorage.getItem(orderKey) || '[]');
            return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
        } catch {
            return [];
        }
    });

    const [search, setSearch] = useState('');
    const requestedView = new URLSearchParams(location.search).get('view');
    const view: TaskView = requestedView === 'knowledge' || requestedView === 'board' || requestedView === 'calendar' ? requestedView : 'list';
    function selectView(next: TaskView) {
        setSelectedRecords([]);
        if (next === view) return;
        const query = new URLSearchParams(location.search);
        if (next === 'list') query.delete('view');
        else query.set('view', next);
        navigate({ search: query.toString(), hash: location.hash }, { state: location.state });
    }
    const [scheduleFilter, setScheduleFilter] = useState('all');
    const [priorityFilter, setPriorityFilter] = useState('');
    const [statusFilter, setStatusFilter] = useState('all');
    const [rules, setRules] = useState<TaskRule[]>([]);
    const [ruleMode, setRuleMode] = useState<TaskRuleMode>('all');
    const [groupBy, setGroupBy] = useState<'none' | 'schedule' | 'progress' | 'priority' | 'due_date'>('progress');
    const today = toYmd(new Date());
    const progressLabel = (task: any) => task.completed_at ? 'Completed' : taskProgress(task, today) === 'overdue' ? 'Overdue' : 'Pending';
    const taskGroup = (task: any) => groupBy === 'due_date' ? task.due_date?.slice(0, 10) || 'No due date' : groupBy === 'schedule' ? (task.segments?.length ? 'Scheduled' : 'Needs planning')
        : groupBy === 'progress' ? progressLabel(task)
            : (task.priority ? String(task.priority).replace(/_/g, ' ') : 'No priority');
    const [page, setPage] = useState(1);
    const PAGE_SIZES = [10, 20, 30, 50, 100];
    const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
    const [initialRecords, setInitialRecords] = useState<any[]>([]);
    const [selectedRecords, setSelectedRecords] = useState<any>([]);
    const [bulkOpen, setBulkOpen] = useState(false);
    const [sortStatus, setSortStatus] = useState<TaskSort>({ columnAccessor: 'first_scheduled', direction: 'asc' });
    const [secondarySort, setSecondarySort] = useState<TaskSort | null>(null);
    const [loader, setLoader] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [taskData, setTaskData] = useState<any[]>([]);
    const [customFields, setCustomFields] = useState<TaskField[]>([]);
    const taskRequest = useRef(0);
    const [completingId, setCompletingId] = useState<string | number | null>(null);
    const toggleCompletion = async (task: any) => {
        setCompletingId(task.id);
        try {
            const result: any = await post(`task/${task.id}/completion`, { completed: !task.completed_at });
            if (result?.success) getTask();
            else await Swal.fire({ icon: 'error', title: 'Unable to update task', text: result?.message || 'Please try again.' });
        } finally {
            setCompletingId(null);
        }
    };
    const [recordsData, setRecordsData] = useState(initialRecords);
    const priorities = Array.from(new Set<string>(['urgent', 'high', 'medium', 'low', ...taskData.map((task: any) => String(task.priority || '').toLowerCase())])).filter(Boolean);
    const resetFilters = () => {
        setSearch('');
        setScheduleFilter('all');
        setPriorityFilter('');
        setStatusFilter('all');
        setRules([]);
        setRuleMode('all');
    };

    const getTask = useCallback(async (background: boolean | Event = false) => {
        const request = ++taskRequest.current;
        if (!background) setLoader(true);
        setLoadError(false);
        try {
            const responseJson: any = await get(`getTask/${userId}`);
            if (request !== taskRequest.current) return;
            if (!Array.isArray(responseJson?.data)) throw new Error('Invalid task response');
            setTaskData(responseJson.data);
            setCustomFields(Array.isArray(responseJson.fields) ? responseJson.fields : []);
            const available = new Map(responseJson.data.map((task: any) => [String(task.id), task]));
            setSelectedRecords((selected: any[]) => selected.flatMap(task => { const current = available.get(String(task.id)); return current ? [current] : []; }));
        } catch { if (request === taskRequest.current) { setLoadError(true); setCustomFields([]); } }
        finally { if (request === taskRequest.current) setLoader(false); }
    }, [userId]);

    useEffect(() => {
        dispatch(setPageTitle('Task Listing'));
        getTask();
        verifyAuth();
        window.addEventListener(taskCreatedEvent, getTask); window.addEventListener('taskorbit:data-changed', getTask);
        return () => { taskRequest.current++; window.removeEventListener(taskCreatedEvent, getTask); window.removeEventListener('taskorbit:data-changed', getTask); };
    }, [dispatch, getTask]);

    const scheduledStartKey = (task: any) => {
        const firstSegment = [...(task?.segments || [])]
            .sort((left: any, right: any) => `${left.segment_date} ${left.start_time}`.localeCompare(`${right.segment_date} ${right.start_time}`))[0];
        const date = firstSegment?.segment_date || task?.start_date || '9999-12-31';
        const time = firstSegment?.start_time || task?.start_time || '23:59:59';
        return `${date} ${time}`;
    };

    const manual = sortStatus.columnAccessor === 'manual';
    const effectiveGroup = groupBy !== 'none' && !manual;
    const changeSort = (sort: TaskSort) => {
        setSortStatus(sort);
        if (sort.columnAccessor === 'manual') setGroupBy('none');
        setPage(1);
    };

    useEffect(() => {
        const ranks = new Map(manualIds.map((id, index) => [id, index]));
        const accessor = manual ? 'first_scheduled' : sortStatus.columnAccessor;
        const valueFor = (task: any, field = accessor) => {
            if (field === 'first_scheduled') return scheduledStartKey(task);
            if (field === 'hour') return Number(task.total_allocated_minutes ?? Number(task.hour || 0) * 60);
            return task[field];
        };
        const sorted = [...taskData].sort((left, right) => {
            const groupOrder = effectiveGroup ? compareTaskGroups(groupBy, taskGroup(left), taskGroup(right)) : 0;
            if (groupOrder) return groupOrder;
            if (manual) {
                const order = (ranks.get(String(left.id)) ?? ranks.size) - (ranks.get(String(right.id)) ?? ranks.size);
                if (order) return order;
            }
            const leftValue = valueFor(left);
            const rightValue = valueFor(right);
            const comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
                ? leftValue - rightValue
                : String(leftValue ?? '').localeCompare(String(rightValue ?? ''), undefined, { numeric: true, sensitivity: 'base' });
            if (comparison) return (sortStatus.direction === 'desc' ? -comparison : comparison);
            if (secondarySort && !manual && secondarySort.columnAccessor !== accessor) {
                const secondLeft = valueFor(left, secondarySort.columnAccessor);
                const secondRight = valueFor(right, secondarySort.columnAccessor);
                const second = typeof secondLeft === 'number' && typeof secondRight === 'number'
                    ? secondLeft - secondRight
                    : String(secondLeft ?? '').localeCompare(String(secondRight ?? ''), undefined, { numeric: true, sensitivity: 'base' });
                if (second) return second * (secondarySort.direction === 'desc' ? -1 : 1);
            }
            return Number(left.id) - Number(right.id);
        });
        const normalizedSearch = search.trim().toLowerCase();
        const filtered = normalizedSearch
            ? sorted.filter((item: any) => [item.task_name, item.name, item.name_ar, item.description, String(item.id)]
                .some((value) => String(value || '').toLowerCase().includes(normalizedSearch)))
            : sorted;
        setInitialRecords(filtered.filter((task: any) => {
            const scheduled = Boolean(task.segments?.length);
            const matchesSchedule = scheduleFilter === 'all' || scheduled === (scheduleFilter === 'scheduled');
            const matchesPriority = !priorityFilter || String(task.priority || '').toLowerCase() === priorityFilter;
            const matchesStatus = statusFilter === 'all' || (task.status != null && (Number(task.status) === 1) === (statusFilter === 'enabled'));
            return matchesSchedule && matchesPriority && matchesStatus && matchesTaskRules({ task_name: task.task_name, priority: task.priority, due_date: task.due_date, completed_at: task.completed_at }, rules.filter(rule => rule.field !== 'assignee'), ruleMode);
        }));
    }, [taskData, sortStatus, secondarySort, search, scheduleFilter, priorityFilter, statusFilter, groupBy, effectiveGroup, manualIds, manual, rules, ruleMode, today]);

    useEffect(() => {
        setPage(1);
    }, [pageSize, search, scheduleFilter, priorityFilter, statusFilter, groupBy, effectiveGroup, rules, ruleMode]);

    useEffect(() => {
        setPage(current => Math.min(current, Math.max(1, Math.ceil(initialRecords.length / pageSize))));
    }, [initialRecords.length, pageSize]);

    const moveTask = (source: string | number, target: string | number, position: 'before' | 'after') => {
        const from = String(source);
        const to = String(target);
        const available = new Set(taskData.map(task => String(task.id)));
        if (from === to || !available.has(from) || !available.has(to)) return;
        const saved = new Set(manualIds.filter(id => available.has(id)));
        const additions = [...taskData]
            .sort((left, right) => scheduledStartKey(left).localeCompare(scheduledStartKey(right)) || Number(left.id) - Number(right.id))
            .map(task => String(task.id)).filter(id => !saved.has(id));
        const order = [...saved, ...additions].filter(id => id !== from);
        const targetIndex = order.indexOf(to);
        if (targetIndex < 0) return;
        order.splice(targetIndex + (position === 'after' ? 1 : 0), 0, from);
        setManualIds(order);
        try { localStorage.setItem(orderKey, JSON.stringify(order)); }
        catch { void Swal.fire({ toast: true, position: 'top-end', icon: 'info', title: 'Order updated for this session. Browser storage is unavailable.', timer: 3000, showConfirmButton: false }); }
    };

    const formatTime = (time: string) => {
        if (!time) return '';

        const [hours, minutes] = time.split(':');
        const hour = Number(hours);

        const period = hour >= 12 ? 'PM' : 'AM';
        const displayHour = hour % 12 || 12;

        return `${String(displayHour).padStart(2, '0')}:${minutes} ${period}`;
    };

    const formatDuration = (minutes: number) => {
        return `${Number(((minutes || 0) / 60).toFixed(2))} h`;
    };

    const schedulePoint = (date: string, time: string) => (
        <div className="text-sm text-slate-700">
            <div>{date || '—'}</div>
            <div className="text-xs text-slate-500">{formatTime(time) || '—'}</div>
        </div>
    );

    const escapeHtml = (value: any) => String(value ?? '').replace(/[&<>"']/g, (character) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
    }[character] as string));

    const describeSegmentsHtml = (segments: any[]) => (segments || []).length
        ? `<ul class="list-disc pl-5 text-left">${segments.map((segment) => `<li>${escapeHtml(segment.segment_date)} ${escapeHtml(formatTime(segment.start_time))}–${escapeHtml(formatTime(segment.end_time))} (${escapeHtml(formatDuration(Number(segment.allocated_minutes)))})</li>`).join('')}</ul>`
        : '<p>No saved segments</p>';

    const showDeleteResult = (deletedLabel: string, responseJson: any) => {
        const moved = responseJson?.rescheduled || [];
        if (!moved.length) {
            return Swal.fire({ title: 'Task deleted', text: `${deletedLabel} was moved to the recycle bin. Other task schedules stayed unchanged.`, icon: 'success', confirmButtonText: t('ok') });
        }

        const taskChanges = moved.map((task: any) => `
            <section class="mb-4 text-left">
                <strong>Task #${escapeHtml(task.id)}${task.task_name ? ` — ${escapeHtml(task.task_name)}` : ''}</strong>
                <span> Â· ${escapeHtml(formatDuration(Number(task.total_allocated_minutes)))} preserved</span>
                <p class="mt-1 mb-0"><strong>Before reflow</strong>${describeSegmentsHtml(task.previous_segments)}</p>
                <p class="mt-1 mb-0"><strong>After reflow</strong>${describeSegmentsHtml(task.segments)}</p>
            </section>`).join('');

        return Swal.fire({
            title: 'Task deleted and later tasks reflowed',
            html: `<div class="space-y-3 text-left"><p>${escapeHtml(deletedLabel)} was moved to the recycle bin. ${moved.length} later task${moved.length === 1 ? '' : 's'} kept their full duration and original order. Earlier tasks were not changed. Segments can split around breaks and non-working time.</p>${taskChanges}</div>`,
            icon: 'success',
            confirmButtonText: t('ok'),
            width: 760,
            customClass: { confirmButton: 'btn btn-primary', popup: 'sweet-alerts' },
            buttonsStyling: false,
        });
    };

    useEffect(() => {
        const from = (page - 1) * pageSize;
        const to = from + pageSize;
        setRecordsData([...initialRecords?.slice(from, to)]);
    }, [page, pageSize, initialRecords]);

    const deleteRow = async (id: any = null) => {
        const result = await Swal.fire({
            title: `Delete task #${id}?`,
            text: 'Delete only keeps every other task at its current time. Delete and reflow moves later tasks earlier into the freed time, keeps their durations and order, and may split them around breaks or non-working periods. Earlier tasks stay unchanged. If any later task cannot fit its date limit, the whole reflow is canceled.',
            icon: 'warning',
            showDenyButton: true,
            showCancelButton: true,
            confirmButtonText: 'Delete & reflow',
            denyButtonText: 'Delete only',
            cancelButtonText: t('noCancel'),
            reverseButtons: true,
            focusCancel: true,
            customClass: {
                confirmButton: 'btn btn-danger',
                denyButton: 'btn btn-secondary',
                cancelButton: 'btn btn-dark',
                popup: 'sweet-alerts',
            },
            buttonsStyling: false,
        });

        if (result.isDismissed) return;

        const shouldReflow = result.isConfirmed;
        const responseJson: any = await post('task/' + id + '/delete' + (shouldReflow ? '?reflow=true' : ''), {});

        if (responseJson?.success === true || responseJson?.success === 'true') {
            await getTask();
            setSelectedRecords((selected: any[]) => selected.filter(task => task.id !== id));
            await showDeleteResult(`Task #${id}`, responseJson);
        } else {
            await Swal.fire({
                title: 'Could not delete task',
                text: responseJson?.message || 'The task could not be deleted.',
                icon: 'error',
                confirmButtonText: t('ok'),
            });
        }
    };

    const bulkDelete = async (reflow: boolean) => {
        if (!selectedRecords.length) return { success: false, message: 'Select at least one task.' };
        const selectedLabel = `Selected tasks ${selectedRecords.map((task: any) => `#${task.id}`).join(', ')}`;
        const responseJson: any = await post('task/multidelete', { id: selectedRecords.map((task: { id: any }) => task.id), reflow });
        if (responseJson?.success === true || responseJson?.success === 'true') {
            await getTask();
            setSelectedRecords([]);
            window.setTimeout(() => void showDeleteResult(selectedLabel, responseJson), 300);
            return { success: true };
        }
        return { success: false, message: responseJson?.message || 'No selected tasks were changed.' };
    };


    const listName = useListName('personal');
    const taskLookup = new Map(taskData.map(task => [Number(task.id), task] as const));
    const tools: ListTools = {
        ...listName,
        add: <WorkspaceLink to="/tasks/create" className="btn btn-primary"><IconPlus size={14} /> Add task</WorkspaceLink>,
        search: <div className="to-task-search">
                        <IconSearch aria-hidden="true" className="h-4 w-4" />
                        <input
                            id="task-list-search"
                            type="search"
                            aria-label="Search tasks"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Search tasks, descriptions or IDs…"
                            autoComplete="off"
                        />
                        {search && <button type="button" onClick={() => setSearch('')}>Clear</button>}
                    </div>,
        searching: !!search,
        filters: <>
            <div className="orbit-scope-tabs" role="group" aria-label="Filter by schedule">
                {[
                    { value: 'all', label: 'All tasks', count: taskData.length },
                    { value: 'scheduled', label: 'Scheduled', count: taskData.filter((task: any) => task.segments?.length > 0).length },
                    { value: 'unscheduled', label: 'Needs planning', count: taskData.filter((task: any) => !task.segments?.length).length },
                ].map(scope => (
                    <button key={scope.value} type="button" aria-pressed={scheduleFilter === scope.value} onClick={() => setScheduleFilter(scope.value)}>
                        <Icon name={scope.value === 'all' ? 'list' : scope.value === 'scheduled' ? 'calendarCheck' : 'inbox'} size={16} />{scope.label}<strong>{scope.count}</strong>
                    </button>
                ))}
                </div>
            <SelectField aria-label="Filter by priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
                            <option value="">All priorities</option>
                            {priorities.map(priority => <option key={priority} value={priority}>{priority.replace(/_/g, ' ')}</option>)}
                        </SelectField>
                        <SelectField aria-label="Filter by status" value={statusFilter} onChange={event => setStatusFilter(event.target.value)}>
                            <option value="all">All statuses</option><option value="enabled">Enabled</option><option value="disabled">Disabled</option>
                        </SelectField>
            <TaskRuleFilters rules={rules} mode={ruleMode} onChange={setRules} onModeChange={setRuleMode} showAssignee={false} />
        </>,
        filterCount: Number(!!priorityFilter) + Number(statusFilter !== 'all') + Number(scheduleFilter !== 'all') + rules.filter(rule => rule.value.trim()).length,
        reset: resetFilters,
        sorts: <>
            <SelectField aria-label="Sort tasks" value={`${sortStatus.columnAccessor}:${sortStatus.direction}`} onChange={(event) => { const [columnAccessor, direction] = event.target.value.split(':'); changeSort({ columnAccessor, direction: direction as 'asc' | 'desc' }); }}>
                            <option value="manual:asc">Manual order</option>
                            <option value="first_scheduled:asc">Schedule: earliest</option><option value="first_scheduled:desc">Schedule: latest</option><option value="task_name:asc">Name: A–Z</option><option value="task_name:desc">Name: Z–A</option><option value="hour:desc">Duration: longest</option><option value="hour:asc">Duration: shortest</option>
                        </SelectField>
                        {!manual && <SelectField aria-label="Then sort tasks by" value={secondarySort ? `${secondarySort.columnAccessor}:${secondarySort.direction}` : ''} onChange={event => { const [columnAccessor, direction] = event.target.value.split(':'); setSecondarySort(columnAccessor ? { columnAccessor, direction: direction as 'asc' | 'desc' } : null); }}><option value="">Then sort by…</option><option value="task_name:asc">Name A–Z</option><option value="task_name:desc">Name Z–A</option><option value="hour:asc">Duration shortest</option><option value="hour:desc">Duration longest</option><option value="due_date:asc">Due date earliest</option><option value="due_date:desc">Due date latest</option><option value="priority:asc">Priority A–Z</option><option value="priority:desc">Priority Z–A</option></SelectField>}
        </>,
        views: <TaskSavedViews layoutKey="personal-tasks" definition={{ search, schedule: scheduleFilter, priority: priorityFilter, status: statusFilter, sort: sortStatus.columnAccessor, direction: sortStatus.direction, ...(secondarySort ? { secondary_sort: secondarySort.columnAccessor, secondary_direction: secondarySort.direction } : {}), group_by: effectiveGroup ? groupBy : 'none', rules: rules.filter(rule => rule.value.trim()), rule_mode: ruleMode }} onApply={saved => {
                    setSearch(saved.search || ''); setScheduleFilter(saved.schedule || 'all'); setPriorityFilter(saved.priority || ''); setStatusFilter(saved.status || 'all');
                    const columnAccessor = saved.sort || 'manual'; setSortStatus({ columnAccessor, direction: saved.direction || 'asc' }); setSecondarySort(saved.secondary_sort ? { columnAccessor: saved.secondary_sort, direction: saved.secondary_direction || 'asc' } : null); setGroupBy(columnAccessor === 'manual' ? 'none' : saved.group_by === 'progress' || saved.group_by === 'due_date' || saved.group_by === 'priority' ? saved.group_by : saved.group_by === 'schedule' || saved.group ? 'schedule' : 'none'); setRules((saved.rules || []).filter(rule => rule.field !== 'assignee')); setRuleMode(saved.rule_mode || 'all'); setPage(1);
                }} />,
        groups: ['progress', 'due_date', 'priority', 'schedule'],
        group: effectiveGroup ? groupBy : 'none',
        onGroup: key => {
            if (key !== 'none' && manual) changeSort({ columnAccessor: 'first_scheduled', direction: 'asc' });
            setGroupBy(key as typeof groupBy);
        },
    };

    return (
        <div className="orbit-page-stack task-workspace">
            <PageHeading title="My tasks" description={null} />
            {loadError && <LoadError message="Unable to load tasks." retry={getTask} />}
            <TaskViewTabs scope="personal" view={view} select={selectView} list={<><listName.Glyph size={14} />{listName.title || 'List'}</>} />
            <div className="orbit-open-list">
                {((loadError && view === 'list') || view === 'board') && <TaskListToolbar tools={{ ...tools, groups: undefined, rename: undefined, title: view === 'board' ? 'Board' : 'List' }} />}
                {view === 'list' && selectedRecords.length > 0 ? <div className="orbit-table-tools orbit-table-actions task-selection-toolbar">
                    <span className="orbit-table-count" aria-live="polite">{selectedRecords.length} selected</span>
                    <div className="orbit-page-actions">
                        <button type="button" className="btn btn-outline-secondary" onClick={() => setSelectedRecords([])}>Clear selection</button>
                        <button type="button" className="listingTrashButton" onClick={() => setBulkOpen(true)}><IconTrashLines className="h-4 w-4" /> Move to recycle bin</button>
                    </div>
                </div> : view === 'list' && manual && initialRecords.length > 1 && <p className="task-order-hint"><Icon name="sliders" size={13} />Drag handles to arrange your tasks. Your order is saved in this browser.</p>}
                <TaskBulkReview open={bulkOpen && selectedRecords.length > 0} onClose={() => setBulkOpen(false)} items={selectedRecords.map((task: any) => ({ id: task.id, name: task.task_name || 'Untitled task', detail: task.segments?.length ? 'Scheduled' : 'Needs planning' }))} title="Review selected tasks" description="Choose how these tasks move to the recycle bin. This preview includes selections from every page." choices={[{ key: 'keep', label: 'Delete only', description: 'Keep other tasks at their current times.', danger: true }, { key: 'reflow', label: 'Delete & reflow', description: 'Move eligible later tasks earlier. The whole operation rolls back if a later task cannot fit.', danger: true }]} onAction={key => bulkDelete(key === 'reflow')} />
                {view === 'calendar' && <Calendar embedded />}
                {view === 'knowledge' && <Knowledge endpoint="knowledge" />}
                {!loadError && view === 'board' && <TaskBoard onAddTask={stage => navigate(workspaceDestination('/tasks/create', location), { state: { closePanelWithBack: true, taskGroup: { label: stage.label, by: 'progress' } } })} tasks={initialRecords.map((task: any) => ({ id: Number(task.id), task_name: task.task_name || 'Untitled task', description: task.description, stage: task.completed_at ? 'completed' : 'pending', priority: task.priority, due_date: task.due_date, href: `/tasks/edit/${task.id}` }))} stages={[{ id: 'pending', label: 'Pending' }, { id: 'completed', label: 'Completed' }]} busy={completingId !== null} onMove={async (task, target) => { const current = taskData.find(item => Number(item.id) === task.id); if (current && (target === 'completed') !== Boolean(current.completed_at)) await toggleCompletion(current); }} />}
                {!loadError && view === 'list' && <TaskTable tools={tools} layoutKey="personal-tasks" taskHref={task => `/tasks/edit/${task.id}`}
                    onRename={async (task, name, expectedName) => { const result: any = await post(`task/${task.id}/rename`, { task_name: name, expected_name: expectedName }); if (result?.success) getTask(true); return { success: Boolean(result?.success), message: result?.message }; }}
                    contextActions={task => [
                        { label: 'Edit task', icon: Pencil, run: () => navigate(`/tasks/edit/${task.id}`) },
                        { label: task.completed_at ? 'Reopen task' : 'Complete task', icon: task.completed_at ? RotateCcw : CheckCircle2, disabled: completingId !== null, run: () => toggleCompletion(task) },
                        { label: 'Open in new tab', icon: ExternalLink, run: () => window.open(`/tasks/edit/${task.id}`, '_blank', 'noopener,noreferrer') },
                        { label: 'Copy task link', icon: Copy, run: () => navigator.clipboard.writeText(new URL(`/tasks/edit/${task.id}`, window.location.origin).href) },
                        { label: 'Move to recycle bin', icon: Trash2, danger: true, separator: true, run: () => deleteRow(task.id) },
                    ]}
                            noRecordsText={taskData.length ? 'No tasks match your filters.' : 'Your task list is empty.'}
                            emptyAction={taskData.length ? <button type="button" className="btn" onClick={resetFilters}>Reset filters</button>
                                : <WorkspaceLink to="/tasks/create" className="btn btn-primary">Create your first task</WorkspaceLink>}
                            records={recordsData}
                            allMatchingRecords={initialRecords}
                            fetching={loader}
                            group={effectiveGroup ? taskGroup : undefined} groupKey={groupBy}
                            onAddTask={(label, task) => navigate(workspaceDestination('/tasks/create', location), {
                                state: { closePanelWithBack: true, taskGroup: !label ? undefined : { dueDate: groupBy === 'due_date' ? task.due_date?.slice(0, 10) : undefined, label: groupBy === 'priority' ? label.charAt(0).toUpperCase() + label.slice(1) : label, by: groupBy, priority: groupBy === 'priority' ? task.priority : null } },
                            })}
                            fieldScope={{ onSaved: getTask }}
                            onMove={manual ? moveTask : undefined}
                            columns={[
                                { accessor: 'task_name', title: 'Task', sortable: true, render: ({ id, task_name, description, subtask_ids }: any) => <div className="to-task-identity"><Link to={'/tasks/edit/' + id}><strong>{task_name || 'Untitled task'}</strong></Link><div className="task-row-subtitle"><code>#{id}</code>{description && <span title={description}>{description}</span>}</div>
                                    <SubtaskLinks key={String(listName.expanded)} expanded={listName.expanded} ids={subtask_ids} tasks={taskLookup} path="/tasks/edit/:id" />
                                </div> },
                                { accessor: 'hour', title: 'Duration', sortable: true, render: ({ hour, total_allocated_minutes }: any) => <span className="to-task-duration-pill">{total_allocated_minutes != null ? formatDuration(Number(total_allocated_minutes)) : hour ? formatDuration(Math.round(Number(hour) * 60)) : '—'}</span> },
                                { accessor: 'first_scheduled', title: 'Schedule', sortable: true, render: ({ segments, start_date, start_time, end_date, end_time }: any) => {
                                    const ordered = [...(segments || [])].sort((x: any, y: any) => (String(x.segment_date) + ' ' + String(x.start_time)).localeCompare(String(y.segment_date) + ' ' + String(y.start_time)));
                                    const first = ordered[0], last = ordered[ordered.length - 1];
                                    const firstDate = first?.segment_date || start_date, lastDate = last?.segment_date || end_date;
                                    const firstTime = first?.start_time || start_time, lastTime = last?.end_time || end_time;
                                    return firstDate ? <div className="to-task-schedule"><strong>{firstDate === lastDate ? firstDate : firstDate + ' → ' + (lastDate || firstDate)}</strong><span>{formatTime(firstTime || '') || 'Time not set'}{lastTime ? ' – ' + formatTime(lastTime) : ''}</span>{ordered.length > 1 && <small>{ordered.length} scheduled segments</small>}</div> : <span className="to-task-unscheduled">Needs planning</span>;
                                } },
                                { accessor: 'priority', title: 'Priority', render: ({ priority }: any) => {
                                    const value = String(priority || '').toLowerCase();
                                    const tone = ['urgent', 'high', 'medium', 'low'].includes(value) ? ' is-' + value : '';
                                    return value ? <span className={'to-priority-pill' + tone}><i />{value.replace(/_/g, ' ')}</span> : <span className="to-table-muted">Not set</span>;
                                } },
                                { accessor: 'completion', title: 'Progress', sortable: false, render: (task: any) => {
                                    const progress = progressLabel(task);
                                    return <button type="button" className={'to-status-pill ' + (task.completed_at ? 'is-enabled' : progress === 'Overdue' ? 'is-overdue' : 'is-disabled')} disabled={completingId === task.id} onClick={() => toggleCompletion(task)} aria-label={task.completed_at ? `Reopen ${task.task_name}` : `Complete ${task.task_name}`}><i />{progress}</button>;
                                } },
                                { accessor: 'status', title: 'Scheduling', sortable: false, render: ({ status }: any) => status == null ? <span className="to-table-muted">—</span> : <span className={'to-status-pill ' + (Number(status) === 1 ? 'is-enabled' : 'is-disabled')}><i />{Number(status) === 1 ? t('enabled') : t('disabled')}</span> },
                                ...customFields.map(field => ({ accessor: `custom_${field.id}`, title: field.name, render: (task: any) => <span className="task-custom-value" title={taskCustomText(task.custom_values?.[field.id], field.type)}>{taskCustomText(task.custom_values?.[field.id], field.type)}</span> })),
                            ]}

                            totalRecords={initialRecords.length}
                            recordsPerPage={pageSize}
                            page={page}
                            onPageChange={(p) => setPage(p)}
                            recordsPerPageOptions={PAGE_SIZES}
                            onRecordsPerPageChange={setPageSize}
                            sortStatus={sortStatus}
                            onSortStatusChange={changeSort}
                            selectedRecords={selectedRecords}
                            onSelectedRecordsChange={setSelectedRecords}
                />}
            </div>
        </div>
    );
};

export default TaskListing;
