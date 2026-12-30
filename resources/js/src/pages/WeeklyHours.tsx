import { useRealtimeForm } from '../components/Workspace';
import DateField, { nonWorkingDate, enhanceDateInputs } from '../components/DateField';
import { useEffect, useState, type FormEvent } from 'react';
import { get } from './api/ApiCalls';
import SelectField from '../components/SelectField';
import './weekly-hours.css';

type Day = { day: number; start: string | null; end: string | null; break_start: string | null; break_end: string | null };
type UnavailablePeriod = { date: string; start: string | null; end: string | null };
type UnavailableSource = UnavailablePeriod & { sources: string[] };
type Settings = Record<string, unknown> & { weekly_hours?: Day[]; unavailable_periods?: UnavailablePeriod[]; working_days?: number[]; start_work_time?: string; end_work_time?: string; start_break_time?: string; end_break_time?: string };
type Effective = { settings: Settings; sources?: Record<string, string>; unavailable_period_sources?: UnavailableSource[]; resolved_timezone?: string };
type Response = { success: boolean; data?: Effective & { effective?: Effective }; message?: string };
type Props = { title: string; path: string; effectivePath?: string; policySettings?: boolean; canManage: boolean; busy: boolean; save: (path: string, data: Record<string, unknown>) => Promise<boolean> };
const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const timezoneNames: string[] = typeof (Intl as any).supportedValuesOf === 'function' ? (Intl as any).supportedValuesOf('timeZone') : [];
let serverTimezoneNames: string[] | null = null;
const blank = (day: number): Day => ({ day, start: null, end: null, break_start: null, break_end: null });
function daysFrom(settings: Settings): Day[] {
    if (settings.weekly_hours) return names.map((_, i) => ({ ...blank(i + 1), ...settings.weekly_hours?.find(item => item.day === i + 1) }));
    return names.map((_, i) => settings.working_days?.includes(i + 1) ? { day: i + 1, start: (settings.start_work_time || '09:00').slice(0, 5), end: (settings.end_work_time || '18:00').slice(0, 5), break_start: settings.start_break_time?.slice(0, 5) || null, break_end: settings.end_break_time?.slice(0, 5) || null } : blank(i + 1));
}

