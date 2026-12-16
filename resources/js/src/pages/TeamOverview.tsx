import DashboardChart from '../components/DashboardChart';
import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, UsersRound, CheckCircle2, Clock3, AlertCircle, ClipboardList, ShieldCheck, CalendarDays } from 'lucide-react';
import { Link } from 'react-router-dom';
import { FormSection, ScreenLoading } from '../components/Workspace';
import SelectField from '../components/SelectField';
import { QAQueue, workflowLabels } from '../components/TaskWorkflow';
import { get } from './api/ApiCalls';
import './team-dashboard.css';

type Person = { id: number; first_name: string; last_name: string; role?: string };
type Team = { id: number; name: string; can_manage: boolean; can_report?: boolean; can_view_all?: boolean; self_member_id?: number | null; members: Person[] };
type Department = { id: number; name: string; teams: Team[] };
type Segment = { segment_date: string; display_start_date?: string; display_end_date?: string; display_end_time?: string; allocated_minutes?: number };
type Task = { id: number; task_name: string; assignee_id: number; estimated_minutes: number; completed_at: string | null; workflow_state?: string; due_date?: string | null; timezone?: string; segments?: Segment[] };
type Summary = { department: Department; team: Team; tasks: Task[] | null };
const dateKey = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const hours = (minutes: number) => `${Math.round(minutes / 60 * 10) / 10}h`;
function overdue(task: Task) {
    if (task.completed_at || !task.due_date) return false;
    try { return task.due_date.slice(0, 10) < new Intl.DateTimeFormat('en-CA', { timeZone: task.timezone || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    catch { return task.due_date.slice(0, 10) < dateKey(new Date()); }
}
function onDay(task: Task, day: string) {
    return (task.segments || []).some(segment => {
        const start = String(segment.display_start_date || segment.segment_date).slice(0, 10);
        const end = String(segment.display_end_date || start).slice(0, 10);
        return day >= start && (day < end || day === end && (!segment.display_end_time?.startsWith('00:00') || end === start));
    });
}

export default function TeamOverview({ workspace, departments, onOpenTeam }: { workspace: number; departments: Department[]; onOpenTeam: (department: number, team: number) => void }) {
    const [rows, setRows] = useState<Summary[] | null>(null);
    const [revision, setRevision] = useState(0);
    const [scope, setScope] = useState('all');
    const [departmentScope, setDepartmentScope] = useState('all');
    const [personScope, setPersonScope] = useState('all');
    const [period, setPeriod] = useState('7');
    const [now, setNow] = useState(() => new Date());
    const scopeKey = useMemo(() => JSON.stringify(departments.map(department => [department.id, department.name, department.teams])), [departments]);
    useEffect(() => {
        let active = true;
        void Promise.all(departments.flatMap(department => department.teams.map(async team => {
            try {
                const response = await get(`workspaces/${workspace}/teams/${team.id}/tasks`) as { success: boolean; data?: Task[] } | undefined;
                const tasks = response?.success && Array.isArray(response.data) ? response.data.filter(task => (team.can_manage || team.can_report) || task.assignee_id === team.self_member_id) : null;
                return { department, team, tasks };
            } catch { return { department, team, tasks: null }; }
        }))).then(result => { if (active) setRows(result); });
        return () => { active = false; };
    }, [workspace, scopeKey, revision]);
    useEffect(() => { setRows(null); }, [workspace, scopeKey]);
    useEffect(() => { setScope('all'); setDepartmentScope('all'); setPersonScope('all'); }, [workspace]);
    useEffect(() => {
        const refresh = () => { setRevision(value => value + 1); setNow(new Date()); };
        window.addEventListener('taskorbit:data-changed', refresh);
        const timer = window.setInterval(() => setNow(new Date()), 60000);
        return () => { window.removeEventListener('taskorbit:data-changed', refresh); window.clearInterval(timer); };
    }, []);
    if (!rows) return <ScreenLoading />;
    const departmentRows = departmentScope === 'all' ? rows : rows.filter(row => String(row.department.id) === departmentScope);
    const activeScope = departmentRows.some(row => String(row.team.id) === scope) ? scope : 'all';
    const scopedRows = activeScope === 'all' ? departmentRows : departmentRows.filter(row => String(row.team.id) === activeScope);
    const people = Array.from(new Map(scopedRows.flatMap(row => row.team.members.filter(member => (row.team.can_manage || row.team.can_report) || member.id === row.team.self_member_id)).map(member => [member.id, member])).values());
    const activePerson = people.some(person => String(person.id) === personScope) ? personScope : 'all';
    const visible = scopedRows.map(row => ({ ...row, tasks: row.tasks === null ? null : row.tasks.filter(task => activePerson === 'all' || String(task.assignee_id) === activePerson) }));
    const departmentOptions = Array.from(new Map(rows.map(row => [row.department.id, row.department])).values());
    const selfOnly = !rows.some(row => row.team.can_manage || row.team.can_report);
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
    const taskLink = (task: typeof tasks[number]) => `/workspaces/${workspace}/teams/${task.row.team.id}/tasks/${task.id}/edit`;
    return <div className="team-overview team-dashboard">
        <div className="team-dashboard-toolbar"><div><span className="team-dashboard-eyebrow"><ShieldCheck size={14} /> Team workspace</span><p>Assignments, workload and reviews across your teams.</p></div><div className="team-dashboard-filters"><label>Department<SelectField aria-label="Dashboard department" value={departmentOptions.some(department => String(department.id) === departmentScope) ? departmentScope : 'all'} onChange={event => { setDepartmentScope(event.target.value); setScope('all'); setPersonScope('all'); }}><option value="all">All permitted departments</option>{departmentOptions.map(department => <option key={department.id} value={String(department.id)}>{department.name}</option>)}</SelectField></label><label>Team<SelectField aria-label="Dashboard team scope" value={activeScope} onChange={event => { setScope(event.target.value); setPersonScope('all'); }}><option value="all">All permitted teams</option>{departmentRows.map(row => <option key={row.team.id} value={String(row.team.id)}>{row.team.name}</option>)}</SelectField></label><label>Person<SelectField aria-label="Dashboard person" value={activePerson} onChange={event => setPersonScope(event.target.value)}><option value="all">{selfOnly ? 'My work only' : 'All permitted people'}</option>{people.map(person => <option key={person.id} value={String(person.id)}>{person.first_name} {person.last_name}</option>)}</SelectField></label></div></div>
        {visible.some(row => !row.tasks) && <div className="workspace-load-warning" role="alert">Some teams could not be loaded. Their totals are unavailable. <button type="button" className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
        <div className="team-dashboard-kpis">{metrics.map(metric => <section className={`team-dashboard-kpi is-${metric.tone}`} key={metric.label}><span><metric.icon size={16} />{metric.label}</span><strong>{unavailable ? 'â€”' : metric.value}</strong><small>{metric.hint}</small><div className="team-metric-track" aria-hidden="true"><i style={{ width: `${!unavailable && tasks.length ? Math.min(100, metric.value / tasks.length * 100) : 0}%` }} /></div></section>)}</div>
        <div className="team-dashboard-grid">
            <FormSection title="My assignments" description="Your open assignments in this workspace."><div className="team-focus-metrics"><div><small>Open work</small><strong>{assignments.length}</strong></div><div><small>Completed</small><strong>{myTasks.filter(task => task.completed_at).length}</strong></div><div><small>Planned effort</small><strong>{hours(myMinutes)}</strong></div></div>{assignments.length ? assignments.map(task => <button type="button" className="workspace-assignment" key={task.id} onClick={() => onOpenTeam(task.row.department.id, task.row.team.id)}><span><strong>{task.task_name}</strong><small>{task.row.team.name} / {workflowLabels[task.workflow_state || ''] || 'Assigned'}</small></span><ArrowUpRight size={16} /></button>) : <p className="workspace-muted">No open assignments in your permitted teams.</p>}</FormSection>
            <FormSection title="Completion overview" description="Completed versus pending in the current scope."><div className="team-dashboard-ring" role="img" aria-label={unavailable ? 'Completion totals unavailable' : `${percent}% complete, ${completed.length} of ${tasks.length} tasks`}>{unavailable ? <p className="workspace-muted">Completion totals unavailable</p> : <DashboardChart type="donut" labels={['Completed', 'Pending', 'Overdue']} series={[completed.length, pending.length - late.length, late.length]} label={`${percent}% complete; ${completed.length} completed, ${pending.length - late.length} pending, ${late.length} overdue`} />}</div></FormSection>
        </div>
        <FormSection title="Daily schedule" description="Task counts across each assigneeâ€™s local schedule dates. Multi-day tasks appear on every occupied day." action={<label className="team-dashboard-period">Range<SelectField aria-label="Dashboard chart range" value={period} onChange={event => setPeriod(event.target.value)}><option value="7">Next 7 days</option><option value="14">Next 14 days</option></SelectField></label>}>{unavailable ? <p className="workspace-muted">Daily schedule is unavailable until the selected teams load.</p> : <div className="team-dashboard-chart" role="img" aria-label={chart.map(day => `${day.label}: ${day.count} scheduled tasks`).join('; ')}><DashboardChart type="bar" height={230} labels={chart.map(day => day.label)} series={[{ name: 'Scheduled tasks', data: chart.map(day => day.count) }]} label={chart.map(day => `${day.label}: ${day.count} scheduled tasks`).join('; ')} /></div>}</FormSection>
        <div className="team-dashboard-grid"><FormSection title="Overdue work" description="Open tasks past their deadline in the assigneeâ€™s timezone.">{late.length ? late.slice(0, 10).map(task => <Link className="workspace-assignment" key={task.id} to={taskLink(task)}><span><strong>{task.task_name}</strong><small>{task.row.team.name} / Due {task.due_date?.slice(0, 10)}</small></span><ArrowUpRight size={16} /></Link>) : <p className="workspace-muted">{unavailable ? 'Overdue work is unavailable for one or more selected teams.' : 'No overdue work in this scope.'}</p>}</FormSection><FormSection title="QA & handovers" description="Ready and in-review tasks requiring attention.">{review.length ? review.slice(0, 10).map(task => <Link className="workspace-assignment" key={task.id} to={taskLink(task)}><span><strong>{task.task_name}</strong><small>{workflowLabels[task.workflow_state || ''] || task.workflow_state} / {task.row.team.name}</small></span><ArrowUpRight size={16} /></Link>) : <p className="workspace-muted">{unavailable ? 'QA status is unavailable for one or more selected teams.' : 'No work waiting for QA in this scope.'}</p>}</FormSection></div>
        <FormSection title="My reviews & team QA" description="Your authorized workspace QA queue, including reviews assigned to you. Filtered by the selected department, team and person."><QAQueue workspace={workspace} department={departmentScope === 'all' ? undefined : Number(departmentScope)} team={activeScope === 'all' ? undefined : Number(activeScope)} assignee={activePerson === 'all' ? undefined : Number(activePerson)} /></FormSection>
        <FormSection title="Teams & workload" description="Managers see their scoped teams and members. Members see only their own assignments. Estimates are distinct from scheduled time and available capacity.">
            {!rows.length && <div className="workspace-empty"><UsersRound size={24} /><strong>No teams yet</strong><p>Create a department and team in Team Settings, or ask your manager to add you.</p></div>}
            {visible.map(({ department, team, tasks: records }) => <section className="workspace-team-summary" key={team.id}><header><div><small>{department.name} / {team.can_manage ? 'Managed team' : 'My team'}</small><h3>{team.name}</h3></div><button type="button" className="btn btn-outline-secondary" onClick={() => onOpenTeam(department.id, team.id)}>Open tasks <ArrowUpRight size={14} /></button></header>{records ? <><p className="workspace-muted">{records.filter(task => !task.completed_at).length} open / {records.filter(task => task.completed_at).length} completed</p><div className="workspace-workload-list">{team.members.filter(member => ((team.can_manage || team.can_report) || member.id === team.self_member_id) && (activePerson === 'all' || String(member.id) === activePerson)).map(member => {
                const owned = records.filter(task => task.assignee_id === member.id);
                const open = owned.filter(task => !task.completed_at);
                const minutes = open.reduce((sum, task) => sum + Number(task.estimated_minutes || 0), 0);
                const scheduled = open.reduce((sum, task) => sum + (task.segments || []).reduce((total, segment) => total + Number(segment.allocated_minutes || 0), 0), 0);
                return <div className="workspace-workload-row team-dashboard-person" key={member.id}><span className="workspace-avatar" aria-hidden="true">{member.first_name?.[0]}{member.last_name?.[0]}</span><div><strong>{member.first_name} {member.last_name}</strong><small>{member.id === team.self_member_id ? 'You' : member.role === 'lead' ? 'Team lead' : 'Team member'}</small></div><span>{open.length} open<small>{owned.filter(task => task.completed_at).length} completed</small></span><span>{hours(minutes)} estimated<small>{hours(scheduled)} scheduled</small></span><span className={open.some(overdue) ? 'is-overdue' : ''}>{open.filter(overdue).length} overdue</span></div>;
            })}</div></> : <p className="workspace-muted">Workload unavailable. Retry to check current access.</p>}</section>)}
        </FormSection>
    </div>;
}
