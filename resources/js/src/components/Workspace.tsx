import type { PropsWithChildren, ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../pages/dashboard/DashboardIcons';

type Page = { path: string; title: string; description: string; icon: IconName };

export const workspaceLinks: Page[] = [
    { path: '/', title: 'Overview', description: 'Plan your day and see what’s ahead', icon: 'layers' },
    { path: '/tasklist', title: 'All tasks', description: 'Find, organize and schedule your work', icon: 'list' },
    { path: '/slotsetting', title: 'Working hours', description: 'Set your availability and exceptions', icon: 'clock' },
    { path: '/recyclebin', title: 'Recycle bin', description: 'Review and recover deleted tasks', icon: 'trash' },
];

export const createTaskPage: Page = { path: '/tasks/create', title: 'New task', description: 'Add work to your schedule', icon: 'plus' };

export function useWorkspaceAccount() {
    const navigate = useNavigate();
    const name = localStorage.getItem('username') || 'My account';
    const email = localStorage.getItem('email') || '';
    const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    const signOut = () => {
        const theme = localStorage.getItem('theme');
        localStorage.clear();
        if (theme) localStorage.setItem('theme', theme);
        navigate('/auth/login');
    };
    return { name, email, initials, signOut };
}

export function PageHeading({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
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

export function ScreenLoading() {
    return <div className="orbit-loading" role="status"><Icon name="refresh" /> Loading workspace…</div>;
}
