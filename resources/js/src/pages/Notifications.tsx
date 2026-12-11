import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, ArrowUpRight } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { get, post } from './api/ApiCalls';
import { PageHeading } from '../components/Workspace';
import '../components/task-workflow.css';
import './notifications.css';

export function NotificationBell() {
    const [count, setCount] = useState(0);
    useEffect(() => {
        let active = true;
        const load = async () => { if (document.visibilityState === 'hidden') return; const result: any = await get('notifications?unread=1'); if (active && result?.success) setCount(result.data.unread_count); };
        void load(); const timer = setInterval(load, 30000);
        window.addEventListener('focus', load); window.addEventListener('taskorbit:notifications-changed', load);
        return () => { active = false; clearInterval(timer); window.removeEventListener('focus', load); window.removeEventListener('taskorbit:notifications-changed', load); };
    }, []);
    return <Link to="/notifications" className="orbit-icon-button notification-bell" aria-label={`Notifications${count ? `, ${count} unread` : ''}`}><Bell size={19} />{count > 0 && <span>{count > 99 ? '99+' : count}</span>}</Link>;
}

type Notice = { id: number; title: string; created_at: string; read_at: string | null; data: { link: string; action: string } };
export default function Notifications() {
    const navigate = useNavigate();
    const [items, setItems] = useState<Notice[]>([]); const [unread, setUnread] = useState(false); const [page, setPage] = useState(1); const [lastPage, setLastPage] = useState(1); const [count, setCount] = useState(0);
    const [loading, setLoading] = useState(true); const [error, setError] = useState(''); const [busy, setBusy] = useState<number | null>(null); const [revision, setRevision] = useState(0);
    const load = useCallback(async () => { setLoading(true); setError(''); try { const result: any = await get(`notifications?page=${page}${unread ? '&unread=1' : ''}`); if (!result?.success || !Array.isArray(result.data?.items)) throw new Error(); setItems(result.data.items); setCount(result.data.unread_count); setLastPage(result.data.last_page); } catch { setError('Unable to load notifications. Please retry.'); } finally { setLoading(false); } }, [page, unread, revision]);
    useEffect(() => { void load(); }, [load]);
    const read = async (item: Notice, open = false) => {
        if (busy !== null) return; setBusy(item.id); setError('');
        try { const result: any = await post(`notifications/${item.id}/read`, { read: open || !item.read_at }); if (!result?.success) { setError(result?.message || 'This notification may no longer be accessible.'); return; } window.dispatchEvent(new Event('taskorbit:notifications-changed')); if (open) navigate(item.data.link); else setRevision(value => value + 1); } catch { setError('Unable to update this notification.'); } finally { setBusy(null); }
    };
    return <div className="notification-page"><PageHeading title="Inbox" description="Task updates, QA handovers and review decisions, together in one place." /><section className="notification-surface"><div className="notification-toolbar"><div role="group" aria-label="Notification filter"><button className={!unread ? 'is-active' : ''} onClick={() => { setUnread(false); setPage(1); }}>All activity</button><button className={unread ? 'is-active' : ''} onClick={() => { setUnread(true); setPage(1); }}>Unread <span>{count}</span></button></div><button className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)} disabled={loading}>Refresh</button></div>{error && <p className="qa-message is-error" role="alert">{error}</p>}{loading ? <div className="notification-empty" role="status">Loading your inbox…</div> : !items.length ? <div className="notification-empty"><Bell size={30} /><h3>{unread ? 'You are all caught up' : 'No notifications yet'}</h3><p>Assignments and QA updates you have access to will appear here.</p></div> : <div>{items.map(item => <article key={item.id} className={'notification-item ' + (!item.read_at ? 'is-unread' : '')}><span className="notification-item-icon"><Bell size={19} /></span><div className="notification-copy"><strong>{item.title}</strong><small>{item.data.action.replace(/_/g, ' ')} · {new Date(item.created_at.replace(' ', 'T')).toLocaleString()}</small></div><div className="notification-actions"><button className="btn btn-outline-secondary" disabled={busy !== null} onClick={() => void read(item, true)}>Open <ArrowUpRight size={15} /></button><button className="orbit-icon-button" disabled={busy !== null} onClick={() => void read(item)} aria-label={item.read_at ? `Mark unread: ${item.title}` : `Mark read: ${item.title}`}>{item.read_at ? <Bell size={16} /> : <Check size={17} />}</button></div></article>)}</div>}<footer className="qa-pagination"><span>Page {page} of {lastPage}</span><div><button className="btn btn-outline-secondary" disabled={loading || page <= 1} onClick={() => setPage(value => value - 1)}>Previous</button><button className="btn btn-outline-secondary" disabled={loading || page >= lastPage} onClick={() => setPage(value => value + 1)}>Next</button></div></footer></section></div>;
}

export function NotificationPreferences({ workspace }: { workspace: number }) {
    const [data, setData] = useState<{ in_app: boolean; email: boolean; categories: Record<string, boolean>; reminders_active: boolean } | null>(null);
    const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
    const path = `workspaces/${workspace}/notification-preferences`;
    useEffect(() => { let active = true; setData(null); void get(path).then((result: any) => { if (!active) return; if (result?.success) setData(result.data); else setError('Unable to load notification preferences.'); }); return () => { active = false; }; }, [path]);
    const save = async () => { if (!data || busy) return; setBusy(true); setError(''); setNotice(''); try { const result: any = await post(path, { in_app: data.in_app, email: data.email, categories: data.categories }); if (!result?.success) { setError(result?.message || 'Unable to save preferences.'); return; } setData(result.data); setNotice('Notification preferences saved.'); } catch { setError('Unable to save preferences.'); } finally { setBusy(false); } };
    return <section className="notification-preferences">{error && <p className="qa-message is-error" role="alert">{error}</p>}{notice && <p className="qa-message is-success" role="status">{notice}</p>}{!data ? <p role="status">Loading preferences…</p> : <><div className="notification-preference-group"><h3>Delivery channels</h3>{([['in_app', 'In-app inbox'], ['email', 'Email updates']] as const).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={data[key]} className="notification-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, [key]: !value[key] } : value)}><span /></button></div>)}</div><div className="notification-preference-group"><h3>What you receive</h3>{Object.entries({ assignment: 'Assignments and reassignments', updates: 'Task details, schedules and completion', workflow: 'QA handovers and review decisions', deadlines: 'Deadline changes and reminders' }).map(([key, title]) => <div className="notification-preference-row" key={key}><strong>{title}</strong><button type="button" role="switch" aria-label={title} aria-checked={data.categories[key]} className="notification-switch" disabled={busy} onClick={() => setData(value => value ? { ...value, categories: { ...value.categories, [key]: !value.categories[key] } } : value)}><span /></button></div>)}</div>{!data.reminders_active && <p className="notification-hint">Scheduled upcoming/overdue reminders are not enabled on this host yet. A verified worker is required; deadline-change notifications remain available.</p>}<button className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save preferences'}</button></>}</section>;
}
