import { useId, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { Icon } from '../../pages/dashboard/DashboardIcons';
import TaskOrbitMark from '../TaskOrbitMark';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import WorkspaceLink, { activePanel, panels } from '../WorkspaceLink';
import { settingsLinks, useWorkspaceAccount, workspaceLinks } from '../Workspace';

const groups = [
    { title: 'Workspace', id: 'work', items: workspaceLinks.slice(0, 2) },
    { title: 'Settings', id: 'settings', items: settingsLinks },
    { title: 'Archive', id: 'archive', items: workspaceLinks.slice(2) },
];

export default function Sidebar({ compact = false, onDismiss, onToggleCompact }: { compact?: boolean; onDismiss?: () => void; onToggleCompact?: () => void }) {
    const { name, initials, signOut } = useWorkspaceAccount();
    const currentPanel = activePanel(useLocation().search);
    const groupId = useId();
    const [closed, setClosed] = useState(() => (localStorage.getItem('sidebar-sections') ?? '').split(',').filter(Boolean));
    const link = (item: (typeof workspaceLinks)[number]) => (
        <NavLink key={item.path} to={item.path} end={item.path === '/'} aria-current={currentPanel ? false : undefined} title={compact ? item.title : undefined} onClick={onDismiss} className="orbit-nav-link">
            <span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span>
            <span className="orbit-nav-label">{item.title}</span>
        </NavLink>
    );
    const settingsLink = (item: (typeof settingsLinks)[number]) => (
        <WorkspaceLink key={item.path} to={item.path as '/slotsetting' | '/settings/profile'} title={compact ? item.title : undefined}
            aria-current={currentPanel === panels[item.path as keyof typeof panels] ? 'page' : undefined}
            onClick={onDismiss} className="orbit-nav-link"><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">{item.title}</span></WorkspaceLink>
    );

    const toggleLabel = onDismiss ? 'Close navigation' : compact ? 'Expand sidebar' : 'Collapse sidebar';

    return (
        <aside id="workspace-navigation" className="orbit-sidebar" data-compact={compact}>
            <div className="orbit-rail-heading">
                <NavLink to="/" className="orbit-brand" onClick={onDismiss} aria-label="TaskOrbit dashboard">
                    <TaskOrbitMark /><span><strong>TaskOrbit</strong></span>
                </NavLink>
                {(onDismiss || onToggleCompact) && <button type="button" className="orbit-rail-toggle" onClick={onDismiss ?? onToggleCompact}
                    aria-label={toggleLabel} title={toggleLabel} aria-expanded={onDismiss ? undefined : !compact}>
                    <Icon name={onDismiss ? 'close' : 'chevronRight'} size={16} />
                </button>}
            </div>
            <WorkspaceLink to="/settings/profile" onClick={onDismiss} className="orbit-rail-profile" aria-label="Profile settings" title={compact ? 'Profile settings' : undefined}>
                <span className="orbit-avatar" aria-hidden="true">{initials}</span>
                <span className="orbit-rail-account"><strong>{name}</strong><small>Personal workspace</small></span>
            </WorkspaceLink>
            <nav className="orbit-navigation" aria-label="Workspace navigation">
                {groups.map(group => {
                    const expanded = compact || !closed.includes(group.id);
                    const id = groupId + group.id;
                    return (
                        <section key={group.id} className="orbit-nav-group">
                            <h2><button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => {
                                const next = expanded ? closed.concat(group.id) : closed.filter(item => item !== group.id);
                                setClosed(next);
                                localStorage.setItem('sidebar-sections', next.join(','));
                            }}>{group.title}<Icon name="chevronRight" size={14} /></button></h2>
                            <div className="orbit-nav-items" id={id} hidden={!expanded}>{group.items.map(group.id === 'settings' ? settingsLink : link)}</div>
                        </section>
                    );
                })}
            </nav>
            <footer className="orbit-rail-footer">
                <WorkspaceLink to="/tasks/create" className="orbit-rail-create" onClick={onDismiss} title={compact ? 'New task' : undefined}>
                    <SidebarIcon name="create" size={19} /><span className="orbit-nav-label">New task</span>
                </WorkspaceLink>
                <button className="orbit-icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><SidebarIcon name="signout" size={18} /></button>
            </footer>
        </aside>
    );
}
