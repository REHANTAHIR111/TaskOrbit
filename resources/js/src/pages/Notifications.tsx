import { useRealtimeForm } from '../components/Workspace';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import { Bell, Check, ArrowUpRight, Settings2, ArrowLeft, RefreshCw, CheckCheck, Wifi, WifiOff } from 'lucide-react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { get, post } from './api/ApiCalls';
import SelectField from '../components/SelectField';
import '../components/task-workflow.css';
import './notifications.css';

type Notice = { id: number; title: string; created_at: string; read_at: string | null; data: { link: string; action: string; changes?: Record<string, unknown> } };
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

type WorkspaceOption = { id: number; name: string; status: string };
const announceChange = () => {
    window.dispatchEvent(new Event('taskorbit:notifications-changed'));
    if ('BroadcastChannel' in window) { const channel = new BroadcastChannel('taskorbit-updates'); channel.postMessage('notifications'); channel.close(); }
};
const actionLabel = (value: string) => ({ task_assigned: 'New assignment', task_reassigned: 'Assignment changed', task_schedule_updated: 'Schedule changed', review_assigned: 'Review assigned', workflow_transitioned: 'Workflow update', review_started: 'Review started', task_due_today: 'Due today', task_overdue: 'Overdue' }[value] || value.replace(/_/g, ' '));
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
    const sequence = useRef(0); const pending = useRef(false);
    const markingSeen = useRef(new Set<number>());
    const keepUnread = useRef(new Set<number>());
    const load = useCallback(async () => {
        const request = ++sequence.current; pending.current = true; setLoading(true); setError('');
        try { const result: any = await get(`notifications?page=${page}${unread ? '&unread=1' : ''}`);
            if (request !== sequence.current) return;
            if (!result?.success || !Array.isArray(result.data?.items)) throw new Error();
            setItems(result.data.items); setCount(result.data.unread_count); setLastPage(result.data.last_page);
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
    return <Popover className="notification-anchor">{({ close }) => <>
        <PopoverButton ref={trigger} className="orbit-icon-button notification-bell" aria-label={`Notifications${count ? `, ${count} unread` : ''}`} onClick={() => { keepUnread.current.clear(); setView('activity'); void load(); }}>
            <Bell size={19} strokeWidth={1.7} />{count > 0 && <span className={'notification-badge ' + (count > 99 ? 'is-wide' : '')}><span className="notification-ping" aria-hidden="true" /><b>{count > 99 ? '99+' : count}</b></span>}
        </PopoverButton>
        <PopoverPanel portal anchor="bottom end" transition className="notification-popover" aria-label="Notifications">
            <header className="notification-popover-heading"><div><span className="notification-eyebrow">YOUR WORKSPACE UPDATES</span><h2>{view === 'settings' ? 'Notification settings' : 'Notifications'}{view === 'activity' && <small>{count} unread</small>}</h2></div><button type="button" className="orbit-icon-button" aria-label={view === 'settings' ? 'Back to notifications' : 'Notification settings'} onClick={() => { setError(''); setView(value => value === 'settings' ? 'activity' : 'settings'); }}>{view === 'settings' ? <ArrowLeft size={18} /> : <Settings2 size={18} />}</button></header>
            {view === 'activity' && <div className="notification-popover-toolbar"><div role="group" aria-label="Notification filter"><button className={!unread ? 'is-active' : ''} onClick={() => { setUnread(false); setPage(1); }}>All updates</button><button className={unread ? 'is-active' : ''} onClick={() => { setUnread(true); setPage(1); }}>Unread</button></div><button className="orbit-icon-button" aria-label="Refresh notifications" disabled={loading} onClick={() => void load()}><RefreshCw size={15} className={loading ? 'is-spinning' : ''} /></button></div>}
            {error && <p className="notification-inline-error" role="alert">{error}</p>}
            <OverlayScrollbarsComponent className="notification-scroll" options={{ scrollbars: { theme: 'os-theme-light', autoHide: 'leave' } }} defer>
            {view === 'settings' ? <div className="notification-settings-body">{!workspaces ? <p role="status">Loading workspace settings…</p> : !workspaces.length ? <div className="notification-empty"><Settings2 size={25} /><h3>No workspace yet</h3><p>Join or create a workspace to choose your notification preferences.</p><button className="btn btn-primary" onClick={() => { close(); navigate('/workspaces'); }}>Open workspaces</button></div> : <><label>Workspace<SelectField aria-label="Notification settings workspace" value={workspace} onChange={event => setWorkspace(event.target.value)}>{workspaces.map(item => <option value={String(item.id)} key={item.id}>{item.name}</option>)}</SelectField></label>{workspace && <NotificationPreferences key={workspace} workspace={Number(workspace)} />}</>}</div> : loading && !items.length ? <div className="notification-empty" role="status"><RefreshCw size={22} className="is-spinning" /><p>Loading updates…</p></div> : !items.length ? <div className="notification-empty"><CheckCheck size={29} /><h3>{unread ? 'You are all caught up' : 'Your updates will appear here'}</h3><p>Assignments, review decisions and schedule changes stay together.</p></div> : <div className="notification-list" aria-busy={loading}>{items.map(item => <ViewedNotice unread={!item.read_at} onSeen={() => void markSeen(item)} key={item.id}><span className="notification-item-icon"><Bell size={16} /></span><button className="notification-open" disabled={busy !== null} onClick={() => void read(item, true, close)} aria-label={`Open notification: ${item.title}`}><span className="notification-action-label">{actionLabel(item.data.action)}</span><strong>{item.title.includes(': ') ? item.title.slice(item.title.indexOf(': ') + 2) : item.title}</strong><time dateTime={item.created_at} title={new Date(item.created_at).toLocaleString()}>{timeLabel(item.created_at)} <ArrowUpRight size={11} /></time></button><button type="button" className="notification-read-button" disabled={busy !== null} onClick={() => void read(item, false, close)} aria-label={item.read_at ? `Mark unread: ${item.title}` : `Mark read: ${item.title}`} title={item.read_at ? 'Mark unread' : 'Mark read'}>{item.read_at ? <span className="notification-unread-dot" /> : <Check size={15} />}</button></ViewedNotice>)}</div>}
            </OverlayScrollbarsComponent>
            <footer className="notification-popover-footer"><span className="notification-connection">{connection === 'connected' ? <Wifi size={12} /> : <WifiOff size={12} />}{connection === 'connected' ? 'Live updates' : 'Periodic updates'}</span>{view === 'activity' && lastPage > 1 && <div><button aria-label="Previous notifications" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button><span>{page}/{lastPage}</span><button aria-label="Next notifications" disabled={loading || page >= lastPage} onClick={() => setPage(value => value + 1)}>Next</button></div>}<span>Only updates you can access</span></footer>
        </PopoverPanel>
    </>}</Popover>;
}

/** Preserve old bookmarks while keeping the inbox in the header dropdown. */
export default function Notifications() { return <Navigate to="/?notifications=open" replace />; }

export function NotificationPreferences({ workspace }: { workspace: number }) {
    const [data, setData] = useState<{ in_app: boolean; email: boolean; categories: Record<string, boolean>; reminders_active: boolean } | null>(null);
    const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
    const path = `workspaces/${workspace}/notification-preferences`;
    const [revision, setRevision] = useState(0);
    const live = useRealtimeForm(() => setRevision(value => value + 1), path, true);
    useEffect(() => { let active = true; setData(null); void get(path).then((result: any) => { if (!active) return; if (result?.success) setData(result.data); else setError('Unable to load notification preferences.'); }); return () => { active = false; }; }, [path, revision]);
    const save = async () => { if (!data || busy) return; setBusy(true); setError(''); setNotice(''); try { const result: any = await post(path, { in_app: data.in_app, email: data.email, categories: data.categories }); if (!result?.success) { setError(result?.message || 'Unable to save preferences.'); return; } setData(result.data); live.markSaved(); setNotice('Notification preferences saved.'); } catch { setError('Unable to save preferences.'); } finally { setBusy(false); } };
    return <section className="notification-preferences" onChangeCapture={live.markDirty} onClickCapture={live.markDirty}>{live.notice}{error && <p className="qa-message is-error" role="alert">{error}</p>}{notice && <p className="qa-message is-success" role="status">{notice}</p>}{!data ? <p role="status">Loading preferences…</p> : <><div className="notification-preference-group"><h3>Delivery channels</h3>{([['in_app', 'In-app inbox'], ['email', 'Email updates']] as const).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={data[key]} className="notification-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, [key]: !value[key] } : value)}><span /></button></div>)}</div><div className="notification-preference-group"><h3>What you receive</h3>{Object.entries({ assignment: 'Assignments and reassignments', updates: 'Task details, schedules and completion', workflow: 'QA handovers and review decisions', deadlines: 'Deadline changes and reminders' }).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={data.categories[key]} className="notification-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, categories: { ...value.categories, [key]: !value.categories[key] } } : value)}><span /></button></div>)}</div>{!data.reminders_active && <p className="notification-hint">Scheduled upcoming/overdue reminders are not enabled on this host yet. A verified worker is required; deadline-change notifications remain available.</p>}<button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save preferences'}</button></>}</section>;
}
