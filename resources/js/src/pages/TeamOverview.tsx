import Alerts from '../components/Alerts';
import DashboardChart from '../components/DashboardChart';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, UsersRound, CheckCircle2, Clock3, AlertCircle, ClipboardList, ShieldCheck, CalendarDays, Download } from '../components/Icons';
import { Link } from 'react-router-dom';
import { FormSection, ScreenLoading } from '../components/Workspace';
import SelectField from '../components/SelectField';
import { QAQueue, workflowLabels } from '../components/TaskWorkflow';
import { get } from './api/ApiCalls';
import { Api } from './api/Api';
import './team-dashboard.css';

type Person = { id: number; first_name: string; last_name: string; role?: string };
type Team = { id: number; name: string; can_manage: boolean; can_report?: boolean; can_view_all?: boolean; self_member_id?: number | null; members: Person[] };
type Department = { id: number; name: string; teams: Team[] };
type Segment = { segment_date: string; display_start_date?: string; display_end_date?: string; display_end_time?: string; allocated_minutes?: number };
type Task = { id: number; task_name: string; assignee_id: number; estimated_minutes: number; completed_at: string | null; workflow_state?: string; due_date?: string | null; timezone?: string; segments?: Segment[] };
type Summary = { department: Department; team: Team; tasks: Task[] | null };
type WorkspaceActivity = { task_id?: number; team_id?: number; task_name?: string; id: number; action: string; created_at: string; first_name: string; last_name: string };
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const hours = (minutes: number) => `${Math.round(minutes / 60 * 10) / 10}h`;
async function downloadReport(name: string, rows: (string | number | null)[][], button: HTMLButtonElement) {
    if (button.dataset.exportLoading === 'true') return;
    button.disabled = true; button.dataset.exportLoading = 'true'; button.dataset.orbitLoading = 'true'; button.setAttribute('aria-busy', 'true');
    try {
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const csv = rows.map(row => row.map(value => {
        let text = String(value ?? '');
        if (/^[\s]*[=+@\-\t\r]/.test(text)) text = `'${text}`;
        return `"${text.replace(/"/g, '""')}"`;
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    Alerts().coloredToast('success', 'Export downloaded.');
    } catch { Alerts().coloredToast('error', 'Unable to prepare this export. Please try again.'); }
    finally { button.disabled = false; delete button.dataset.exportLoading; delete button.dataset.orbitLoading; button.removeAttribute('aria-busy'); }
}
function overdue(task: Task) {
    if (task.completed_at || !task.due_date) return false;
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: task.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
        const value = (type: string) => parts.find(part => part.type === type)?.value || '';
        return task.due_date.slice(0, 10) < `${value('year')}-${value('month')}-${value('day')}`;
    }
    catch { return task.due_date.slice(0, 10) < dateKey(new Date()); }
}
function onDay(task: Task, day: string) {
    return (task.segments || []).some(segment => {
        const start = String(segment.display_start_date || segment.segment_date).slice(0, 10);
        const end = String(segment.display_end_date || start).slice(0, 10);
        return day >= start && (day < end || day === end && (!segment.display_end_time?.startsWith('00:00') || end === start));
    });
}

export default function TeamOverview({ workspace, departments, activity, onOpenTeam }: { workspace: number; departments: Department[]; activity?: WorkspaceActivity[]; onOpenTeam: (department: number, team: number) => void }) {
    const [rows, setRows] = useState<Summary[] | null>(null);
    const [revision, setRevision] = useState(0);
    const [scope, setScope] = useState('all');
    const [departmentScope, setDepartmentScope] = useState('all');
    const [personScope, setPersonScope] = useState('all');
    const [period, setPeriod] = useState('7');
    const [capacity, setCapacity] = useState<{ available_minutes: number; occupied_minutes: number; scheduled_minutes: number; remaining_minutes: number; utilization_percent: number | null; timezone: string; start_date: string; end_date: string; schedule_configured: boolean } | null>(null);
    const [taskActivity, setTaskActivity] = useState<WorkspaceActivity[] | null>(null);
    const [activityError, setActivityError] = useState(false);
    const [capacityState, setCapacityState] = useState<'select' | 'loading' | 'ready' | 'error'>('select');
    const [now, setNow] = useState(() => new Date());
    const scopeKey = useMemo(() => JSON.stringify(departments.map(department => [department.id, department.name, department.teams])), [departments]);
    useEffect(() => {
        let active = true;
        void Promise.all(departments.flatMap(department => department.teams.map(async team => {
            try {
                const response = await get(`workspaces/${workspace}/teams/${team.id}/tasks`) as { success: boolean; data?: Task[] } | undefined;
                const tasks = response?.success && Array.isArray(response.data) ? response.data.filter(task => (team.can_manage || (team.can_report && team.can_view_all)) || task.assignee_id === team.self_member_id) : null;
                return { department, team, tasks };
            } catch { return { department, team, tasks: null }; }
        }))).then(result => { if (active) setRows(result); });
        return () => { active = false; };
    }, [workspace, scopeKey, revision]);
    useEffect(() => { setRows(null); }, [workspace, scopeKey]);
    useEffect(() => { setScope('all'); setDepartmentScope('all'); setPersonScope('all'); }, [workspace]);
    useEffect(() => {
        const refresh = () => { setRows(null); setCapacity(null); setCapacityState('loading'); setRevision(value => value + 1); setNow(new Date()); };
        window.addEventListener('taskorbit:data-changed', refresh);
        const timer = window.setInterval(() => setNow(new Date()), 60000);
        return () => { window.removeEventListener('taskorbit:data-changed', refresh); window.clearInterval(timer); };
    }, []);
    useEffect(() => {
        const selectedRows = (rows || []).filter(item => scope !== 'all' ? String(item.team.id) === scope : departmentScope !== 'all' && String(item.department.id) === departmentScope);
        const entries = selectedRows.flatMap(row => row.team.members.filter(member => (row.team.can_manage || row.team.can_report || member.id === row.team.self_member_id) && (personScope === 'all' || String(member.id) === personScope)).map(member => ({ team: row.team.id, member: member.id })));
        if (!entries.length) { setCapacity(null); setCapacityState('select'); return; }
        const uniqueEntries = [...new Map(entries.map(entry => [entry.member, entry])).values()];
        let active = true;
        setCapacity(null); setCapacityState('loading');
        const first = new Date(); const last = new Date(first); last.setDate(last.getDate() + Number(period) - 1);
        const start = dateKey(first); const end = dateKey(last);
        void Promise.all(uniqueEntries.map(entry => get(scope === 'all' && entries.filter(item => item.member === entry.member).length > 1 ? `workspaces/${workspace}/departments/${departmentScope}/members/${entry.member}/capacity?start_date=${start}&end_date=${end}` : `workspaces/${workspace}/teams/${entry.team}/members/${entry.member}/capacity?start_date=${start}&end_date=${end}`)))
            .then((responses: any[]) => {
                if (!active) return;
                if (responses.some(response => !response?.success || !response.data)) { setCapacityState('error'); return; }
                const reports = responses.map(response => response.data);
                if (reports.length === 1) { setCapacity(reports[0]); setCapacityState('ready'); return; }
                const total = (key: string) => reports.reduce((sum, report) => sum + Number(report[key] || 0), 0);
                const available = total('available_minutes'); const occupied = total('occupied_minutes');
                setCapacity({ available_minutes: available, occupied_minutes: occupied, scheduled_minutes: total('scheduled_minutes'), remaining_minutes: total('remaining_minutes'), utilization_percent: available ? Math.round(occupied * 1000 / available) / 10 : null, timezone: reports.every(report => report.timezone === reports[0].timezone) ? reports[0].timezone : 'Member timezones', start_date: start, end_date: end, schedule_configured: reports.every(report => report.schedule_configured) });
                setCapacityState('ready');
            }).catch(() => { if (active) setCapacityState('error'); });
        return () => { active = false; };
    }, [workspace, scope, departmentScope, personScope, period, revision, rows]);
    useEffect(() => {
        let active = true;
        setTaskActivity(null); setActivityError(false);
        const teams = (rows || []).filter(row => (departmentScope === 'all' || String(row.department.id) === departmentScope) && (scope === 'all' || String(row.team.id) === scope));
        if (!rows) return () => { active = false; };
        void Promise.all(teams.map(row => get(`workspaces/${workspace}/teams/${row.team.id}/activity${personScope === 'all' ? '' : `?assignee=${personScope}`}`))).then((responses: any[]) => {
            if (!active) return;
            if (responses.some(response => !response?.success || !Array.isArray(response.data) || response.data.some((item: WorkspaceActivity) => typeof item.action !== 'string' || typeof item.created_at !== 'string'))) { setActivityError(true); return; }
            const unique = [...new Map(responses.flatMap(response => response.data).map((item: WorkspaceActivity) => [item.id, item])).values()] as WorkspaceActivity[];
            setTaskActivity(unique.sort((a, b) => b.id - a.id).slice(0, 20));
        }).catch(() => { if (active) setActivityError(true); });
        return () => { active = false; };
    }, [workspace, rows, departmentScope, scope, personScope, revision]);
    if (!rows) return <ScreenLoading />;
    const departmentRows = departmentScope === 'all' ? rows : rows.filter(row => String(row.department.id) === departmentScope);
    const activeScope = departmentRows.some(row => String(row.team.id) === scope) ? scope : 'all';
    const scopedRows = activeScope === 'all' ? departmentRows : departmentRows.filter(row => String(row.team.id) === activeScope);
    const people = Array.from(new Map(scopedRows.flatMap(row => row.team.members.filter(member => (row.team.can_manage || row.team.can_report) || member.id === row.team.self_member_id)).map(member => [member.id, member])).values());
    const activePerson = people.some(person => String(person.id) === personScope) ? personScope : 'all';
    const visible = scopedRows.map(row => ({ ...row, tasks: row.tasks === null ? null : row.tasks.filter(task => activePerson === 'all' || String(task.assignee_id) === activePerson) }));
    const departmentOptions = Array.from(new Map(rows.map(row => [row.department.id, row.department])).values());
    const selfOnly = !rows.some(row => row.team.can_manage || row.team.can_report);
    const exportTeams = scopedRows.filter(row => row.team.members.some(member => String(member.id) === activePerson));
    const capacityExport = activePerson === 'all' || !capacity ? null : activeScope !== 'all'
        ? `workspaces/${workspace}/teams/${activeScope}/members/${activePerson}/capacity`
        : departmentScope !== 'all' && exportTeams.length > 1
            ? `workspaces/${workspace}/departments/${departmentScope}/members/${activePerson}/capacity`
            : departmentScope !== 'all' && exportTeams.length === 1 ? `workspaces/${workspace}/teams/${exportTeams[0].team.id}/members/${activePerson}/capacity` : null;
    const unavailable = visible.some(row => !row.tasks);
    const tasks = visible.flatMap(row => (row.tasks || []).map(task => ({ ...task, row })));
    const pending = tasks.filter(task => !task.completed_at);
    const completed = tasks.filter(task => task.completed_at);
    const late = pending.filter(overdue);
    const review = pending.filter(task => ['ready_for_qa', 'in_review', 'qa_ready', 'ready'].includes(task.workflow_state || ''));
    const assignments = pending.filter(task => task.assignee_id === task.row.team.self_member_id);
    const myTasks = tasks.filter(task => task.assignee_id === task.row.team.self_member_id);
    const myMinutes = assignments.reduce((sum, task) => sum + Number(task.estimated_minutes || 0), 0);
    const totalMinutes = pending.reduce((sum, task) => sum + Number(task.estimated_minutes || 0), 0);
    const days = Array.from({ length: Number(period) }, (_, index) => { const day = new Date(now); day.setDate(day.getDate() + index); return { key: dateKey(day), label: day.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) }; });
    const chart = days.map(day => ({ ...day, count: tasks.filter(task => onDay(task, day.key)).length }));
    const max = Math.max(1, ...chart.map(day => day.count));
    const percent = tasks.length ? Math.round(completed.length / tasks.length * 100) : 0;
    const metrics = [
        { label: 'Visible tasks', value: tasks.length, hint: 'Tasks in scope', tone: 'brand', icon: ClipboardList },
        { label: 'Pending', value: pending.length, hint: `${hours(totalMinutes)} estimated`, tone: 'amber', icon: Clock3 },
        { label: 'Completed', value: completed.length, hint: `${percent}% completion rate`, tone: 'green', icon: CheckCircle2 },
        { label: 'Overdue', value: late.length, hint: 'Past due date', tone: 'red', icon: AlertCircle },
        { label: 'Task QA status', value: review.length, hint: 'Ready / in review', tone: 'violet', icon: ShieldCheck },
    ];
    const exportReport = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (unavailable) return;
        downloadReport('taskorbit-scoped-tasks.csv', [
            ['department', 'team', 'task_id', 'task_name', 'assignee_id', 'status', 'workflow', 'due_date', 'completed_at', 'estimated_minutes', 'scheduled_minutes', 'completed_scheduled_minutes'],
            ...tasks.map(task => {
                const scheduled = (task.segments || []).reduce((sum, segment) => sum + Number(segment.allocated_minutes || 0), 0);
                return [task.row.department.name, task.row.team.name, task.id, task.task_name, task.assignee_id, task.completed_at ? 'Completed' : overdue(task) ? 'Overdue' : 'Pending', task.workflow_state || '', task.due_date || '', task.completed_at, task.estimated_minutes, scheduled, task.completed_at ? scheduled : 0];
            }),
        ], event.currentTarget);
    };
    const exportCapacity = (event: React.MouseEvent<HTMLButtonElement>) => {
        if (capacityState !== 'ready' || !capacity?.schedule_configured) return;
        downloadReport('taskorbit-scoped-capacity.csv', [
            ['department', 'team', 'person', 'start_date', 'end_date', 'timezone', 'available_minutes', 'scheduled_minutes', 'occupied_minutes', 'remaining_minutes', 'utilization_percent'],
            [departmentOptions.find(item => String(item.id) === departmentScope)?.name || 'All permitted departments', scopedRows.find(item => String(item.team.id) === activeScope)?.team.name || 'All permitted teams', people.find(item => String(item.id) === activePerson)?.first_name || 'All permitted people', capacity.start_date, capacity.end_date, capacity.timezone, capacity.available_minutes, capacity.scheduled_minutes, capacity.occupied_minutes, capacity.remaining_minutes, capacity.utilization_percent],
        ], event.currentTarget);
    };
    const taskLink = (task: typeof tasks[number]) => `/workspaces/${workspace}/teams/${task.row.team.id}/tasks/${task.id}/edit`;
    return <div className="team-overview team-dashboard">
        <div className="team-dashboard-toolbar"><div><span className="team-dashboard-eyebrow"><ShieldCheck size={14} /> Team workspace</span><p>Assignments, workload and reviews across your teams.</p></div><div className="team-dashboard-filters"><label>Department<SelectField aria-label="Dashboard department" value={departmentOptions.some(department => String(department.id) === departmentScope) ? departmentScope : 'all'} onChange={event => { setDepartmentScope(event.target.value); setScope('all'); setPersonScope('all'); }}><option value="all">All permitted departments</option>{departmentOptions.map(department => <option key={department.id} value={String(department.id)}>{department.name}</option>)}</SelectField></label><label>Team<SelectField aria-label="Dashboard team scope" value={activeScope} onChange={event => { setScope(event.target.value); setPersonScope('all'); }}><option value="all">All permitted teams</option>{departmentRows.map(row => <option key={row.team.id} value={String(row.team.id)}>{row.team.name}</option>)}</SelectField></label><label>Person<SelectField aria-label="Dashboard person" value={activePerson} onChange={event => setPersonScope(event.target.value)}><option value="all">{selfOnly ? 'My work only' : 'All permitted people'}</option>{people.map(person => <option key={person.id} value={String(person.id)}>{person.first_name} {person.last_name}</option>)}</SelectField></label></div></div>
        {visible.some(row => row.team.can_report && !row.team.can_manage && !row.team.can_view_all) && <p className="workspace-muted">Your report access includes capacity. Task details remain limited to your task permissions.</p>}
        {visible.some(row => !row.tasks) && <div className="workspace-load-warning" role="alert">Some teams could not be loaded. Their totals are unavailable. <button type="button" className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
        <div className="team-dashboard-kpis">{metrics.map(metric => <section className={`team-dashboard-kpi is-${metric.tone}`} key={metric.label}><span><metric.icon size={16} />{metric.label}</span><strong>{unavailable ? '—' : metric.value}</strong><small>{unavailable ? 'Unavailable until all selected teams load' : metric.hint}</small><div className="team-metric-track" aria-hidden="true"><i style={{ width: `${!unavailable && tasks.length ? Math.min(100, metric.value / tasks.length * 100) : 0}%` }} /></div></section>)}</div>
        <FormSection title="Working capacity" description="Choose a department or team to see working capacity, or select a person for individual capacity." action={capacityState === 'ready' && capacity?.schedule_configured ? capacityExport ? <a className="btn btn-outline-secondary" href={`${Api}${capacityExport}?start_date=${capacity.start_date}&end_date=${capacity.end_date}&format=csv`}><Download size={15} aria-hidden="true" />Export CSV</a> : <button type="button" className="btn btn-outline-secondary" onClick={exportCapacity}><Download size={15} aria-hidden="true" />Export capacity CSV</button> : undefined}>
            {capacityState === 'select' && <p className="workspace-muted">Select a department or team above.</p>}
            {capacityState === 'loading' && <p className="workspace-muted" role="status">Loading capacity…</p>}
            {capacityState === 'error' && <div className="workspace-load-warning" role="alert">Capacity could not be loaded. Check access and schedules. <button type="button" className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
            {capacityState === 'ready' && capacity && !capacity.schedule_configured && <p className="workspace-muted">Working hours are not configured for every selected person. Set working hours to see complete capacity.</p>}
            {capacityState === 'ready' && capacity?.schedule_configured && <><div className="team-focus-metrics team-capacity-metrics"><div><small>Working time</small><strong>{hours(capacity.available_minutes)}</strong></div><div><small>Team scheduled</small><strong>{hours(capacity.scheduled_minutes)}</strong></div><div><small>Occupied</small><strong>{hours(capacity.occupied_minutes)}</strong></div><div><small>Remaining</small><strong>{hours(capacity.remaining_minutes)}</strong></div><div><small>Utilization</small><strong>{capacity.utilization_percent === null ? '—' : `${capacity.utilization_percent}%`}</strong></div></div><p className="workspace-muted">{capacity.start_date} – {capacity.end_date} · {capacity.timezone}. Team scheduled time is separate from occupied time across all schedules; overlaps count once in occupancy.</p></>}
        </FormSection>
        <div className="team-dashboard-grid">
            <FormSection title="My assignments" description="Your open assignments in this workspace."><div className="team-focus-metrics"><div><small>Open work</small><strong>{unavailable ? "—" : assignments.length}</strong></div><div><small>Completed</small><strong>{unavailable ? "—" : myTasks.filter(task => task.completed_at).length}</strong></div><div><small>Planned effort</small><strong>{unavailable ? "—" : hours(myMinutes)}</strong></div></div>{unavailable ? <p className="workspace-muted">Some assignments could not be loaded. Retry to see complete totals.</p> : assignments.length ? assignments.map(task => <button type="button" className="workspace-assignment" key={task.id} onClick={() => onOpenTeam(task.row.department.id, task.row.team.id)}><span><strong>{task.task_name}</strong><small>{task.row.team.name} / {workflowLabels[task.workflow_state || ''] || 'Assigned'}</small></span><ArrowUpRight size={16} /></button>) : <p className="workspace-muted">No open assignments in your permitted teams.</p>}</FormSection>
            <FormSection title="Completion overview" description="Completed versus pending in the current scope."><div className="team-dashboard-ring" role="img" aria-label={unavailable ? 'Completion totals unavailable' : `${percent}% complete, ${completed.length} of ${tasks.length} tasks`}>{unavailable ? <p className="workspace-muted">Completion totals unavailable</p> : <DashboardChart type="donut" labels={['Completed', 'Pending', 'Overdue']} series={[completed.length, pending.length - late.length, late.length]} label={`${percent}% complete; ${completed.length} completed, ${pending.length - late.length} pending, ${late.length} overdue`} />}</div></FormSection>
        </div>
        <FormSection title="Daily schedule" description="Task counts across each assignee’s local schedule dates. Multi-day tasks appear on every occupied day." action={<label className="team-dashboard-period">Range<SelectField aria-label="Dashboard chart range" value={period} onChange={event => setPeriod(event.target.value)}><option value="7">Next 7 days</option><option value="14">Next 14 days</option></SelectField></label>}>{unavailable ? <p className="workspace-muted">Daily schedule is unavailable until the selected teams load.</p> : <div className="team-dashboard-chart" role="img" aria-label={chart.map(day => `${day.label}: ${day.count} scheduled tasks`).join('; ')}><DashboardChart type="bar" height={230} labels={chart.map(day => day.label)} series={[{ name: 'Scheduled tasks', data: chart.map(day => day.count) }]} label={chart.map(day => `${day.label}: ${day.count} scheduled tasks`).join('; ')} /></div>}</FormSection>
        <div className="team-dashboard-grid"><FormSection title="Overdue work" description="Open tasks past their deadline in the assignee’s timezone.">{late.length ? late.slice(0, 10).map(task => <Link className="workspace-assignment" key={task.id} to={taskLink(task)}><span><strong>{task.task_name}</strong><small>{task.row.team.name} / Due {task.due_date?.slice(0, 10)}</small></span><ArrowUpRight size={16} /></Link>) : <p className="workspace-muted">{unavailable ? 'Overdue work is unavailable for one or more selected teams.' : 'No overdue work in this scope.'}</p>}</FormSection><FormSection title="QA & handovers" description="Ready and in-review tasks requiring attention.">{review.length ? review.slice(0, 10).map(task => <Link className="workspace-assignment" key={task.id} to={taskLink(task)}><span><strong>{task.task_name}</strong><small>{workflowLabels[task.workflow_state || ''] || task.workflow_state} / {task.row.team.name}</small></span><ArrowUpRight size={16} /></Link>) : <p className="workspace-muted">{unavailable ? 'QA status is unavailable for one or more selected teams.' : 'No work waiting for QA in this scope.'}</p>}</FormSection></div>
        <FormSection title="Recently completed" description="Latest completions in this scope. Shown hours are scheduled allocations, not recorded time spent.">{unavailable ? <p className="workspace-muted">Recent completions are unavailable until all selected teams load.</p> : completed.length ? [...completed].sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at))).slice(0, 10).map(task => <Link className="workspace-assignment" key={task.id} to={taskLink(task)}><span><strong>{task.task_name}</strong><small>{task.row.team.name} / Completed {new Date(task.completed_at as string).toLocaleString()} / {hours((task.segments || []).reduce((sum, segment) => sum + Number(segment.allocated_minutes || 0), 0))} scheduled</small></span><ArrowUpRight size={16} /></Link>) : <p className="workspace-muted">No completed tasks in this scope yet.</p>}</FormSection>
        <FormSection title="Task activity" description="Recent changes to tasks you can currently access in the selected scope.">{activityError ? <div className="workspace-load-warning" role="alert">Task activity could not be loaded. <button className="btn btn-outline-secondary" type="button" onClick={() => setRevision(value => value + 1)}>Retry</button></div> : taskActivity === null ? <p className="workspace-muted" role="status">Loading activity…</p> : taskActivity.length ? taskActivity.map(item => <div className="workspace-assignment" key={item.id}><span><strong>{item.task_name ? `${item.task_name} · ` : ''}{item.action.replace(/_/g, ' ')}</strong><small>{item.first_name} {item.last_name} · {new Date(item.created_at).toLocaleString()}</small></span></div>) : <p className="workspace-muted">No task activity in this scope yet.</p>}</FormSection>
        {activity && activity.length > 0 && <FormSection title="Workspace activity" description="Recent workspace administration changes, visible to workspace administrators.">{activity.slice(0, 5).map(item => <div className="workspace-assignment" key={item.id}><span><strong>{item.action.replace(/_/g, ' ')}</strong><small>{item.first_name} {item.last_name} · {new Date(item.created_at).toLocaleString()}</small></span></div>)}</FormSection>}
        <FormSection title="My reviews & team QA" description="Your authorized workspace QA queue, including reviews assigned to you. Filtered by the selected department, team and person."><QAQueue workspace={workspace} department={departmentScope === 'all' ? undefined : Number(departmentScope)} team={activeScope === 'all' ? undefined : Number(activeScope)} assignee={activePerson === 'all' ? undefined : Number(activePerson)} /></FormSection>
        <FormSection title="Teams & workload" description="Managers see their scoped teams and members. Members see only their own assignments. Estimates are distinct from scheduled time and available capacity." action={!unavailable ? activeScope !== 'all' ? <a className="btn btn-outline-secondary" href={`${Api}workspaces/${workspace}/teams/${activeScope}/tasks?format=csv${activePerson === 'all' ? '' : `&assignee=${activePerson}`}`}><Download size={15} aria-hidden="true" />Export tasks CSV</a> : <button type="button" className="btn btn-outline-secondary" onClick={exportReport}><Download size={15} aria-hidden="true" />Export report CSV</button> : undefined}>
            {!rows.length && <div className="workspace-empty"><UsersRound size={24} /><strong>No teams yet</strong><p>Create a department and team in Team Settings, or ask your manager to add you.</p></div>}
            {visible.map(({ department, team, tasks: records }) => <section className="workspace-team-summary" key={team.id}><header><div><small>{department.name} / {team.can_manage ? 'Managed team' : 'My team'}</small><h3>{team.name}</h3></div><button type="button" className="btn btn-outline-secondary" onClick={() => onOpenTeam(department.id, team.id)}>Open tasks <ArrowUpRight size={14} /></button></header>{records ? <><p className="workspace-muted">{records.filter(task => !task.completed_at).length} open / {records.filter(task => task.completed_at).length} completed</p><div className="workspace-workload-list">{team.members.filter(member => ((team.can_manage || (team.can_report && team.can_view_all)) || member.id === team.self_member_id) && (activePerson === 'all' || String(member.id) === activePerson)).map(member => {
                const owned = records.filter(task => task.assignee_id === member.id);
                const open = owned.filter(task => !task.completed_at);
                const minutes = open.reduce((sum, task) => sum + Number(task.estimated_minutes || 0), 0);
                const scheduled = open.reduce((sum, task) => sum + (task.segments || []).reduce((total, segment) => total + Number(segment.allocated_minutes || 0), 0), 0);
                return <div className="workspace-workload-row team-dashboard-person" key={member.id}><span className="workspace-avatar" aria-hidden="true">{member.first_name?.[0]}{member.last_name?.[0]}</span><div><strong>{member.first_name} {member.last_name}</strong><small>{member.id === team.self_member_id ? 'You' : member.role === 'lead' ? 'Team lead' : 'Team member'}</small></div><span>{open.length} open<small>{owned.filter(task => task.completed_at).length} completed</small></span><span>{hours(minutes)} estimated<small>{hours(scheduled)} scheduled</small></span><span className={open.some(overdue) ? 'is-overdue' : ''}>{open.filter(overdue).length} overdue</span></div>;
            })}</div></> : <p className="workspace-muted">Workload unavailable. Retry to check current access.</p>}</section>)}
        </FormSection>
    </div>;
}
