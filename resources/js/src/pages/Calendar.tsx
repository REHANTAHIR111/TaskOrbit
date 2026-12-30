import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { EventClickArg, EventInput } from '@fullcalendar/core';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { get, post } from './api/ApiCalls';
import { LoadError, PageHeading, ScreenLoading, taskCreatedEvent } from '../components/Workspace';
import SelectField from '../components/SelectField';
import { PRIORITY_META, priorityKey, taskProgress, toYmd, type Task, type WorkingSettings } from './dashboard/dashboardData';
import { Avatar } from '../components/AccountPhoto';
import './calendar.css';

type Member = { id: number; first_name: string; last_name: string; avatar_url?: string };
type CalendarTask = Task & { assignee_id?: number; timezone?: string };

type CalendarView = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'agenda';

export default function Calendar({ workspace, team, members = [], embedded = false }: { workspace?: number; team?: number; members?: Member[]; embedded?: boolean }) {
    const calendar = useRef<FullCalendar>(null);
    const navigate = useNavigate();
    const [tasks, setTasks] = useState<CalendarTask[]>([]);
    const [settings, setSettings] = useState<WorkingSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [view, setView] = useState<CalendarView>(workspace ? 'dayGridMonth' : 'timeGridWeek');
    const [anchor, setAnchor] = useState(toYmd(new Date()));
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('all');
    const [priority, setPriority] = useState('all');
    const [moveMessage, setMoveMessage] = useState('');
    const [moving, setMoving] = useState(false);
    const userId = localStorage.getItem('user_id');
    const [person, setPerson] = useState('');
    const [revision, setRevision] = useState(0);
    const assigneeFilter = members.some(member => String(member.id) === person) ? person : '';
    const path = (id: string | number) => workspace ? `/workspaces/${workspace}/teams/${team}/tasks/${id}/edit` : '/tasks/edit/' + id;
    const load = useCallback(() => setRevision(value => value + 1), []);
    useEffect(() => {
        window.addEventListener(taskCreatedEvent, load);
        window.addEventListener('taskorbit:data-changed', load);
        return () => { window.removeEventListener(taskCreatedEvent, load); window.removeEventListener('taskorbit:data-changed', load); };
    }, [load]);
    useEffect(() => {
        let active = true;
        const valid = () => active && userId === localStorage.getItem('user_id');
        const refresh = async () => {
            try {
                if (workspace && team) {
                    const result = await get(`workspaces/${workspace}/teams/${team}/tasks`) as { success?: boolean; data?: CalendarTask[] } | undefined;
                    if (!valid()) return;
                    if (!result?.success || !Array.isArray(result.data)) throw new Error();
                    setTasks(result.data);
                } else {
                    const [result, working] = await Promise.all([get(`getTask/${userId}`), get(`get_slot_setting/${userId}`)]) as [{ data?: CalendarTask[] } | undefined, { success?: boolean; data?: WorkingSettings } | undefined];
                    if (!valid()) return;
                    if (!result || !Array.isArray(result.data) || !working?.success) throw new Error();
                    setSettings(working.data || null);
                    setTasks(result.data);
                }
                setError(false);
            } catch {
                if (!valid()) return;
                setTasks([]);
                setError(true);
            } finally { if (valid()) setLoading(false); }
        };
        void refresh();
        return () => { active = false; };
    }, [userId, workspace, team, revision]);
    const filtered = useMemo(() => tasks.filter(task => {
        const progress = taskProgress(task, toYmd(new Date()));
        return (!assigneeFilter || String(task.assignee_id) === assigneeFilter) && (task.task_name || '').toLowerCase().includes(search.toLowerCase()) && (status === 'all' || progress === status) && (priority === 'all' || priorityKey(task.priority) === priority);
    }), [tasks, search, status, priority, assigneeFilter]);
    const scheduled = useMemo(() => filtered.flatMap(task => (task.segments || []).flatMap((segment, index) => {
        const display = segment as typeof segment & { display_start_date?: string; display_end_date?: string; display_start_time?: string; display_end_time?: string };
        const member = members.find(item => String(item.id) === String(task.assignee_id));
        const assignee = workspace ? (member ? (member.first_name + ' ' + member.last_name).trim() : 'Team member') : '';
        const avatar = member?.avatar_url;
        const date = (display.display_start_date || segment.segment_date)?.slice(0, 10);
        if (!date || !segment.start_time || !segment.end_time) return [];
        return [{ id: `${workspace || 'personal'}-${team}-${task.id}-${index}`, title: task.task_name || 'Untitled task', start: `${date}T${display.display_start_time || segment.start_time}`, end: `${display.display_end_date || date}T${display.display_end_time || segment.end_time}`,
            classNames: [`calendar-task-${priorityKey(task.priority)}`], editable: !workspace && view !== 'dayGridMonth' && !task.completed_at && !!segment.id && !moving, extendedProps: { assignee, avatar, timezone: task.timezone, taskId: task.id, segmentId: segment.id } }];
    })), [filtered, moving, view, workspace, team, members]);
    const unscheduled = filtered.filter(task => !task.segments?.length);
    const workdays = String(settings?.working_days || '').split(',').map(Number).filter(day => day >= 1 && day <= 7).map(day => day % 7);
    const background = useMemo(() => {
        if (!settings || Number(settings.status) !== 1) return [];
        const items: EventInput[] = (settings.holidays || []).filter(h => h.holiday_date).map(h => ({
            start: h.holiday_date!.slice(0, 10), allDay: true, display: 'background', interactive: false, classNames: ['calendar-holiday'],
        }));
        if (settings.start_break_time && settings.end_break_time && workdays.length) {
            items.push({ daysOfWeek: workdays, startTime: settings.start_break_time, endTime: settings.end_break_time, display: 'background', interactive: false, classNames: ['calendar-break'] });
        }
        return items;
    }, [settings]);
    const openCalendarTask = ({ event }: EventClickArg) => {
        if (event.display === 'background' || event.display === 'inverse-background') return;
        const taskId = event.extendedProps.taskId;
        if (typeof taskId !== 'number' && typeof taskId !== 'string') return;
        if (/^[1-9]\d*$/.test(String(taskId))) navigate(path(taskId));
    };
    const moveTask = async (info: any) => {
        const task = tasks.find(item => String(item.id) === String(info.event.extendedProps.taskId));
        const start: Date | null = info.event.start;
        if (workspace || !task || !start || info.event.allDay || !info.event.extendedProps.segmentId) {
            info.revert(); setMoveMessage('Use the week or day view to move this task to a specific time.'); return;
        }
        const clock = (date: Date) => `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
        const normalizeTime = (time?: string) => time?.length === 5 ? `${time}:00` : (time || '').slice(0, 8);
        const expected_segments = (task.segments || []).map(segment => ({ id: segment.id, date: segment.segment_date?.slice(0, 10), start: normalizeTime(segment.start_time), end: normalizeTime(segment.end_time) }));
        setMoving(true); setMoveMessage('Saving schedule…');
        try {
            const response: any = await post(`task/${task.id}/calendar-move`, { segment_id: info.event.extendedProps.segmentId, target_date: toYmd(start), target_time: clock(start), expected_segments });
            if (!response?.success) { info.revert(); setMoveMessage(response?.message || 'Unable to move this task.'); return; }
            setTasks(current => current.map(item => item.id === task.id ? response.data : item));
            setMoveMessage('Schedule updated.');
        } catch { info.revert(); setMoveMessage('Unable to save the schedule. Please try again.'); }
        finally { setMoving(false); }
    };
    const changeView = (next: CalendarView) => { setView(next); if (next !== 'agenda') calendar.current?.getApi().changeView(next); };
    const shiftAgenda = (delta: number) => { const day = new Date(`${anchor}T12:00:00`); day.setDate(day.getDate() + delta); setAnchor(toYmd(day)); };
    const agendaEnd = new Date(`${anchor}T12:00:00`); agendaEnd.setDate(agendaEnd.getDate() + 7);
    const agenda = scheduled.filter(item => item.start.slice(0, 10) >= anchor && item.start.slice(0, 10) < toYmd(agendaEnd)).sort((a, b) => a.start.localeCompare(b.start));
    return <div className="task-calendar">
        {!embedded && <PageHeading title="Calendar" description="See your schedule, working hours and upcoming work in one place." />}
        {workspace && !error && <div className="calendar-toolbar">
            <SelectField aria-label="Calendar assignee" value={assigneeFilter} onChange={event => setPerson(event.target.value)}>
                <option value="">All assignees</option>
                {members.map(member => <option key={member.id} value={member.id}>{member.first_name} {member.last_name}</option>)}
            </SelectField>
        </div>}
        {loading ? <ScreenLoading /> : error ? <LoadError message="Could not load your calendar." retry={load} /> : <>
            <div className="calendar-toolbar">
                <div className="calendar-views" role="group" aria-label="Calendar view">{([['dayGridMonth', 'Month'], ['timeGridWeek', 'Week'], ['timeGridDay', 'Day'], ['agenda', 'Agenda']] as const).map(([key, label]) => <button key={key} type="button" className={view === key ? 'is-active' : ''} aria-pressed={view === key} onClick={() => changeView(key)}>{label}</button>)}</div>
                <input className="form-input" aria-label="Search calendar tasks" placeholder="Search tasks" value={search} onChange={event => setSearch(event.target.value)} />
                <SelectField aria-label="Filter task progress" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All progress</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></SelectField>
                <SelectField aria-label="Filter priority" value={priority} onChange={event => setPriority(event.target.value)}><option value="all">All priorities</option>{Object.entries(PRIORITY_META).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}</SelectField>
            </div>
            {moveMessage && <p className="calendar-note" role="status">{moveMessage}</p>}
            {workspace ? <p className="calendar-note">Team tasks show each assignee’s local time. Open a task to change its schedule.</p> : <div className="calendar-context">
                <p className="calendar-note">{view === 'dayGridMonth' || view === 'agenda' ? 'Open a task for details. Switch to Week or Day to drag tasks to a new time.' : 'Drag a segment to move the entire task, keeping its duration and gaps.'}</p>
                <div className="calendar-legend"><span><i className="calendar-legend-work" /> Working hours</span><span><i className="calendar-legend-break" /> Break</span><span><i className="calendar-legend-holiday" /> Holiday</span></div>
            </div>}
            {!workspace && (!settings || Number(settings.status) !== 1) && <p className="calendar-note">Working hours are not enabled. <Link to="/?panel=hours">Set availability</Link> to see working hours and breaks.</p>}
            <section className="calendar-board" aria-label="Task calendar" hidden={view === 'agenda'}>
                <FullCalendar ref={calendar} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]} initialView={view === 'agenda' ? 'dayGridMonth' : view} firstDay={1} dayMaxEvents={3} eventDisplay="block" height="clamp(480px, 68dvh, 850px)" nowIndicator headerToolbar={{ left: 'title', center: '', right: 'today prev,next' }}
                    events={[...scheduled, ...background]} businessHours={settings && Number(settings.status) === 1 && settings.start_work_time && settings.end_work_time ? { daysOfWeek: workdays, startTime: settings.start_work_time, endTime: settings.end_work_time } : false}
                    eventContent={({ event, timeText, view: calendarView }) => {
                        if (event.display === 'background' || !event.extendedProps.taskId) return null;
                        const { assignee, avatar, timezone } = event.extendedProps;
                        const month = calendarView.type === 'dayGridMonth';
                        return <div className="calendar-event-body" title={[event.title, assignee, timeText, timezone].filter(Boolean).join(' · ')}>
                            {workspace && <div className="calendar-person"><Avatar name={assignee} source={avatar} /><span>{assignee}</span></div>}
                            <strong>{event.title}</strong>
                            {timeText && <small>{timeText}{month && timezone ? ' · ' + timezone : ''}</small>}
                        </div>;
                    }}
                    eventDurationEditable={false} eventDrop={moveTask} eventClick={openCalendarTask} eventDidMount={({ event, el }) => {
                        const id = event.extendedProps.taskId;
                        if (!workspace && event.display !== 'background' && event.display !== 'inverse-background' && /^[1-9]\d*$/.test(String(id))) el.dataset.contextTaskId = String(id);
                    }} datesSet={info => setAnchor(toYmd(info.view.currentStart))} />
            </section>
            {view === 'agenda' && <section className="calendar-board calendar-agenda"><div className="calendar-agenda-nav"><button className="btn btn-outline-secondary" onClick={() => shiftAgenda(-7)}>Previous week</button><strong>{anchor} – {toYmd(new Date(agendaEnd.getTime() - 86400000))}</strong><button className="btn btn-outline-secondary" onClick={() => shiftAgenda(7)}>Next week</button></div>{agenda.length ? agenda.map(event => <Link key={event.id} to={path(event.extendedProps.taskId)}><span>{event.start.slice(0, 10)} · {event.start.slice(11, 16)} – {event.end.slice(11, 16)}</span><strong>{event.title}</strong>{workspace && <div className="calendar-person"><Avatar name={event.extendedProps.assignee} source={event.extendedProps.avatar} />{event.extendedProps.assignee}</div>}</Link>) : <p>No scheduled tasks in this week.</p>}</section>}
            <section className="calendar-unscheduled"><h2>Needs scheduling <span>{unscheduled.length}</span></h2>{unscheduled.length ? <div>{unscheduled.map(task => <Link key={task.id} to={path(task.id)}>{task.task_name || 'Untitled task'} <span>Schedule task →</span></Link>)}</div> : <p>No unscheduled tasks match your filters.</p>}</section>
        </>}
    </div>;
}
