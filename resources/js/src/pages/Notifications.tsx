import { Avatar } from '../components/AccountPhoto';
import { useRealtimeForm } from '../components/Workspace';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { createPortal } from 'react-dom';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import { Bell, Check, ArrowUpRight, Settings2, ArrowLeft, RefreshCw, CheckCheck, Wifi, WifiOff, Volume2, Clock3, CalendarClock, Inbox } from '../components/Icons';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { get, post } from './api/ApiCalls';
import SelectField from '../components/SelectField';
import '../components/task-workflow.css';
import './notifications.css';

type Notice = { id: number; title: string; created_at: string; read_at: string | null; data: { link: string; action: string; actor_name?: string; actor_avatar?: string | null; workspace_id?: number; member_id?: number; changes?: Record<string, unknown> } };
/** Mark only genuinely displayed rows, not every item fetched for pagination. */
function ViewedNotice({ children, unread, onSeen }: { children: React.ReactNode; unread: boolean; onSeen: () => void }) {
    const element = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!unread || !element.current || typeof IntersectionObserver === 'undefined') return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const observer = new IntersectionObserver(entries => {
            clearTimeout(timer);
            if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.6) && document.visibilityState !== 'hidden') {
                timer = setTimeout(onSeen, 800);
            }
        }, { threshold: 0.6 });
        observer.observe(element.current);
        return () => { clearTimeout(timer); observer.disconnect(); };
    }, [unread, onSeen]);
    return <article ref={element} className={'notification-item ' + (unread ? 'is-unread' : '')}>{children}</article>;
}

