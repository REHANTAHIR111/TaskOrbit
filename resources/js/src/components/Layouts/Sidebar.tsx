import { NavLink } from 'react-router-dom';
import { Icon } from '../../pages/dashboard/DashboardIcons';
import IconLogout from '../Icon/IconLogout';
import TaskOrbitMark from '../TaskOrbitMark';
import { useWorkspaceAccount, workspaceLinks } from '../Workspace';

export default function Sidebar({ compact = false, onDismiss }: { compact?: boolean; onDismiss?: () => void }) {
    const { name, initials, signOut } = useWorkspaceAccount();
    const link = (item: (typeof workspaceLinks)[number]) => (
        <NavLink key={item.path} to={item.path} end={item.path === '/'} title={compact ? item.title : undefined} onClick={onDismiss} className="orbit-nav-link">
            <Icon name={item.icon} />
            <span>{item.title}</span>
        </NavLink>
    );

    return (
        <aside id="workspace-navigation" className="orbit-sidebar" data-compact={compact}>
            <NavLink to="/" className="orbit-brand" onClick={onDismiss} aria-label="TaskOrbit dashboard">
                <TaskOrbitMark /><span><strong>TaskOrbit</strong><small>Intelligent Workspace</small></span>
            </NavLink>
            <NavLink to="/tasks/create" className="orbit-rail-create" onClick={onDismiss} title={compact ? 'New task' : undefined}>
                <Icon name="plus" /><span>New task</span>
            </NavLink>
            <nav className="orbit-navigation" aria-label="Workspace navigation">
                <div className="orbit-nav-group"><h2>Workspace</h2>{workspaceLinks.slice(0, 2).map(link)}</div>
                <div className="orbit-nav-group"><h2>Manage</h2>{workspaceLinks.slice(2).map(link)}</div>
            </nav>
            <footer className="orbit-rail-footer">
                <span className="orbit-avatar" aria-hidden="true">{initials}</span>
                <span className="orbit-rail-account"><strong>{name}</strong><small>Personal workspace</small></span>
                <button className="orbit-icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><IconLogout className="h-4 w-4" /></button>
            </footer>
        </aside>
    );
}
