import TaskTable, { type TaskSort } from '../../components/TaskTable';
import { LoadError, PageHeading } from '../../components/Workspace';
import { useEffect, useState, useContext } from 'react';
import { useDispatch } from 'react-redux';
import { setPageTitle } from '../../store/themeConfigSlice';
import IconPencil from '../../components/Icon/IconPencil';
import IconTrashLines from '../../components/Icon/IconTrashLines';
import Tippy from '@tippyjs/react';
import { Link } from 'react-router-dom';
import { List } from 'lodash';
import { useNavigate } from 'react-router-dom';
import IconPlus from '../../components/Icon/IconPlus';
import { get, post } from '../api/ApiCalls';
import Swal from 'sweetalert2';
import { useTranslation } from 'react-i18next';
import IconSearch from '../../components/Icon/IconSearch';
import GlobalContext from '../../GlobalContext';

const TaskListing = (props: any) => {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { t } = useTranslation();
    const { verifyAuth } = useContext(GlobalContext);
    const userId = localStorage.getItem('user_id');

    const rowData: any[] | null | undefined = [];

    const [search, setSearch] = useState('');
    const [scheduleFilter, setScheduleFilter] = useState('all');
    const [priorityFilter, setPriorityFilter] = useState('all');
    const [groupBySchedule, setGroupBySchedule] = useState(false);
    const scheduleGroup = (task: any) => task.segments?.length ? 'Scheduled' : 'Needs planning';
    const [page, setPage] = useState(1);
    const PAGE_SIZES = [10, 20, 30, 50, 100];
    const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
    const [initialRecords, setInitialRecords] = useState<any[]>(rowData || []);
    const [selectedRecords, setSelectedRecords] = useState<any>([]);
    const [sortStatus, setSortStatus] = useState<TaskSort>({ columnAccessor: 'first_scheduled', direction: 'asc' });
    const [loader, setLoader] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [permissionsData, setpermissionsData] = useState<any>([]);
    const [taskData, setTaskData] = useState<any>([]);
    const [recordsData, setRecordsData] = useState(initialRecords);

    const getTask = () => {
        setLoader(true);
        setLoadError(false);
        get(`getTask/${userId}`).then((responseJson: any) => {
            if (!Array.isArray(responseJson.data)) throw new Error('Invalid task response');
            setTaskData(responseJson.data);
        }).catch(() => setLoadError(true)).finally(() => setLoader(false));
    };

    useEffect(() => {
        dispatch(setPageTitle('Task Listing'));
        getTask();
        verifyAuth();
    }, [props]);

    const scheduledStartKey = (task: any) => {
        const firstSegment = [...(task?.segments || [])]
            .sort((left: any, right: any) => `${left.segment_date} ${left.start_time}`.localeCompare(`${right.segment_date} ${right.start_time}`))[0];
        const date = firstSegment?.segment_date || task?.start_date || '9999-12-31';
        const time = firstSegment?.start_time || task?.start_time || '23:59:59';
        return `${date} ${time}`;
    };

    useEffect(() => {
        const sorted = [...taskData].sort((left: any, right: any) => {
            const leftValue = sortStatus.columnAccessor === 'first_scheduled' ? scheduledStartKey(left) : sortStatus.columnAccessor === "hour" ? Number(left.total_allocated_minutes ?? Number(left.hour || 0) * 60) : left?.[sortStatus.columnAccessor];
            const rightValue = sortStatus.columnAccessor === 'first_scheduled' ? scheduledStartKey(right) : sortStatus.columnAccessor === "hour" ? Number(right.total_allocated_minutes ?? Number(right.hour || 0) * 60) : right?.[sortStatus.columnAccessor];
            const groupOrder = groupBySchedule ? Number(!left.segments?.length) - Number(!right.segments?.length) : 0;
            if (groupOrder) return groupOrder;
            const comparison = typeof leftValue === 'number' && typeof rightValue === 'number'
                ? leftValue - rightValue
                : String(leftValue ?? '').localeCompare(String(rightValue ?? ''), undefined, { numeric: true, sensitivity: 'base' });
            return (sortStatus.direction === 'desc' ? -comparison : comparison) || Number(left.id) - Number(right.id);
        });
        const normalizedSearch = search.trim().toLowerCase();
        const filtered = normalizedSearch
            ? sorted.filter((item: any) => [item.task_name, item.name, item.name_ar]
                .some((value) => String(value || '').toLowerCase().includes(normalizedSearch)))
            : sorted;
        setInitialRecords(filtered.filter((task: any) => (scheduleFilter === 'all' || (scheduleFilter === 'scheduled' ? task.segments?.length > 0 : !task.segments?.length)) && (priorityFilter === 'all' || String(task.priority || '').toLowerCase() === priorityFilter)));
        setPage(1);
    }, [taskData, sortStatus, search, scheduleFilter, priorityFilter, groupBySchedule]);

    useEffect(() => {
        setPage(1);
    }, [pageSize]);

    const formatTime = (time: string) => {
        if (!time) return '';

        const [hours, minutes] = time.split(':');
        const hour = Number(hours);

        const period = hour >= 12 ? 'PM' : 'AM';
        const displayHour = hour % 12 || 12;

        return `${String(displayHour).padStart(2, '0')}:${minutes} ${period}`;
    };

    const formatDuration = (minutes: number) => {
        const hours = Math.floor((minutes || 0) / 60);
        const remainder = (minutes || 0) % 60;
        return `${hours ? `${hours}h` : ''}${remainder ? ` ${remainder}m` : ''}`.trim() || '0m';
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
                <span> · ${escapeHtml(formatDuration(Number(task.total_allocated_minutes)))} preserved</span>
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
            confirmButtonText: 'Delete and reflow later tasks',
            denyButtonText: 'Delete only (keep schedules)',
            cancelButtonText: t('noCancel'),
            reverseButtons: true,
            customClass: {
                confirmButton: 'btn btn-primary',
                denyButton: 'btn btn-secondary',
                cancelButton: 'btn btn-dark',
                popup: 'sweet-alerts',
            },
            buttonsStyling: false,
        });

        if (result.isDismissed) return;

        const shouldReflow = result.isConfirmed;
        const responseJson: any = await get(
            'task/' + id + '/delete' + (shouldReflow ? '?reflow=true' : '')
        );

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

    const showAlert = async (type: number) => {
        if (type === 11) {
            const count = selectedRecords.length;
            if (!count) return;
            const result = await Swal.fire({
                title: `Delete ${count} selected task${count === 1 ? '' : 's'}?`,
                text: 'Delete only keeps all other tasks at their current times. Delete and reflow moves later tasks earlier while preserving their duration and order; segments may split around breaks and non-working periods. Earlier tasks stay unchanged. If any later task cannot fit its date limit, no selected task is deleted.',
                icon: 'warning',
                showDenyButton: true,
                showCancelButton: true,
                confirmButtonText: 'Delete only (keep schedules)',
                denyButtonText: 'Delete and reflow later tasks',
                cancelButtonText: t('noCancel'),
                reverseButtons: true,
                customClass: { confirmButton: 'btn btn-secondary', denyButton: 'btn btn-primary', cancelButton: 'btn btn-dark', popup: 'sweet-alerts' },
                buttonsStyling: false,
            });
            if (!result.isConfirmed && !result.isDenied) return;
            const selectedLabel = `Selected tasks ${selectedRecords.map((task: any) => `#${task.id}`).join(', ')}`;
            const responseJson: any = await post('task/multidelete', {
                id: selectedRecords.map((task: { id: any }) => task.id),
                reflow: result.isDenied,
            });
            if (responseJson?.success === true || responseJson?.success === 'true') {
                await getTask();
                setSelectedRecords([]);
                await showDeleteResult(selectedLabel, responseJson);
            } else {
                await Swal.fire({ title: 'Deletion rolled back', text: responseJson?.message || 'No selected tasks were changed.', icon: 'error', confirmButtonText: t('ok') });
            }
        }
    };


    return (
        <div className="orbit-page-stack">
            <PageHeading title="All tasks" description="Find work, review scheduled time and organize your backlog." actions={
                <Link to="/tasks/create" className="btn btn-primary"><IconPlus className="h-4 w-4" /> New task</Link>
            } />
            {loadError && <LoadError message="Unable to load tasks." retry={getTask} />}
            <div className="orbit-scope-tabs" role="group" aria-label="Filter by schedule">
                {[
                    { value: 'all', label: 'All tasks', count: taskData.length },
                    { value: 'scheduled', label: 'Scheduled', count: taskData.filter((task: any) => task.segments?.length > 0).length },
                    { value: 'unscheduled', label: 'Needs planning', count: taskData.filter((task: any) => !task.segments?.length).length },
                ].map(scope => (
                    <button key={scope.value} type="button" aria-pressed={scheduleFilter === scope.value} onClick={() => setScheduleFilter(scope.value)}>
                        <strong>{scope.count}</strong>{scope.label}
                    </button>
                ))}
            </div>
            <div className="orbit-data-surface">
                <div className="orbit-table-tools to-task-list-toolbar">
                    <div className="to-task-search">
                        <IconSearch aria-hidden="true" className="h-4 w-4" />
                        <input
                            id="task-list-search"
                            type="search"
                            aria-label="Search tasks"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Search tasks"
                            autoComplete="off"
                        />
                        {search && <button type="button" onClick={() => setSearch('')}>Clear</button>}
                    </div>
                        <select aria-label="Filter by priority" value={priorityFilter} onChange={(event) => setPriorityFilter(event.target.value)}>
                            <option value="all">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option>
                        </select>
                        <label className="task-group-control"><input type="checkbox" checked={groupBySchedule} onChange={event => setGroupBySchedule(event.target.checked)} /> Group by schedule</label>
                        <select aria-label="Sort tasks" value={`${sortStatus.columnAccessor}:${sortStatus.direction}`} onChange={(event) => { const [columnAccessor, direction] = event.target.value.split(':'); setSortStatus({ columnAccessor, direction: direction as 'asc' | 'desc' }); }}>
                            <option value="first_scheduled:asc">Schedule: earliest</option><option value="first_scheduled:desc">Schedule: latest</option><option value="task_name:asc">Name: A–Z</option><option value="task_name:desc">Name: Z–A</option><option value="hour:desc">Duration: longest</option>
                        </select>
                </div>
                <div className="orbit-table-tools orbit-table-actions">
                    <span className="orbit-table-count" aria-live="polite">{initialRecords.length} results · {selectedRecords.length} selected</span>
                    <div className="orbit-page-actions">
                        <button type="button" className="btn btn-outline-secondary" disabled={!selectedRecords.length} onClick={() => setSelectedRecords([])}>Clear selection</button>
                        <button type="button" className="listingTrashButton" disabled={!selectedRecords.length} onClick={() => showAlert(11)}><IconTrashLines className="h-4 w-4" /> Move to recycle bin</button>
                    </div>
                </div>
                {!loadError && <TaskTable
                            noRecordsText={taskData.length ? "No tasks match your filters." : "No tasks yet. Create a task to start planning."}
                            records={recordsData}
                            fetching={loader}
                            group={groupBySchedule ? scheduleGroup : undefined}
                            columns={[
                                { accessor: 'task_name', title: 'Task', sortable: false, render: ({ id, task_name }: any) => <div className="to-task-identity"><strong>{task_name || 'Untitled task'}</strong><span>#{id || '—'}</span></div> },
                                { accessor: 'hour', title: 'Duration', sortable: false, render: ({ hour, total_allocated_minutes }: any) => <span className="to-task-duration-pill">{total_allocated_minutes != null ? formatDuration(Number(total_allocated_minutes)) : hour ? formatDuration(Math.round(Number(hour) * 60)) : '—'}</span> },
                                { accessor: 'first_scheduled', title: 'Schedule', sortable: true, render: ({ segments, start_date, start_time, end_date, end_time }: any) => {
                                    const ordered = [...(segments || [])].sort((x: any, y: any) => (String(x.segment_date) + ' ' + String(x.start_time)).localeCompare(String(y.segment_date) + ' ' + String(y.start_time)));
                                    const first = ordered[0], last = ordered[ordered.length - 1];
                                    const firstDate = first?.segment_date || start_date, lastDate = last?.segment_date || end_date;
                                    const firstTime = first?.start_time || start_time, lastTime = last?.end_time || end_time;
                                    return firstDate ? <div className="to-task-schedule"><strong>{firstDate === lastDate ? firstDate : firstDate + ' → ' + (lastDate || firstDate)}</strong><span>{formatTime(firstTime || '') || 'Time not set'}{lastTime ? ' – ' + formatTime(lastTime) : ''}</span>{ordered.length > 1 && <small>{ordered.length} scheduled segments</small>}</div> : <span className="to-task-unscheduled">Needs planning</span>;
                                } },
                                { accessor: 'Priority', title: 'Priority', sortable: false, render: ({ priority }: any) => { const value = String(priority || '').toLowerCase(); return ['urgent', 'high', 'medium', 'low'].includes(value) ? <span className={'to-priority-pill is-' + value}><i />{value}</span> : <span className="to-table-muted">Not set</span>; } },
                                { accessor: 'status', title: 'Status', sortable: false, render: ({ status }: any) => status == null ? <span className="to-table-muted">—</span> : <span className={'to-status-pill ' + (status === 1 ? 'is-enabled' : 'is-disabled')}><i />{status === 1 ? t('enabled') : t('disabled')}</span> },
                                { accessor: 'action', title: 'Actions', sortable: false, render: ({ id }: any) => id ? <div className="to-task-row-actions"><Tippy content={t('edit')}><Link to={'/tasks/edit/' + id} aria-label="Edit task" className="actionButton"><IconPencil className="w-4 h-4" /></Link></Tippy><Tippy content={t('delete')}><button type="button" onClick={() => deleteRow(id)} aria-label="Move task to recycle bin" className="actionButton is-delete"><IconTrashLines className="w-4 h-4" /></button></Tippy></div> : <span className="to-table-muted">—</span> },
                            ]}

                            totalRecords={initialRecords.length}
                            recordsPerPage={pageSize}
                            page={page}
                            onPageChange={(p) => setPage(p)}
                            recordsPerPageOptions={PAGE_SIZES}
                            onRecordsPerPageChange={setPageSize}
                            sortStatus={sortStatus}
                            onSortStatusChange={setSortStatus}
                            selectedRecords={selectedRecords}
                            onSelectedRecordsChange={setSelectedRecords}
                />}
            </div>
        </div>
    );
};

export default TaskListing;