let notificationAudio: AudioContext | null = null;
const audioContext = () => notificationAudio ?? (notificationAudio = new AudioContext());
async function playNotificationSound(): Promise<boolean> {
    try {
        const context = audioContext();
        await context.resume();
        if (context.state !== 'running') return false;
        const tone = context.createOscillator(); const volume = context.createGain();
        tone.type = 'sine'; tone.frequency.setValueAtTime(660, context.currentTime); tone.frequency.exponentialRampToValueAtTime(880, context.currentTime + .14);
        volume.gain.setValueAtTime(.0001, context.currentTime); volume.gain.exponentialRampToValueAtTime(.055, context.currentTime + .025); volume.gain.exponentialRampToValueAtTime(.0001, context.currentTime + .28);
        tone.connect(volume); volume.connect(context.destination); tone.start(); tone.stop(context.currentTime + .3);
        tone.onended = () => { tone.disconnect(); volume.disconnect(); };
        return true;
    } catch { return false; }
}
type WorkspaceOption = { id: number; name: string; status: string };
type SoundMode = 'all' | 'popup' | 'off';
const soundPreferenceKey = () => `taskorbit:notification-sound:${localStorage.getItem('user_id') || 'browser'}`;
const savedSoundMode = (): SoundMode => {
    const value = localStorage.getItem(soundPreferenceKey());
    return value === 'popup' || value === 'off' ? value : 'all';
};
const announceChange = () => {
    window.dispatchEvent(new Event('taskorbit:notifications-changed'));
    if ('BroadcastChannel' in window) { const channel = new BroadcastChannel('taskorbit-updates'); channel.postMessage('notifications'); channel.close(); }
};
const actionLabel = (value: string) => ({ task_assigned: 'New assignment', task_reassigned: 'Assignment changed', task_schedule_updated: 'Schedule changed', review_assigned: 'Review assigned', workflow_transitioned: 'Workflow update', review_started: 'Review started', task_due_today: 'Due today', task_overdue: 'Overdue', task_due_soon: 'Deadline approaching', task_end_soon: 'Scheduled work ending', workspace_invited: 'Workspace invitation', invitation_accepted: 'Invitation accepted', invitation_declined: 'Invitation declined', membership_requested: 'Join request', membership_approved: 'Access approved', membership_revoked: 'Access removed', member_role_changed: 'Role updated' }[value] || value.replace(/_/g, ' '));
function timeLabel(value: string) {
    const date = new Date(value); const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (!Number.isFinite(minutes)) return '';
    if (minutes < 1) return 'Just now'; if (minutes < 60) return `${minutes}m ago`; if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function NotificationBell() {
    const navigate = useNavigate(); const location = useLocation();
    const trigger = useRef<HTMLButtonElement>(null);
    const [items, setItems] = useState<Notice[]>([]); const [count, setCount] = useState(0);
    const [unread, setUnread] = useState(false); const [page, setPage] = useState(1); const [lastPage, setLastPage] = useState(1);
    const [view, setView] = useState<'activity' | 'settings'>('activity');
    const [workspace, setWorkspace] = useState(''); const [workspaces, setWorkspaces] = useState<WorkspaceOption[] | null>(null);
    const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState<number | null>(null);
    const [connection, setConnection] = useState('offline');
    const [arrival, setArrival] = useState<Notice | null>(null);
    useEffect(() => {
        if (!arrival) return;
        const timeout = window.setTimeout(() => setArrival(null), 7000);
        return () => window.clearTimeout(timeout);
    }, [arrival]);
    const newestNoticeId = useRef<number | null>(null);
    useEffect(() => {
        const unlock = () => { try { void audioContext().resume().catch(() => {}); } catch { /* Audio may be unavailable. */ } };
        window.addEventListener('pointerdown', unlock, { once: true });
        window.addEventListener('keydown', unlock, { once: true });
        return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
    }, []);
    const sequence = useRef(0); const pending = useRef(false);
    const markingSeen = useRef(new Set<number>());
    const keepUnread = useRef(new Set<number>());
    const load = useCallback(async () => {
        const request = ++sequence.current; pending.current = true; setLoading(true); setError('');
        try { const result: any = await get(`notifications?page=${page}${unread ? '&unread=1' : ''}`);
            if (request !== sequence.current) return;
            if (!result?.success || !Array.isArray(result.data?.items)) throw new Error();
            const nextCount = Number(result.data.unread_count) || 0;
            if (page === 1) {
                const newest = result.data.items[0] as Notice | undefined;
                const fresh = newest && !newest.read_at && (newestNoticeId.current === null ? Date.now() - new Date(newest.created_at).getTime() < 10000 : newest.id > newestNoticeId.current);
                const newlySeen = newest && !newest.read_at && newestNoticeId.current !== null && newest.id > newestNoticeId.current;
                const soundMode = savedSoundMode();
                if (((newlySeen || fresh) && soundMode === 'all') || (fresh && soundMode === 'popup')) void playNotificationSound();
                if (fresh) setArrival(newest);
                if (newest) newestNoticeId.current = Math.max(newest.id, newestNoticeId.current ?? 0);
            }
            setItems(result.data.items); setCount(nextCount); setLastPage(result.data.last_page);
            if (page > result.data.last_page) setPage(Math.max(1, result.data.last_page));
        } catch { if (request === sequence.current) setError('Could not load updates. Try again.'); }
        finally { if (request === sequence.current) { pending.current = false; setLoading(false); } }
    }, [page, unread]);
    useEffect(() => { void load(); return () => { sequence.current++; pending.current = false; }; }, [load]);
    useEffect(() => {
        let timer: ReturnType<typeof setTimeout>;
        const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { if (document.visibilityState !== 'hidden') void load(); }, 180); };
        const live = (event: Event) => setConnection((event as CustomEvent).detail || 'offline');
        const fallback = setInterval(() => { if (connection !== 'connected' && !pending.current && document.visibilityState !== 'hidden') void load(); }, 30000);
        const crossTab = 'BroadcastChannel' in window ? new BroadcastChannel('taskorbit-updates') : null;
        if (crossTab) crossTab.onmessage = refresh;
        window.addEventListener('taskorbit:notifications-changed', refresh); window.addEventListener('taskorbit:data-changed', refresh); window.addEventListener('taskorbit:realtime-state', live);
        return () => { clearTimeout(timer); clearInterval(fallback); crossTab?.close(); window.removeEventListener('taskorbit:notifications-changed', refresh); window.removeEventListener('taskorbit:data-changed', refresh); window.removeEventListener('taskorbit:realtime-state', live); };
    }, [load, connection]);
    useEffect(() => {
        const open = (event: Event) => { const detail = (event as CustomEvent).detail; if (trigger.current?.getAttribute('aria-expanded') !== 'true') trigger.current?.click(); setView(detail?.view === 'settings' ? 'settings' : 'activity'); if (detail?.workspace) setWorkspace(String(detail.workspace)); };
        window.addEventListener('taskorbit:notifications-open', open);
        if (new URLSearchParams(location.search).get('notifications') === 'open') { open(new Event('open')); const params = new URLSearchParams(location.search); params.delete('notifications'); navigate({ pathname: location.pathname, search: params.toString() }, { replace: true }); }
        return () => window.removeEventListener('taskorbit:notifications-open', open);
    }, [location.pathname, location.search, navigate]);
    useEffect(() => {
        if (view !== 'settings') return; let active = true; setWorkspaces(null);
        void get('workspaces').then((result: any) => { if (!active) return; if (!result?.success || !Array.isArray(result.data)) { setError('Could not load workspace settings.'); setWorkspaces([]); return; } const available = result.data.filter((item: WorkspaceOption) => item.status === 'active'); setWorkspaces(available); setWorkspace(value => available.some((item: WorkspaceOption) => String(item.id) === value) ? value : String(available[0]?.id || '')); });
        return () => { active = false; };
    }, [view]);
    const markSeen = async (item: Notice) => {
        if (item.read_at || markingSeen.current.has(item.id) || keepUnread.current.has(item.id)) return;
        markingSeen.current.add(item.id);
        try {
            const result: any = await post(`notifications/${item.id}/read`, { read: true });
            if (!result?.success) throw new Error();
            // Invalidate any older fetch so it cannot restore the previous unread count.
            sequence.current++; pending.current = false; setLoading(false);
            setItems(current => current.map(row => row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row));
            announceChange();
        } catch { setError('Could not mark a viewed update as read. Refresh to try again.'); }
        finally { markingSeen.current.delete(item.id); }
    };
    const read = async (item: Notice, open: boolean, close: () => void) => {
        if (busy !== null || markingSeen.current.has(item.id)) return; setBusy(item.id); setError('');
        try { const result: any = await post(`notifications/${item.id}/read`, { read: open || !item.read_at });
            if (!result?.success) { setError(result?.message || 'This update is no longer accessible.'); return; }
            if (!open && item.read_at) keepUnread.current.add(item.id);
            announceChange(); if (open) { close(); navigate(item.data.link); }
        } catch { setError('Could not update this notification. Try again.'); } finally { setBusy(null); }
    };
    const decideJoinRequest = async (item: Notice, action: 'approve' | 'revoke') => {
        if (busy !== null || !item.data.workspace_id || !item.data.member_id) return;
        setBusy(item.id); setError('');
        try {
            const result: any = await post(`workspaces/${item.data.workspace_id}/members/${item.data.member_id}`, { action });
            if (!result?.success) { setError(result?.message || 'Unable to update this request.'); return; }
            setArrival(null); announceChange(); window.dispatchEvent(new Event('taskorbit:data-changed')); void load();
        } catch { setError('Unable to update this request.'); }
        finally { setBusy(null); }
    };
    const respondInvitation = async (item: Notice, action: 'accept' | 'decline') => {
        if (busy !== null) return;
        setBusy(item.id); setError('');
        try {
            const result: any = await post(`notifications/${item.id}/invitation`, { action });
            if (!result?.success) { setError(result?.message || 'Unable to respond to this invitation.'); return; }
            setArrival(null); announceChange(); window.dispatchEvent(new Event('taskorbit:data-changed')); void load();
        } catch { setError('Unable to respond to this invitation.'); }
        finally { setBusy(null); }
    };
    return <Popover className="notification-anchor">{({ close }) => <>
        {arrival && createPortal(<aside className="notification-arrival" role="status"><span className="notification-arrival-avatar">{arrival.data.actor_avatar ? <Avatar name={arrival.data.actor_name || ''} source={arrival.data.actor_avatar} /> : arrival.data.actor_name ? arrival.data.actor_name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') : <Bell size={17} />}</span><div><strong>{actionLabel(arrival.data.action)}</strong><p>{arrival.title}</p>{arrival.data.action === 'membership_requested' ? <div className="notification-arrival-actions"><button type="button" onClick={() => void decideJoinRequest(arrival, 'approve')} disabled={busy !== null}>Approve</button><button type="button" onClick={() => void decideJoinRequest(arrival, 'revoke')} disabled={busy !== null}>Decline</button></div> : arrival.data.action === 'workspace_invited' ? <div className="notification-arrival-actions"><button type="button" onClick={() => void respondInvitation(arrival, 'accept')} disabled={busy !== null}>Accept</button><button type="button" onClick={() => void respondInvitation(arrival, 'decline')} disabled={busy !== null}>Decline</button></div> : <button type="button" onClick={() => { setArrival(null); trigger.current?.click(); }}>View notification <ArrowUpRight size={13} /></button>}</div><button type="button" className="notification-arrival-close" aria-label="Dismiss notification" onClick={() => setArrival(null)}>×</button></aside>, document.body)}

        <PopoverButton ref={trigger} className="orbit-icon-button notification-bell" aria-label={`Notifications${count ? `, ${count} unread` : ''}`} onClick={() => { keepUnread.current.clear(); setView('activity'); void load(); }}>
            <Bell size={19} strokeWidth={1.7} />{count > 0 && <span className={'notification-badge ' + (count > 99 ? 'is-wide' : '')}><span className="notification-ping" aria-hidden="true" /><b>{count > 99 ? '99+' : count}</b></span>}
        </PopoverButton>
        <PopoverPanel portal anchor="bottom end" transition className="notification-popover" aria-label="Notifications">
            <header className="notification-popover-heading"><div><span className="notification-eyebrow">YOUR WORKSPACE UPDATES</span><h2>{view === 'settings' ? 'Notification settings' : 'Notifications'}{view === 'activity' && <small>{count} unread</small>}</h2></div><button type="button" className="orbit-icon-button" aria-label={view === 'settings' ? 'Back to notifications' : 'Notification settings'} onClick={() => { setError(''); setView(value => value === 'settings' ? 'activity' : 'settings'); }}>{view === 'settings' ? <ArrowLeft size={18} /> : <Settings2 size={18} />}</button></header>
            {view === 'activity' && <div className="notification-popover-toolbar"><div role="group" aria-label="Notification filter"><button className={!unread ? 'is-active' : ''} onClick={() => { setUnread(false); setPage(1); }}>All updates</button><button className={unread ? 'is-active' : ''} onClick={() => { setUnread(true); setPage(1); }}>Unread</button></div><button className="orbit-icon-button" aria-label="Refresh notifications" disabled={loading} onClick={() => void load()}><RefreshCw size={15} className={loading ? 'is-spinning' : ''} /></button></div>}
            {error && <p className="notification-inline-error" role="alert">{error}</p>}
            <OverlayScrollbarsComponent className="notification-scroll" options={{ scrollbars: { theme: 'os-theme-light', autoHide: 'leave' } }} defer>
            {view === 'settings' ? <div className="notification-settings-body"><p className="notification-hint">Manage sound, delivery, deadlines and reminders on the full settings page.</p>{!workspaces ? <p role="status">Loading workspaces…</p> : !workspaces.length ? <div className="notification-empty"><Settings2 size={25} /><h3>No workspace yet</h3><p>Join or create a workspace to set notification preferences.</p><button className="btn btn-primary" onClick={() => { close(); navigate('/workspaces'); }}>Open workspaces</button></div> : <><label>Workspace<SelectField aria-label="Notification settings workspace" value={workspace} onChange={event => setWorkspace(event.target.value)}>{workspaces.map(item => <option value={String(item.id)} key={item.id}>{item.name}</option>)}</SelectField></label><button type="button" className="btn btn-primary notification-open-settings" onClick={() => { close(); navigate(`/workspaces?section=notifications&workspace=${workspace}`); }}>Open all notification settings <ArrowUpRight size={14} /></button></>}</div> : loading && !items.length ? <div className="notification-empty" role="status"><RefreshCw size={22} className="is-spinning" /><p>Loading updates…</p></div> : !items.length ? <div className="notification-empty"><CheckCheck size={29} /><h3>{unread ? 'You are all caught up' : 'Your updates will appear here'}</h3><p>Assignments, review decisions and schedule changes stay together.</p></div> : <div className="notification-list" aria-busy={loading}>{items.map(item => <ViewedNotice unread={!item.read_at} onSeen={() => void markSeen(item)} key={item.id}><span className="notification-item-icon">{item.data.actor_avatar ? <Avatar name={item.data.actor_name || ''} source={item.data.actor_avatar} /> : item.data.actor_name ? item.data.actor_name.split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join('') : <Bell size={16} />}</span><button className="notification-open" disabled={busy !== null} onClick={() => void read(item, true, close)} aria-label={`Open notification: ${item.title}`}><span className="notification-action-label">{actionLabel(item.data.action)}</span><strong>{item.title.includes(': ') ? item.title.slice(item.title.indexOf(': ') + 2) : item.title}</strong><time dateTime={item.created_at} title={new Date(item.created_at).toLocaleString()}>{timeLabel(item.created_at)} <ArrowUpRight size={11} /></time></button>{item.data.action === 'membership_requested' && <div className="notification-invite-actions"><button type="button" disabled={busy !== null} onClick={() => void decideJoinRequest(item, 'approve')}>Approve</button><button type="button" disabled={busy !== null} onClick={() => void decideJoinRequest(item, 'revoke')}>Decline</button></div>}{item.data.action === 'workspace_invited' && <div className="notification-invite-actions"><button type="button" disabled={busy !== null} onClick={() => void respondInvitation(item, 'accept')}>Accept</button><button type="button" disabled={busy !== null} onClick={() => void respondInvitation(item, 'decline')}>Decline</button></div>}<button type="button" className="notification-read-button" disabled={busy !== null} onClick={() => void read(item, false, close)} aria-label={item.read_at ? `Mark unread: ${item.title}` : `Mark read: ${item.title}`} title={item.read_at ? 'Mark unread' : 'Mark read'}>{item.read_at ? <span className="notification-unread-dot" /> : <Check size={15} />}</button></ViewedNotice>)}</div>}
            </OverlayScrollbarsComponent>
            <footer className="notification-popover-footer"><span className="notification-connection">{connection === 'connected' ? <Wifi size={12} /> : <WifiOff size={12} />}{connection === 'connected' ? 'Live updates' : 'Periodic updates'}</span>{view === 'activity' && lastPage > 1 && <div><button aria-label="Previous notifications" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button><span>{page}/{lastPage}</span><button aria-label="Next notifications" disabled={loading || page >= lastPage} onClick={() => setPage(value => value + 1)}>Next</button></div>}<span>Only updates you can access</span></footer>
        </PopoverPanel>
    </>}</Popover>;
}

/** Preserve old bookmarks while keeping the inbox in the header dropdown. */
export default function Notifications() { return <Navigate to="/?notifications=open" replace />; }

export function NotificationPreferences({ workspace }: { workspace: number }) {
    const [soundMode, setSoundMode] = useState<SoundMode>(savedSoundMode);
    const [data, setData] = useState<{ in_app: boolean; email: boolean; categories: Record<string, boolean | number | string | null>; reminders_active: boolean } | null>(null);
    const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [soundNotice, setSoundNotice] = useState(''); const [busy, setBusy] = useState(false);
    const path = `workspaces/${workspace}/notification-preferences`;
    const [revision, setRevision] = useState(0);
    const live = useRealtimeForm(() => setRevision(value => value + 1), path, true);
    useEffect(() => { let active = true; setData(null); void get(path).then((result: any) => { if (!active) return; if (result?.success) setData(result.data); else setError('Unable to load notification preferences.'); }); return () => { active = false; }; }, [path, revision]);
    const save = async () => { if (!data || busy) return; setBusy(true); setError(''); setNotice(''); try { const result: any = await post(path, { in_app: data.in_app, email: data.email, categories: data.categories }); if (!result?.success) { setError(result?.message || 'Unable to save preferences.'); return; } setData(result.data); live.markSaved(); setNotice('Notification preferences saved.'); } catch { setError('Unable to save preferences.'); } finally { setBusy(false); } };
    return <section className="notification-preferences" onChangeCapture={event => { if (!(event.target as HTMLElement).closest('[data-browser-sound]')) live.markDirty(); }} onClickCapture={event => { if (!(event.target as HTMLElement).closest('[data-browser-sound]')) live.markDirty(); }}>{live.notice}{error && <p className="qa-message is-error" role="alert">{error}</p>}{notice && <p className="qa-message is-success" role="status">{notice}</p>}{!data ? <p role="status">Loading preferences…</p> : <>
        <div className="notification-preference-grid">
            <section className="notification-preference-group">
                <h3><Inbox size={15} />Delivery channels</h3>
                {([['in_app', 'In-app inbox'], ['email', 'Email updates']] as const).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={data[key]} className="weekly-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, [key]: !value[key] } : value)}><span /></button></div>)}
            </section>
            <section className="notification-preference-group" data-browser-sound>
                <h3><Volume2 size={15} />Notification sound</h3>
                <div className="notification-sound-controls">
                    <label>Play sound for<SelectField aria-label="Notification sound preference" value={soundMode} onChange={event => { const mode = event.target.value as SoundMode; localStorage.setItem(soundPreferenceKey(), mode); setSoundMode(mode); }}><option value="all">All new notifications</option><option value="popup">Only popup alerts</option><option value="off">No sound</option></SelectField></label>
                    <button type="button" className="btn btn-outline-secondary" onClick={() => void playNotificationSound().then(played => setSoundNotice(played ? "Sound played. Check your device volume if you did not hear it." : "Browser audio is unavailable. Interact with the page and try again."))}>Play test sound</button>
                </div>
                {soundNotice && <p className="notification-hint" role="status">{soundNotice}</p>}
                <p className="notification-hint">Applies in this browser after you interact with the page. Sounds can play without a popup.</p>
            </section>
            <section className="notification-preference-group">
                <h3><Bell size={15} />What you receive</h3>
                {Object.entries({ assignment: 'Assignments and reassignments', updates: 'Task details, schedules and completion', workflow: 'QA handovers and review decisions', deadlines: 'Deadline changes and reminders' }).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={Boolean(data.categories[key])} className="weekly-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, categories: { ...value.categories, [key]: !Boolean(value.categories[key]) } } : value)}><span /></button></div>)}
            </section>
            <section className="notification-preference-group">
                <h3><CalendarClock size={15} />Deadline alerts</h3>
                <div className="notification-channels" aria-hidden="true"><span>Event</span><span>In app</span><span>Email</span></div>
                {([['deadline_upcoming', 'Approaching deadline'], ['deadline_expired', 'Expired deadline'], ['task_end', 'Task end approaching']] as const).map(([event, title]) => (
                    <div key={event} className="notification-preference-row notification-channels">
                        <strong>{title}</strong>
                        {(['in_app', 'email'] as const).map(channel => {
                            const key = `${event}_${channel}`;
                            return <button key={key} type="button" role="switch" aria-label={`${title} · ${channel === 'email' ? 'email' : 'in app'}`} aria-checked={Boolean(data.categories[key] ?? true)}
                                className="weekly-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, categories: { ...value.categories, [key]: !Boolean(value.categories[key] ?? true) } } : value)}><span /></button>;
                        })}
                    </div>
                ))}
            </section>
            <section className="notification-preference-group notification-timing">
                <h3><Clock3 size={15} />Reminder timing</h3>
                <label>Before task deadline<SelectField aria-label="Reminder lead time" value={String(data.categories.reminder_minutes ?? 60)} onChange={event => setData(value => value ? { ...value, categories: { ...value.categories, reminder_minutes: Number(event.target.value) } } : value)}><option value="0">At deadline</option><option value="15">15 minutes before</option><option value="30">30 minutes before</option><option value="60">1 hour before</option><option value="180">3 hours before</option><option value="1440">1 day before</option></SelectField></label>
                <label>Or at a specific time on the due date<input className="form-input" type="time" value={String(data.categories.reminder_time ?? '')} onChange={event => setData(value => value ? { ...value, categories: { ...value.categories, reminder_time: event.target.value } } : value)} /></label>
                <p className="notification-hint">A specific time replaces the lead-time reminder. Times use the task assignee’s timezone.</p>
            </section>
        </div>
        {!data.reminders_active && <p className="notification-scheduler-status" role="status">Timed reminders paused · background scheduler is offline. Preferences can still be saved.</p>}<button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save preferences'}</button></>}</section>;
}