export default function WeeklyHours({ title, path, effectivePath, policySettings = false, canManage, busy, save }: Props) {
    const [own, setOwn] = useState<Settings | null>(null);
    const [days, setDays] = useState<Day[]>([]);
    const [override, setOverride] = useState(false);
    const [holidayOverride, setHolidayOverride] = useState(false);
    const [unavailable, setUnavailable] = useState<UnavailablePeriod[]>([]);
    const [effectiveUnavailable, setEffectiveUnavailable] = useState<UnavailableSource[]>([]);
    const [effectiveTimezone, setEffectiveTimezone] = useState('');
    const [policySources, setPolicySources] = useState<Record<string, string>>({});
    const [timezoneOverride, setTimezoneOverride] = useState('');
    const [availableTimezones, setAvailableTimezones] = useState<string[]>(serverTimezoneNames || timezoneNames);
    const [error, setError] = useState('');
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        let active = true;
        if (canManage && !serverTimezoneNames) void (get('workspaces/timezones') as Promise<{ success: boolean; data?: string[] } | undefined>).then(result => {
            if (result?.success && Array.isArray(result.data) && result.data.length && result.data.every(zone => typeof zone === 'string')) {
                serverTimezoneNames = result.data;
                if (active) setAvailableTimezones(result.data);
            }
        });
        return () => { active = false; };
    }, [canManage]);
    const live = useRealtimeForm(() => setRevision(value => value + 1), `${path}:${effectivePath || ''}:${canManage}`);
    useEffect(() => { setOwn(null); }, [path, effectivePath, canManage]);
    useEffect(() => {
        let active = true;
        Promise.all([get(path) as Promise<Response | undefined>, effectivePath ? get(effectivePath) as Promise<Response | undefined> : Promise.resolve(undefined)]).then(([result, inherited]) => {
            if (!active) return;
            if (!result?.success || !result.data || (effectivePath && !inherited?.success)) { setError('Unable to load working hours.'); return; }
            const settings = result.data.settings;
            const details = result.data.effective || inherited?.data || result.data;
            const effective = details.settings || settings;
            setOwn(settings); setDays(daysFrom(canManage && settings.weekly_hours ? settings : effective)); setOverride(Boolean(settings.weekly_hours)); setHolidayOverride(Array.isArray(settings.holidays)); setUnavailable(settings.unavailable_periods || []); setEffectiveUnavailable(details.unavailable_period_sources || []); setPolicySources(details.sources || {}); setEffectiveTimezone(String(result.data.resolved_timezone || inherited?.data?.resolved_timezone || effective.timezone || '')); setTimezoneOverride(String(settings.timezone || '')); setError('');
        });
        return () => { active = false; };
    }, [path, effectivePath, revision, canManage]);
    const change = (index: number, update: Partial<Day>) => setDays(previous => previous.map((day, i) => i === index ? { ...day, ...update } : day));
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (!own) return;
        const settings: Settings = { ...own };
        if (override) settings.weekly_hours = days; else delete settings.weekly_hours;
        if (unavailable.length) settings.unavailable_periods = unavailable; else delete settings.unavailable_periods;
        const form = new FormData(event.currentTarget as HTMLFormElement);
        if (timezoneOverride) settings.timezone = timezoneOverride; else delete settings.timezone;
        if (policySettings) {
            if (holidayOverride) settings.holidays = String(form.get('holidays') || '').split(',').map(value => value.trim()).filter(Boolean); else delete settings.holidays;
        }
        if (await save(path, { settings })) { live.markSaved(); setRevision(value => value + 1); }
    };
    return <section className="weekly-panel"><div className="weekly-heading"><div><h3>{title}</h3><p>{!canManage ? 'Your effective schedule, including any individual overrides' : override ? 'Custom weekly hours' : 'Using inherited working hours'}</p></div>{canManage && <button type="button" className={`weekly-switch ${override ? 'is-on' : ''}`} role="switch" aria-checked={override} disabled={busy || !own} onClick={() => { live.markDirty(); setOverride(!override); }}><span /> {override ? 'Custom' : 'Inherit'}</button>}</div>
        {live.notice}{error ? <p role="alert">{error}</p> : !own ? <p role="status">Loading working hours…</p> : <form onSubmit={submit} onChangeCapture={live.markDirty} onClickCapture={canManage ? live.markDirty : undefined}>
            <div className="weekly-toolbar"><p>{canManage ? 'Set daily hours and optional breaks.' : 'These are your available days and hours for this team. Contact your team lead to request changes.'}</p>{canManage && override && <button type="button" className="btn btn-outline-secondary" onClick={() => { const template = days.find(day => day.start); if (template) setDays(days.map(day => day.start ? { ...template, day: day.day } : day)); }}>Apply first working day to all</button>}</div>
            <div className="weekly-days">
                <div className="weekly-columns" aria-hidden="true">
                    <span>Working day</span><span>Start</span><span>End</span><span>Break from</span><span>Break to</span>
                </div>
                {days.map((day, i) => <div className={`weekly-day ${day.start ? '' : 'is-off'}`} key={day.day}><div className="weekly-day-name"><button type="button" className={`weekly-toggle ${day.start ? 'is-on' : ''}`} role="switch" aria-label={`${names[i]} working day`} aria-checked={Boolean(day.start)} disabled={!canManage || !override || busy} onClick={() => change(i, day.start ? blank(day.day) : { start: '09:00', end: '18:00', break_start: null, break_end: null })}><span /></button><strong>{names[i]}</strong></div>{day.start ? <div className="weekly-inputs"><label><span>Start</span><input aria-label={`${names[i]} Start`} type="time" value={day.start} required disabled={!canManage || !override || busy} onChange={event => change(i, { start: event.target.value })} /></label><label><span>End</span><input aria-label={`${names[i]} End`} type="time" value={day.end || ''} required disabled={!canManage || !override || busy} onChange={event => change(i, { end: event.target.value })} /></label><label><span>Break from</span><input aria-label={`${names[i]} Break from`} type="time" value={day.break_start || ''} disabled={!canManage || !override || busy} onChange={event => change(i, { break_start: event.target.value || null })} /></label><label><span>Break to</span><input aria-label={`${names[i]} Break to`} type="time" value={day.break_end || ''} disabled={!canManage || !override || busy} onChange={event => change(i, { break_end: event.target.value || null })} /></label></div> : <span className="weekly-off-label">Unavailable</span>}</div>)}</div>
            {canManage && <div className="weekly-extra"><strong>Unavailable dates and times</strong><p>Leave both times blank for a full day off. These exceptions add to inherited unavailable periods.</p>{unavailable.map((period, index) => <div className="weekly-exception" key={index}><label>Date<DateField className="form-input"  required value={period.date} disabled={busy} onChange={event => setUnavailable(items => items.map((item, i) => i === index ? { ...item, date: event.target.value } : item))} /></label><label>From<input className="form-input" type="time" value={period.start || ''} disabled={busy} onChange={event => setUnavailable(items => items.map((item, i) => i === index ? { ...item, start: event.target.value || null } : item))} /></label><label>To<input className="form-input" type="time" value={period.end || ''} disabled={busy} onChange={event => setUnavailable(items => items.map((item, i) => i === index ? { ...item, end: event.target.value || null } : item))} /></label><button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => setUnavailable(items => items.filter((_, i) => i !== index))}>Remove</button></div>)}<button type="button" className="btn btn-outline-secondary" disabled={busy || unavailable.length >= 100} onClick={() => setUnavailable(items => [...items, { date: '', start: null, end: null }])}>Add exception</button></div>}
            {Object.keys(policySources).length > 0 && <details className="weekly-effective"><summary>Where these settings come from</summary><ul>{Object.entries(policySources).map(([key, source]) => <li key={key}><span>{({ weekly_hours: 'Weekly hours', working_days: 'Working days', start_work_time: 'Start time', end_work_time: 'End time', start_break_time: 'Break start', end_break_time: 'Break end', timezone: 'Timezone', holidays: 'Holidays', unavailable_periods: 'Unavailable periods' } as Record<string, string>)[key] || key.replace(/_/g, ' ')}</span><small>{source === 'mixed' ? 'Combined settings' : source === 'member' ? 'Individual' : source.charAt(0).toUpperCase() + source.slice(1)}</small></li>)}</ul></details>}
            {effectiveUnavailable.length > 0 && <details className="weekly-effective"><summary>{effectiveUnavailable.length} saved effective {effectiveUnavailable.length === 1 ? 'exception' : 'exceptions'}</summary><ul>{effectiveUnavailable.map((period, index) => <li key={`${period.date}-${period.start}-${index}`}><span>{period.date} · {period.start && period.end ? `${period.start}–${period.end}` : 'All day'}</span><small>{period.sources.join(' + ')}</small></li>)}</ul></details>}
            {canManage && <div className="weekly-extra weekly-policy">
                <div><label htmlFor="weekly-timezone">Timezone override</label><SelectField id="weekly-timezone" aria-label="Timezone override" value={timezoneOverride} onChange={event => setTimezoneOverride(event.target.value)} disabled={busy}><option value="">Use inherited timezone</option>{Array.from(new Set(['UTC', ...availableTimezones, effectiveTimezone, timezoneOverride].filter(Boolean))).sort().map(zone => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}</SelectField><p>{effectiveTimezone ? `Saved effective timezone: ${effectiveTimezone}.` : 'Choose inherited timezone to use the parent setting.'}</p></div>
                {policySettings && <div><button type="button" className={`weekly-switch ${holidayOverride ? 'is-on' : ''}`} role="switch" aria-checked={holidayOverride} onClick={() => setHolidayOverride(!holidayOverride)}><span /> Override holidays</button>{holidayOverride && <label>Holiday dates (YYYY-MM-DD, comma separated)<input name="holidays" className="form-input mt-1 w-full" defaultValue={Array.isArray(own.holidays) ? own.holidays.join(', ') : ''} /></label>}</div>}
            </div>}
            {canManage && <div className="weekly-actions"><p>{override ? 'These hours replace the inherited weekly schedule.' : 'Turn on Custom to set hours at this level.'}</p><button className="btn btn-primary" disabled={busy}>Save working hours</button></div>}
        </form>}
    </section>;
}
