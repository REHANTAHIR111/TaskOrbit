import { createContext, useEffect, useRef, useState, type PropsWithChildren, type ReactNode } from 'react';
import { Icon, type IconName } from '../pages/dashboard/DashboardIcons';
import { post } from '../pages/api/ApiCalls';
import TaskOrbitMark from './TaskOrbitMark';

type Page = { path: string; title: string; description: string; icon: IconName };

export type WorkspaceNavigation = {
    id: number;
    name: string;
    role: string;
    department?: number;
    team?: number;
    departments: { id: number; name: string; teams: { id: number; name: string }[] }[];
};

export const WorkspaceNavigationContext = createContext<WorkspaceNavigation | null>(null);
export const SetWorkspaceNavigation = createContext<(value: WorkspaceNavigation | null) => void>(() => {});

export const settingsLinks: Page[] = [
    { path: '/settings/profile', title: 'Profile', description: 'View your account and update your phone number', icon: 'user' },
    { path: '/slotsetting', title: 'Working hours', description: 'Set your availability and exceptions', icon: 'clock' },
    { path: '/workspaces?section=members', title: 'Team settings', description: 'Manage workspaces, people and team policies', icon: 'layers' },
];

export const workspaceLinks: Page[] = [
    { path: '/', title: 'Overview', description: 'Plan your day and see what’s ahead', icon: 'layers' },
    { path: '/tasklist', title: 'All tasks', description: 'Find, organize and schedule your work', icon: 'list' },
    { path: '/calendar', title: 'Calendar', description: 'View your schedule', icon: 'calendarCheck' },
    { path: '/workspaces', title: 'Workspaces', description: 'Manage organizations and teams', icon: 'layers' },
    { path: '/notifications', title: 'Notifications', description: 'Assignments and QA review updates', icon: 'list' },
    { path: '/recyclebin', title: 'Recycle bin', description: 'Review and recover deleted tasks', icon: 'trash' },
];

export const createTaskPage: Page = { path: '/tasks/create', title: 'New task', description: 'Add work to your schedule', icon: 'plus' };
export const taskCreatedEvent = 'taskorbit:task-created';
export const taskOrderPreferencePrefix = 'taskorbit.task-order.';

export function useWorkspaceAccount() {
    const name = localStorage.getItem('username') || 'My account';
    const email = localStorage.getItem('email') || '';
    const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    const signOut = async () => {
        const result: any = await post('account/logout', {});
        if (!result?.success) return;
        const theme = localStorage.getItem('theme');
        const taskOrders = Object.keys(localStorage).filter(key => key.startsWith(taskOrderPreferencePrefix) || key.startsWith('taskorbit:navigation:'))
            .map(key => [key, localStorage.getItem(key) ?? '[]'] as const);
        localStorage.clear();
        if (theme) localStorage.setItem('theme', theme);
        for (const [key, order] of taskOrders) localStorage.setItem(key, order);
        window.location.assign('/auth/login');
    };
    return { name, email, initials, signOut };
}

export function PageHeading({ title, description, actions }: { title: string; description: ReactNode; actions?: ReactNode }) {
    return (
        <header className="orbit-page-heading">
            <div><h1>{title}</h1><p>{description}</p></div>
            {actions && <div className="orbit-page-actions">{actions}</div>}
        </header>
    );
}

export function FormSection({ title, description, action, children }: PropsWithChildren<{ title: string; description?: string; action?: ReactNode }>) {
    return (
        <section className="orbit-form-section">
            <header><div><h2>{title}</h2>{description && <p>{description}</p>}</div>{action}</header>
            <div className="orbit-form-fields">{children}</div>
        </section>
    );
}

export function LoadError({ message, retry }: { message: string; retry: () => void }) {
    return <div className="orbit-notice" role="alert"><span>{message}</span><button className="btn btn-outline-secondary" type="button" onClick={retry}>Try again</button></div>;
}

export function ScreenLoading({ welcome = false }: { welcome?: boolean }) {
    if (!welcome) return <div className="orbit-loading" role="status"><Icon name="refresh" /> Loading workspace…</div>;
    return <div className="orbit-launch" role="status" aria-label="Loading TaskOrbit"><span className="orbit-launch-spinner" /><span className="orbit-launch-brand"><TaskOrbitMark />TaskOrbit</span></div>;
}

// Clean forms reconcile socket events; dirty forms retain input until an explicit reload.
export function useRealtimeForm(reload: () => unknown, scope: string, notificationUpdates = false) {
    const latest = useRef(reload); latest.current = reload;
    const dirty = useRef(false);
    const generation = useRef(0);
    const [newer, setNewer] = useState(false);
    const markDirty = () => { dirty.current = true; };
    const markSaved = () => { dirty.current = false; setNewer(false); };
    const reloadNow = () => { const request = generation.current; markSaved(); void Promise.resolve().then(() => { if (generation.current === request) return latest.current(); }).catch(() => { if (generation.current === request) setNewer(true); }); };
    useEffect(() => {
        generation.current++; dirty.current = false; setNewer(false);
        const refresh = () => { if (dirty.current) setNewer(true); else reloadNow(); };
        window.addEventListener('taskorbit:data-changed', refresh);
        if (notificationUpdates) window.addEventListener('taskorbit:notifications-changed', refresh);
        return () => { generation.current++; window.removeEventListener('taskorbit:data-changed', refresh); window.removeEventListener('taskorbit:notifications-changed', refresh); };
    }, [scope, notificationUpdates]);
    const notice = newer ? <div className="orbit-notice" role="status"><span>Newer changes are available. Your unsaved input is preserved.</span><button type="button" className="btn btn-outline-secondary" onClick={reloadNow}>Reload latest</button></div> : null;
    return { markDirty, markSaved, notice, reloadNow };
}
