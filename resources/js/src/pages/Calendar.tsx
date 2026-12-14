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
import './calendar.css';

type CalendarView = 'dayGridMonth' | 'timeGridWeek' | 'timeGridDay' | 'agenda';

export default function Calendar() {
    const calendar = useRef<FullCalendar>(null);
    const navigate = useNavigate();
    const [tasks, setTasks] = useState<Task[]>([]);
    const [settings, setSettings] = useState<WorkingSettings | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(false);
    const [view, setView] = useState<CalendarView>('timeGridWeek');
    const [anchor, setAnchor] = useState(toYmd(new Date()));
    const [search, setSearch] = useState('');
    const [status, setStatus] = useState('all');
    const [priority, setPriority] = useState('all');
    const [moveMessage, setMoveMessage] = useState('');
    const [moving, setMoving] = useState(false);
    const userId = localStorage.getItem('user_id');
    const load = useCallback(async (background: boolean | Event = false) => {
        if (!background) setLoading(true); setError(false);
        try {
            const [result, working]: any[] = await Promise.all([get(`getTask/${userId}`), get(`get_slot_setting/${userId}`)]);
            if (!Array.isArray(result?.data) || !working?.success) throw new Error('Unable to load calendar');
            setTasks(result.data); setSettings(working.data || null);
        } catch { setError(true); } finally { setLoading(false); }
    }, [userId]);
    useEffect(() => { load(); window.addEventListener(taskCreatedEvent, load); window.addEventListener('taskorbit:data-changed', load); return () => { window.removeEventListener(taskCreatedEvent, load); window.removeEventListener('taskorbit:data-changed', load); }; }, [load]);
    const filtered = useMemo(() => tasks.filter(task => {
        const progress = taskProgress(task, toYmd(new Date()));
        return (task.task_name || '').toLowerCase().includes(search.toLowerCase()) && (status === 'all' || progress === status) && (priority === 'all' || priorityKey(task.priority) === priority);
    }), [tasks, search, status, priority]);
    const scheduled = useMemo(() => filtered.flatMap(task => (task.segments || []).flatMap((segment, index) => {
        const date = segment.segment_date?.slice(0, 10);
        if (!date || !segment.start_time || !segment.end_time) return [];
        return [{ id: `${task.id}-${index}`, title: task.task_name || 'Untitled task', start: `${date}T${segment.start_time}`, end: `${date}T${segment.end_time}`,
            backgroundColor: PRIORITY_META[priorityKey(task.priority)].color, borderColor: 'transparent', editable: !task.completed_at && !!segment.id && !moving, extendedProps: { taskId: task.id, segmentId: segment.id } }];
    })), [filtered, moving]);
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
        if (/^[1-9]\d*$/.test(String(taskId))) navigate(`/tasks/edit/${taskId}`);
    };
    const moveTask = async (info: any) => {
        const task = tasks.find(item => String(item.id) === String(info.event.extendedProps.taskId));
        const start: Date | null = info.event.start;
        if (!task || !start || info.event.allDay || !info.event.extendedProps.segmentId) {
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
        <PageHeading title="Calendar" description="See your schedule, working hours and upcoming work in one place." />
        {loading ? <ScreenLoading /> : error ? <LoadError message="Could not load your calendar." retry={load} /> : <>
            <div className="calendar-toolbar">
                <div className="calendar-views" role="group" aria-label="Calendar view">{([['dayGridMonth', 'Month'], ['timeGridWeek', 'Week'], ['timeGridDay', 'Day'], ['agenda', 'Agenda']] as const).map(([key, label]) => <button key={key} type="button" className={view === key ? 'is-active' : ''} aria-pressed={view === key} onClick={() => changeView(key)}>{label}</button>)}</div>
                <input className="form-input" aria-label="Search calendar tasks" placeholder="Search tasks" value={search} onChange={event => setSearch(event.target.value)} />
                <SelectField aria-label="Filter task progress" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All progress</option><option value="pending">Pending</option><option value="completed">Completed</option><option value="overdue">Overdue</option></SelectField>
                <SelectField aria-label="Filter priority" value={priority} onChange={event => setPriority(event.target.value)}><option value="all">All priorities</option>{Object.entries(PRIORITY_META).map(([key, item]) => <option value={key} key={key}>{item.label}</option>)}</SelectField>
            </div>
            {moveMessage && <p className="calendar-note" role="status">{moveMessage}</p>}
            <p className="calendar-note">Drag any task segment to move the whole task while preserving its duration and gaps.</p>
            <div className="calendar-legend"><span><i className="calendar-legend-work" /> Working hours</span><span><i className="calendar-legend-break" /> Break</span><span><i className="calendar-legend-holiday" /> Holiday</span></div>
            {(!settings || Number(settings.status) !== 1) && <p className="calendar-note">Working hours are not enabled. <Link to="/?panel=hours">Set availability</Link> to see working hours and breaks.</p>}
            <section className="calendar-board" aria-label="Task calendar" hidden={view === 'agenda'}>
                <FullCalendar ref={calendar} plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]} initialView="timeGridWeek" height="auto" nowIndicator headerToolbar={{ left: 'prev,next today', center: 'title', right: '' }}
                    events={[...scheduled, ...background]} businessHours={settings && Number(settings.status) === 1 && settings.start_work_time && settings.end_work_time ? { daysOfWeek: workdays, startTime: settings.start_work_time, endTime: settings.end_work_time } : false}
                    eventDurationEditable={false} eventDrop={moveTask} eventClick={openCalendarTask} eventDidMount={({ event, el }) => {
                        const id = event.extendedProps.taskId;
                        if (event.display !== 'background' && event.display !== 'inverse-background' && /^[1-9]\d*$/.test(String(id))) el.dataset.contextTaskId = String(id);
                    }} datesSet={info => setAnchor(toYmd(info.view.currentStart))} />
            </section>
            {view === 'agenda' && <section className="calendar-board calendar-agenda"><div className="calendar-agenda-nav"><button className="btn btn-outline-secondary" onClick={() => shiftAgenda(-7)}>Previous week</button><strong>{anchor} – {toYmd(new Date(agendaEnd.getTime() - 86400000))}</strong><button className="btn btn-outline-secondary" onClick={() => shiftAgenda(7)}>Next week</button></div>{agenda.length ? agenda.map(event => <Link key={event.id} to={`/tasks/edit/${event.extendedProps.taskId}`}><span>{event.start.slice(0, 10)} · {event.start.slice(11, 16)} – {event.end.slice(11, 16)}</span><strong>{event.title}</strong></Link>) : <p>No scheduled tasks in this week.</p>}</section>}
            <section className="calendar-unscheduled"><h2>Needs scheduling <span>{unscheduled.length}</span></h2>{unscheduled.length ? <div>{unscheduled.map(task => <Link key={task.id} to={`/tasks/edit/${task.id}`}>{task.task_name || 'Untitled task'} <span>Schedule task →</span></Link>)}</div> : <p>No unscheduled tasks match your filters.</p>}</section>
        </>}
    </div>;
}
