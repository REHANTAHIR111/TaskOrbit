import DashboardChart from '../components/DashboardChart';
import WorkspaceLink from '../components/WorkspaceLink';
import { taskCreatedEvent } from '../components/Workspace';
import { CSSProperties, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import type { IRootState } from '../store';
import ReactApexChart from 'react-apexcharts';
import type { ApexOptions } from 'apexcharts';
import { setPageTitle } from '../store/themeConfigSlice';
import { get } from './api/ApiCalls';
import GlobalContext from '../GlobalContext';
import { Icon, IconName } from './dashboard/DashboardIcons';
import DayTimeline from './dashboard/DayTimeline';
import {
    PRIORITY_META,
    PRIORITY_ORDER,
    Task,
    buildDashboard,
    formatClock,
    formatMinutes,
    formatTimeRange,
    isYmd,
    parseYmd,
    priorityKey,
    relativeDayLabel,
    scheduleSpan,
    taskLabel,
    taskMinutes,
    toYmd,
    taskProgress,
    workingCapacity,
    type WorkingSettings,
} from './dashboard/dashboardData';
import './dashboard/dashboard.css';

/* ---------- small presentational helpers ---------- */

const shortDate = (ymd: string) => parseYmd(ymd).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const longDate = (ymd: string) => parseYmd(ymd).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
const percentOf = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function PriorityPill({ priority }: { priority?: string | null }) {
    const key = priorityKey(priority);
    const label = key === 'other' ? String(priority).trim() : PRIORITY_META[key].label;
    return (
        <span className="tdb-pill" style={{ '--tdb-pill': PRIORITY_META[key].color } as CSSProperties}>
            <i aria-hidden="true" />
            {label}
        </span>
    );
}

function Skeleton({ width = '100%', height = 14 }: { width?: number | string; height?: number | string }) {
    return <span className="tdb-skel" style={{ width, height }} aria-hidden="true" />;
}

type PanelProps = { id: string; title: string; subtitle?: string; action?: ReactNode; className?: string; children: ReactNode };

function Panel({ id, title, subtitle, action, className, children }: PanelProps) {
    return (
        <section className={['tdb-panel', className].filter(Boolean).join(' ')} aria-labelledby={id}>
            <header className="tdb-panel__head">
                <div>
                    <h2 id={id}>{title}</h2>
                    {subtitle ? <p>{subtitle}</p> : null}
                </div>
                {action}
            </header>
            {children}
        </section>
    );
}

type EmptyProps = { icon: IconName; title: string; text: string; action?: ReactNode };

function Empty({ icon, title, text, action }: EmptyProps) {
    return (
        <div className="tdb-empty">
            <span className="tdb-empty__icon">
                <Icon name={icon} size={20} />
            </span>
            <strong>{title}</strong>
            <p>{text}</p>
            {action}
        </div>
    );
}

function Meter({ label, value, total, color }: { label: string; value: number; total: number; color: string }) {
    const percent = percentOf(value, total);
    return (
        <div className="tdb-meter">
            <div className="tdb-meter__row">
                <span>{label}</span>
                <strong>{plural(value, 'task', 'tasks')}</strong>
            </div>
            <div className="tdb-meter__track" role="img" aria-label={`${label}: ${value} of ${total} tasks, ${percent} percent`}>
                <span style={{ width: `${percent}%`, background: color }} />
            </div>
        </div>
    );
}

/* ---------- page ---------- */

type Kpi = { key: string; label: string; value: string | number; hint: string; icon: IconName; tone: string };
type Activity = { task_id: number; action: string; changes: string | Record<string, any> | null; created_at: string; first_name: string | null; last_name: string | null };

const Dashboard = () => {
    const dispatch = useDispatch();
    const { verifyAuth, userAuthData } = useContext(GlobalContext);
    const userId = localStorage.getItem('user_id');

    const [tasks, setTasks] = useState<Task[]>([]);
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState('');
    const [now, setNow] = useState(() => new Date());
    const [selectedDate, setSelectedDate] = useState<string | null>(null);
    const [workingSettings, setWorkingSettings] = useState<WorkingSettings | null>(null);
    const [activities, setActivities] = useState<Activity[]>([]);
    const [activityError, setActivityError] = useState(false);
    const [activityLoading, setActivityLoading] = useState(true);

    const reloadTasks = useCallback(() => {
        if (!userId) {
            setLoading(false);
            setTasks([]);
            setLoadError('');
            return;
        }
        setLoading(true);
        setLoadError('');
        get('getTask/' + userId)
            .then((response: any) => {
                if (Array.isArray(response?.data)) {
                    setTasks(response.data);
                    setLoadError('');
                } else {
                    setTasks([]);
                    setLoadError(response?.message || 'Task data is not available right now.');
                }
            })
            .catch(() => setLoadError('We could not load your tasks. Check your connection and try again.'))
            .finally(() => setLoading(false));
    }, [userId]);
    const reloadActivities = useCallback(() => {
        setActivityLoading(true);
        get('task-activities').then((response: any) => {
            if (!Array.isArray(response?.data)) throw new Error('Activity history unavailable');
            setActivities(response.data);
            setActivityError(false);
        }).catch(() => setActivityError(true)).finally(() => setActivityLoading(false));
    }, []);

    useEffect(() => {
        dispatch(setPageTitle('Dashboard'));
        verifyAuth?.();
        reloadTasks();
        reloadActivities();
        if (userId) get(`get_slot_setting/${userId}`).then((response: any) => setWorkingSettings(response?.data ?? null));
        const refresh = () => { reloadTasks(); reloadActivities(); };
        window.addEventListener(taskCreatedEvent, refresh); window.addEventListener('taskorbit:data-changed', refresh);
        return () => { window.removeEventListener(taskCreatedEvent, refresh); window.removeEventListener('taskorbit:data-changed', refresh); };
    }, [dispatch, reloadTasks, reloadActivities, userId]);

    // Keep "next up" and the now-marker current without refetching.
    useEffect(() => {
        const timer = window.setInterval(() => setNow(new Date()), 60000);
        return () => window.clearInterval(timer);
    }, []);

    const model = useMemo(() => buildDashboard(tasks, now), [tasks, now]);
    const today = toYmd(now);
    const pastEndDates = tasks.filter(task => taskProgress(task, today) === 'overdue')
        .sort((a, b) => String(b.due_date).localeCompare(String(a.due_date)));
    const recentChanges = tasks.filter(task => task.updated_at && !Number.isNaN(Date.parse(task.updated_at)))
        .sort((a, b) => Date.parse(b.updated_at!) - Date.parse(a.updated_at!));
    const activeDay = model.days.find(day => day.date === selectedDate) ?? model.days[0];
    const todayDay = model.days[0];
    const capacity = workingCapacity(activeDay, workingSettings);
    const scheduledIds = new Set(activeDay.blocks.map(block => String(block.taskId)));
    const dailyTasks = tasks.filter(task => scheduledIds.has(String(task.id)));
    const completedToday = dailyTasks.filter(task => Boolean(task.completed_at)).length;
    const dailyPending = dailyTasks.length - completedToday;
    const dailyOverdue = dailyTasks.filter(task => taskProgress(task, today) === 'overdue').length;
    const completedCount = tasks.filter(task => Boolean(task.completed_at)).length;
    const overdueCount = tasks.filter(task => taskProgress(task, today) === 'overdue').length;
    const nowMinutes = activeDay.isToday ? now.getHours() * 60 + now.getMinutes() : null;
    const initialLoading = loading && tasks.length === 0 && !loadError;

    const hour = now.getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const firstName = (localStorage.getItem('username') || userAuthData?.user?.name || '').trim().split(/\s+/)[0];

    const intro = initialLoading
        ? 'Loading your schedule.'
        : model.total === 0
          ? 'Create your first task and TaskOrbit will place it around your working hours.'
          : todayDay.blocks.length > 0
            ? `${plural(todayDay.blocks.length, 'scheduled segment', 'scheduled segments')} today, ${formatMinutes(todayDay.minutes)} of planned work.`
            : 'Nothing is scheduled for today.';

    const kpis: Kpi[] = [
        { key: 'total', label: 'Total tasks', value: model.total, hint: 'All personal tasks', icon: 'layers', tone: 'brand' },
        { key: 'completed', label: 'Completed', value: completedCount, hint: 'Completed work', icon: 'calendarCheck', tone: 'success' },
        { key: 'pending', label: 'Pending', value: model.total - completedCount, hint: 'Not completed', icon: 'inbox', tone: 'warning' },
        { key: 'overdue', label: 'Overdue', value: overdueCount, hint: 'Past due date', icon: 'calendarAlert', tone: 'danger' },
        { key: 'scheduled', label: 'Scheduled', value: model.scheduled, hint: `${percentOf(model.scheduled, model.total)}% of all tasks`, icon: 'calendarCheck', tone: 'success' },
        { key: 'unscheduled', label: 'Unscheduled', value: model.unscheduled, hint: model.unscheduled ? 'Waiting for a time slot' : 'Everything is planned', icon: 'inbox', tone: 'warning' },
        { key: 'priority', label: 'High priority', value: model.highPriority, hint: 'Urgent and high', icon: 'flag', tone: 'danger' },
        { key: 'deadlines', label: 'Due within 7 days', value: model.dueSoon, hint: 'Pending tasks with due dates', icon: 'calendarAlert', tone: 'info' },
        { key: 'planned', label: 'Planned next 7 days', value: formatMinutes(model.plannedWeekMinutes), hint: 'Scheduled work time', icon: 'clock', tone: 'violet' },
    ];

    /* ---------- chart data ---------- */

    const workloadTotalMinutes = model.workload.reduce((sum, item) => sum + item.hours * 60, 0);
    const weeklyTotalMinutes = model.weekly.reduce((sum, item) => sum + item.hours * 60, 0);
    const priorityEntries = PRIORITY_ORDER.filter(key => model.priorityCounts[key] > 0);

    const dark = useSelector((state: IRootState) => state.themeConfig.isDarkMode);
    const chartPalette = dark
        ? { brand: '#7ec9ee', companion: '#48718b', ink: '#ecf5fc', muted: '#a6bdcf', line: '#ffffff14', panel: '#1d3042' }
        : { brand: '#247db5', companion: '#a4c4dc', ink: '#172d42', muted: '#607b91', line: '#247db51c', panel: '#ffffff' };
    const axisText = { fontSize: '11px', colors: chartPalette.muted };

    const workloadOptions = useMemo<ApexOptions>(
        () => ({
            theme: { mode: dark ? 'dark' : 'light' },
            chart: { background: 'transparent', fontFamily: 'inherit', toolbar: { show: false }, animations: { speed: 350 } },
            plotOptions: { bar: { borderRadius: 4, columnWidth: '52%' } },
            dataLabels: { enabled: false },
            colors: [chartPalette.brand],
            grid: { borderColor: chartPalette.line, strokeDashArray: 3, padding: { left: 8, right: 8 } },
            xaxis: { categories: model.workload.map(item => item.label), axisBorder: { show: false }, axisTicks: { show: false }, labels: { rotate: -35, style: axisText } },
            yaxis: { min: 0, labels: { formatter: (value: number) => `${Math.round(value * 10) / 10}h`, style: axisText } },
            tooltip: { y: { formatter: (value: number) => formatMinutes(value * 60) } },
        }),
        [model.workload, dark]
    );

    const weeklyOptions = useMemo<ApexOptions>(
        () => ({
            theme: { mode: dark ? 'dark' : 'light' },
            chart: { background: 'transparent', fontFamily: 'inherit', toolbar: { show: false }, animations: { speed: 350 } },
            plotOptions: { bar: { borderRadius: 4, columnWidth: '48%', distributed: true } },
            dataLabels: { enabled: false },
            legend: { show: false },
            colors: model.weekly.map(item => (item.isCurrent ? chartPalette.brand : chartPalette.companion)),
            grid: { borderColor: chartPalette.line, strokeDashArray: 3, padding: { left: 8, right: 8 } },
            xaxis: { categories: model.weekly.map(item => item.label), axisBorder: { show: false }, axisTicks: { show: false }, labels: { style: axisText } },
            yaxis: { min: 0, labels: { formatter: (value: number) => `${Math.round(value * 10) / 10}h`, style: axisText } },
            tooltip: { y: { formatter: (value: number) => formatMinutes(value * 60) } },
        }),
        [model.weekly, dark]
    );

    const priorityOptions = useMemo<ApexOptions>(
        () => ({
            theme: { mode: dark ? 'dark' : 'light' },
            chart: { background: 'transparent', fontFamily: 'inherit' },
            labels: priorityEntries.map(key => PRIORITY_META[key].label),
            colors: priorityEntries.map(key => PRIORITY_META[key].color),
            legend: { show: false },
            dataLabels: { enabled: false },
            stroke: { width: 2, colors: [chartPalette.panel] },
            plotOptions: {
                pie: {
                    donut: {
                        size: '72%',
                        labels: {
                            show: true,
                            name: { show: true, fontSize: '12px', color: chartPalette.muted, offsetY: 18 },
                            value: { show: true, fontSize: '26px', fontWeight: 700, color: chartPalette.ink, offsetY: -14 },
                            total: { show: true, showAlways: true, label: 'Tasks', fontSize: '12px', color: chartPalette.muted, formatter: () => String(model.total) },
                        },
                    },
                },
            },
            tooltip: { y: { formatter: (value: number) => plural(value, 'task', 'tasks') } },
        }),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [model.priorityCounts, model.total, dark]
    );

    const bestWeek = model.weekly.reduce((best, item) => (item.hours > best.hours ? item : best), model.weekly[0]);

    return (
        <div className="tdb">
            {/* Welcome header */}
            <header className="tdb-hero">
                <div className="tdb-hero__copy">
                    <p className="tdb-hero__date">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</p>
                    <h1>{firstName ? `${greeting}, ${firstName}` : greeting}</h1>
                    <p className="tdb-hero__intro">{intro}</p>
                    <div className="tdb-hero__actions">
                        <WorkspaceLink to="/tasks/create" className="tdb-btn tdb-btn--primary">
                            <Icon name="plus" size={16} />
                            Create task
                        </WorkspaceLink>
                        <WorkspaceLink to="/slotsetting" className="tdb-btn tdb-btn--secondary">
                            <Icon name="sliders" size={16} />
                            Working hours
                        </WorkspaceLink>
                    </div>
                </div>
                {model.nextBlock && (
                        <div className="tdb-nextup">
                            <span className="tdb-nextup__tag">{model.nextBlock.isNow ? 'In progress' : 'Next up'}</span>
                            <strong>{model.nextBlock.taskName}</strong>
                            <span>
                                {relativeDayLabel(model.nextBlock.date, today)}, {formatTimeRange(model.nextBlock.startMin, model.nextBlock.endMin)}
                            </span>
                            <Link to={`/tasks/edit/${model.nextBlock.taskId}`} className="tdb-nextup__link">
                                Open task
                            </Link>
                        </div>
                )}
            </header>

            {loadError && (
                <div className="tdb-banner" role="alert">
                    <span>{loadError}</span>
                    <button type="button" className="tdb-btn tdb-btn--ghost" onClick={reloadTasks}>
                        <Icon name="refresh" size={16} />
                        Try again
                    </button>
                </div>
            )}

            {/* Productivity overview */}
            <section className="tdb-kpis" aria-label="Productivity overview">
                {kpis.slice(0, 5).map(kpi => (
                    <article className={`tdb-kpi tdb-tone-${kpi.tone}`} key={kpi.key}>
                        <span className="tdb-kpi__icon">
                            <Icon name={kpi.icon} size={15} />
                        </span>
                        <div>
                            <span className="tdb-kpi__label">{kpi.label}</span>
                            <strong className="tdb-kpi__value">{initialLoading ? <Skeleton width={48} height={24} /> : kpi.value}</strong>
                            <span className="tdb-kpi__hint">{initialLoading ? <Skeleton width={90} height={11} /> : kpi.hint}</span>
                            <span className="tdb-kpi__track" aria-hidden="true"><i style={{ width: `${model.total ? Math.min(100, Number(kpi.value) / model.total * 100) : 0}%` }} /></span>
                        </div>
                    </article>
                ))}
            </section>

            {initialLoading ? (
                <div className="tdb-grid tdb-grid--main" aria-busy="true" aria-label="Loading dashboard">
                    <div className="tdb-panel">
                        <Skeleton width="40%" height={18} />
                        <div style={{ height: 14 }} />
                        <Skeleton height={64} />
                        <div style={{ height: 14 }} />
                        <Skeleton height={150} />
                    </div>
                    <div className="tdb-panel">
                        <Skeleton width="55%" height={18} />
                        <div style={{ height: 14 }} />
                        <Skeleton height={200} />
                    </div>
                </div>
            ) : (
                <>
                    <div className="tdb-meta-stats">{kpis.slice(5).map(kpi => <span key={kpi.key}><Icon name={kpi.icon} size={14} /><strong>{kpi.value}</strong> {kpi.label}</span>)}</div>
                    <div className="tdb-grid tdb-grid--charts">
                        <Panel id="tdb-trend-title" title="Your workload at a glance" subtitle="Scheduled hours over the next 14 days"><DashboardChart type="area" height={230} unit="h" labels={model.workload.map(item => item.label)} series={[{ name: 'Scheduled hours', data: model.workload.map(item => item.hours) }]} label={`Scheduled workload: ${model.workload.map(item => `${item.label}: ${item.hours} hours`).join(', ')}`} /></Panel>
                        <Panel id="tdb-status-title" title="Task progress" subtitle="Completion and overdue status, separate from scheduling"><DashboardChart type="donut" labels={['Completed', 'Pending', 'Overdue']} series={[completedCount, model.total - completedCount - overdueCount, overdueCount]} label={`${completedCount} completed, ${model.total - completedCount - overdueCount} pending, ${overdueCount} overdue tasks`} /></Panel>
                    </div>
                    {/* Schedule command center */}
                    <div className="tdb-workspace">
                      <div className="tdb-planner">
                        <Panel
                            id="tdb-schedule-title"
                            title="Schedule planner"
                            subtitle={`${longDate(activeDay.date)}: ${activeDay.blocks.length ? `${plural(activeDay.blocks.length, 'segment', 'segments')}, ${formatMinutes(activeDay.minutes)} planned` : 'nothing scheduled'}`}
                            action={
                                <Link className="tdb-link" to="/tasklist">
                                    All tasks
                                </Link>
                            }
                        >
                            <div className="tdb-days" role="group" aria-label="Choose a day">
                                {model.days.map(day => (
                                    <button
                                        type="button"
                                        key={day.date}
                                        className={['tdb-day', day.date === activeDay.date ? 'is-active' : '', day.isToday ? 'is-today' : ''].filter(Boolean).join(' ')}
                                        aria-pressed={day.date === activeDay.date}
                                        onClick={() => setSelectedDate(day.date)}
                                    >
                                        <span>{day.weekday}</span>
                                        <strong>{day.dayNumber}</strong>
                                        <small>{day.minutes ? formatMinutes(day.minutes) : 'Open'}</small>
                                    </button>
                                ))}
                            </div>

                            {activeDay.blocks.length > 0 ? (
                                <>
                                    <DayTimeline blocks={activeDay.blocks} nowMinutes={nowMinutes} />
                                    <ol className="tdb-agenda">
                                        {activeDay.blocks.map(block => (
                                            <li key={block.key}>
                                                <span className="tdb-agenda__time">{block.startMin !== null ? formatClock(block.startMin) : 'No time'}</span>
                                                <span className="tdb-agenda__bar" style={{ '--tdb-block': PRIORITY_META[block.priority].color } as CSSProperties} aria-hidden="true" />
                                                <div className="tdb-agenda__main">
                                                    <strong>{block.taskName}</strong>
                                                    <span>{formatTimeRange(block.startMin, block.endMin)}</span>
                                                </div>
                                                <span className="tdb-agenda__duration">{formatMinutes(block.minutes)}</span>
                                                <Link className="tdb-icon-link" to={`/tasks/edit/${block.taskId}`} aria-label={`Edit ${block.taskName}`}>
                                                    <Icon name="pencil" size={16} />
                                                </Link>
                                            </li>
                                        ))}
                                    </ol>
                                </>
                            ) : (
                                <Empty
                                    icon="calendarCheck"
                                    title={`Nothing scheduled ${relativeDayLabel(activeDay.date, today).toLowerCase()}`}
                                    text={model.total === 0 ? 'Create a task and it will appear here once it is scheduled.' : 'Pick another day above, or create a task to fill this one.'}
                                    action={
                                        <WorkspaceLink to="/tasks/create" className="tdb-btn tdb-btn--secondary">
                                            <Icon name="plus" size={16} />
                                            Create task
                                        </WorkspaceLink>
                                    }
                                />
                            )}
                        </Panel>

                        <Panel
                            id="tdb-recent-title"
                            title="Latest tasks"
                            subtitle="Most recently created"
                            action={
                                <Link className="tdb-link" to="/tasklist">
                                    View all
                                </Link>
                            }
                        >
                            {model.recent.length > 0 ? (
                                <div className="tdb-table-wrap">
                                    <table className="tdb-table">
                                        <thead>
                                            <tr>
                                                <th scope="col">Task</th>
                                                <th scope="col">Priority</th>
                                                <th scope="col">Duration</th>
                                                <th scope="col">Schedule</th>
                                                <th scope="col">Status</th>
                                                <th scope="col">
                                                    <span className="tdb-sr-only">Actions</span>
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {model.recent.slice(0, 6).map(task => {
                                                const span = scheduleSpan(task);
                                                const hasStatus = task.status !== null && task.status !== undefined && task.status !== '';
                                                const isEnabled = Number(task.status) === 1;
                                                return (
                                                    <tr key={task.id}>
                                                        <td>
                                                            <div className="tdb-cell-name">
                                                                <strong>{taskLabel(task)}</strong>
                                                                <span>#{task.id}</span>
                                                            </div>
                                                        </td>
                                                        <td>
                                                            <PriorityPill priority={task.priority} />
                                                        </td>
                                                        <td className="tdb-num">{formatMinutes(taskMinutes(task))}</td>
                                                        <td className="tdb-num">
                                                            {span.segments > 0 && span.first ? (
                                                                span.first === span.last || !span.last ? shortDate(span.first) : `${shortDate(span.first)} to ${shortDate(span.last)}`
                                                            ) : (
                                                                <span className="tdb-muted">Not scheduled</span>
                                                            )}
                                                        </td>
                                                        <td>{hasStatus ? <span className={`tdb-status${isEnabled ? ' is-on' : ''}`}>{isEnabled ? 'Enabled' : 'Disabled'}</span> : <span className="tdb-muted">None</span>}</td>
                                                        <td className="tdb-actions">
                                                            <Link className="tdb-icon-link" to={`/tasks/edit/${task.id}`} aria-label={`Edit ${taskLabel(task)}`}>
                                                                <Icon name="pencil" size={16} />
                                                            </Link>
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            ) : (
                                <Empty
                                    icon="layers"
                                    title="No tasks yet"
                                    text="Your newest tasks will show up here."
                                    action={
                                        <WorkspaceLink to="/tasks/create" className="tdb-btn tdb-btn--primary">
                                            <Icon name="plus" size={16} />
                                            Create task
                                        </WorkspaceLink>
                                    }
                                />
                            )}
                        </Panel>

                      </div>
                      <aside className="tdb-support" aria-label="Planning queue">
                        <Panel id="tdb-daily-title" title="Daily progress" subtitle={longDate(activeDay.date)}>
                            <div className="tdb-meters">
                                <div className="tdb-meter__row"><span>Scheduled tasks</span><strong>{dailyTasks.length}</strong></div>
                                <div className="tdb-meter__row"><span>Planned time</span><strong>{formatMinutes(activeDay.minutes)}</strong></div>
                                <Meter label="Currently completed" value={completedToday} total={dailyTasks.length} color="var(--to-green)" />
                                <Meter label="Currently pending" value={dailyPending} total={dailyTasks.length} color="var(--to-brand)" />
                                <Meter label="Currently overdue" value={dailyOverdue} total={dailyTasks.length} color="var(--to-red)" />
                            </div>
                        </Panel>
                        <Panel id="tdb-activity-title" title="Activity history" subtitle="Latest changes to your tasks" className="tdb-activity-panel" action={activityError ? <button type="button" className="tdb-link" onClick={reloadActivities}>Retry</button> : undefined}>
                            {activityLoading ? <p>Loading activity…</p> : activityError ? <p role="alert">Could not load activity history.</p> : activities.length ? <ul className="tdb-list">{activities.slice(0, 10).map((activity, index) => {
                                let details: any = activity.changes;
                                if (typeof details === 'string') { try { details = JSON.parse(details); } catch { details = null; } }
                                const fields = Object.keys(details?.after || {}).filter(field => field !== 'updated_at');
                                const actor = [activity.first_name, activity.last_name].filter(Boolean).join(' ') || 'Account removed';
                                const taskName = tasks.find(task => String(task.id) === String(activity.task_id))?.task_name || details?.task_name || details?.after?.task_name || `Task #${activity.task_id}`;
                                const formatValue = (value: unknown) => value == null ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);
                                return <li key={index}><div className="tdb-list__main"><strong>{actor} · {activity.action.replace(/_/g, ' ')}</strong><span>{taskName} · {new Date(activity.created_at).toLocaleString()}</span>{fields.length > 0 && <details><summary>View changes</summary>{fields.map(field => <div key={field}><b>{field.replace(/_/g, ' ')}</b>: {formatValue(details?.before?.[field])} → {formatValue(details.after[field])}</div>)}</details>}</div></li>;
                            })}</ul> : <Empty icon="clock" title="No activity yet" text="New task changes will appear here." />}
                        </Panel>
                        <Panel id="tdb-capacity-title" title="Working capacity" subtitle={longDate(activeDay.date)} action={<WorkspaceLink to="/slotsetting" className="tdb-link">Working hours</WorkspaceLink>}>
                            {capacity ? <div className="tdb-meters">
                                <div className="tdb-meter__row"><span>Available working time</span><strong>{formatMinutes(capacity.total)}</strong></div>
                                <div className="tdb-meter__row"><span>Scheduled in working hours</span><strong>{formatMinutes(capacity.scheduled)}</strong></div>
                                <div className="tdb-meter__row"><span>Remaining</span><strong>{formatMinutes(capacity.remaining)}</strong></div>
                                <div className="tdb-meter__row"><span>Utilization</span><strong>{capacity.utilization}%</strong></div>
                                <div className="tdb-meter__track" role="progressbar" aria-label="Working time utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={capacity.utilization}><span style={{ width: `${capacity.utilization}%`, background: 'var(--to-brand)' }} /></div>
                            </div> : <Empty icon="clock" title="Working hours unavailable" text="Set active working hours to see your capacity." />}
                        </Panel>
                        <Panel id="tdb-past-title" title="Overdue tasks" subtitle="Pending tasks whose due date has passed">
                            {pastEndDates.length ? <ul className="tdb-list">{pastEndDates.slice(0, 6).map(task => (
                                <li key={task.id}><div className="tdb-list__main"><strong>{taskLabel(task)}</strong><span>Due {shortDate(task.due_date!)}</span></div><Link className="tdb-icon-link" to={`/tasks/edit/${task.id}`} aria-label={`Edit ${taskLabel(task)}`}><Icon name="pencil" size={16} /></Link></li>
                            ))}</ul> : <Empty icon="calendarCheck" title="No overdue tasks" text="Pending tasks past their due date will appear here." />}
                        </Panel>
                        <Panel id="tdb-updated-title" title="Recently updated tasks" subtitle="Latest saved task changes">
                            {recentChanges.length ? <ul className="tdb-list">{recentChanges.slice(0, 6).map(task => (
                                <li key={task.id}><div className="tdb-list__main"><strong>{taskLabel(task)}</strong><span>Updated {new Date(task.updated_at!).toLocaleString()}</span></div><Link className="tdb-icon-link" to={`/tasks/edit/${task.id}`} aria-label={`Edit ${taskLabel(task)}`}><Icon name="pencil" size={16} /></Link></li>
                            ))}</ul> : <Empty icon="clock" title="No recent updates" text="Updated tasks will appear here when available." />}
                        </Panel>
                        <Panel id="tdb-deadlines-title" title="Upcoming due dates" subtitle="Pending tasks ordered by due date">
                            {model.deadlines.length > 0 ? (
                                <ul className="tdb-list">
                                    {model.deadlines.slice(0, 6).map(({ task, daysLeft }) => (
                                        <li key={task.id}>
                                            <div className="tdb-list__main">
                                                <strong>{taskLabel(task)}</strong>
                                                <span>Due {shortDate(task.due_date as string)}</span>
                                            </div>
                                            <span className={`tdb-due${daysLeft <= 2 ? ' is-soon' : ''}`}>{daysLeft === 0 ? 'Today' : daysLeft === 1 ? 'Tomorrow' : `${daysLeft} days`}</span>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <Empty icon="calendarAlert" title="No upcoming due dates" text="Set a due date on a task to see it here." />
                            )}
                        </Panel>
                        <Panel
                            id="tdb-unscheduled-title"
                            title="Needs scheduling"
                            subtitle={model.unscheduled ? `${plural(model.unscheduled, 'task', 'tasks')} without a time slot` : 'Tasks without a time slot'}
                        >
                            {model.unscheduledList.length > 0 ? (
                                <ul className="tdb-list">
                                    {model.unscheduledList.slice(0, 6).map(task => (
                                        <li key={task.id}>
                                            <div className="tdb-list__main">
                                                <strong>{taskLabel(task)}</strong>
                                                <span>
                                                    {formatMinutes(taskMinutes(task))}
                                                    {isYmd(task.due_date) ? `, due ${shortDate(task.due_date)}` : ''}
                                                </span>
                                            </div>
                                            <Link className="tdb-icon-link" to={`/tasks/edit/${task.id}`} aria-label={`Edit ${taskLabel(task)}`}>
                                                <Icon name="pencil" size={16} />
                                            </Link>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <Empty icon="calendarCheck" title="Everything is scheduled" text="Every task has time set aside in your calendar." />
                            )}
                        </Panel>
                      </aside>
                    </div>

                    {/* Analytics */}
                    {model.total > 0 && <section className="tdb-insights" aria-label="Workload insights">
                        <h2 className="tdb-section-title">Planning insights</h2>
                    <div className="tdb-grid tdb-grid--insights">
                        <Panel
                            id="tdb-weekly-title"
                            title="Planned hours by week"
                            subtitle="Three weeks back to four weeks ahead. Shows scheduled time, not completed work."
                        >
                            {weeklyTotalMinutes > 0 ? (
                                <div role="img" aria-label={`Planned hours per week. Busiest week starts ${bestWeek.label} with ${formatMinutes(bestWeek.hours * 60)}`}>
                                    <ReactApexChart type="bar" height={250} options={weeklyOptions} series={[{ name: 'Planned hours', data: model.weekly.map(item => item.hours) }]} />
                                </div>
                            ) : (
                                <Empty icon="clock" title="No scheduled weeks yet" text="Weekly totals appear once tasks have scheduled segments." />
                            )}
                        </Panel>

                        <Panel id="tdb-priority-title" title="Priority mix" subtitle="All tasks by priority">
                            {model.total > 0 ? (
                                <>
                                    <div className="tdb-donut" role="img" aria-label={`Tasks by priority: ${priorityEntries.map(key => `${PRIORITY_META[key].label} ${model.priorityCounts[key]}`).join(', ')}`}>
                                        <ReactApexChart type="donut" height={220} options={priorityOptions} series={priorityEntries.map(key => model.priorityCounts[key])} />
                                    </div>
                                    <ul className="tdb-legend">
                                        {priorityEntries.map(key => (
                                            <li key={key}>
                                                <i style={{ background: PRIORITY_META[key].color }} aria-hidden="true" />
                                                <span>{PRIORITY_META[key].label}</span>
                                                <strong>{model.priorityCounts[key]}</strong>
                                            </li>
                                        ))}
                                    </ul>
                                </>
                            ) : (
                                <Empty icon="flag" title="No priorities to show" text="Set a priority on a task to see the mix." />
                            )}
                        </Panel>
                    </div>

                    <div className="tdb-grid tdb-grid--insights">


                        <Panel id="tdb-coverage-title" title="Task coverage" subtitle="How your tasks are set up">
                            {model.total > 0 ? (
                                <div className="tdb-meters">
                                    <Meter label="Scheduled" value={model.scheduled} total={model.total} color="var(--to-green)" />
                                    <Meter label="Unscheduled" value={model.unscheduled} total={model.total} color="var(--to-amber)" />
                                    {model.enabled + model.disabled > 0 && (
                                        <>
                                            <Meter label="Enabled" value={model.enabled} total={model.enabled + model.disabled} color="var(--to-brand)" />
                                            <Meter label="Disabled" value={model.disabled} total={model.enabled + model.disabled} color="var(--to-faint)" />
                                        </>
                                    )}
                                </div>
                            ) : (
                                <Empty icon="layers" title="Nothing to measure yet" text="Create a task to see how much of your list is scheduled." />
                            )}
                        </Panel>
                    </div>
                    </section>}
                </>
            )}

            {/* Quick access */}
            <nav className="tdb-quick" aria-label="Quick access">
                <Link to="/tasklist" className="tdb-quick__item">
                    <span className="tdb-quick__icon">
                        <Icon name="list" size={20} />
                    </span>
                    <span>
                        <strong>All tasks</strong>
                        <small>Search, sort and manage every task</small>
                    </span>
                    <Icon name="chevronRight" size={16} />
                </Link>
                <WorkspaceLink to="/tasks/create" className="tdb-quick__item">
                    <span className="tdb-quick__icon">
                        <Icon name="plus" size={20} />
                    </span>
                    <span>
                        <strong>Create task</strong>
                        <small>Add a task to your schedule</small>
                    </span>
                    <Icon name="chevronRight" size={16} />
                </WorkspaceLink>
                <WorkspaceLink to="/slotsetting" className="tdb-quick__item">
                    <span className="tdb-quick__icon">
                        <Icon name="sliders" size={20} />
                    </span>
                    <span>
                        <strong>Working hours</strong>
                        <small>Set your days, hours and breaks</small>
                    </span>
                    <Icon name="chevronRight" size={16} />
                </WorkspaceLink>
                <Link to="/recyclebin" className="tdb-quick__item">
                    <span className="tdb-quick__icon">
                        <Icon name="trash" size={20} />
                    </span>
                    <span>
                        <strong>Recycle bin</strong>
                        <small>Restore deleted tasks</small>
                    </span>
                    <Icon name="chevronRight" size={16} />
                </Link>
            </nav>
        </div>
    );
};

export default Dashboard;
