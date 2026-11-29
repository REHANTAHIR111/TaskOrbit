import { useId, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Icon } from '../../pages/dashboard/DashboardIcons';
import IconLogout from '../Icon/IconLogout';
import TaskOrbitMark from '../TaskOrbitMark';
import WorkspaceLink from '../WorkspaceLink';
import { settingsLinks, useWorkspaceAccount, workspaceLinks } from '../Workspace';

const groups = [
    { title: 'Workspace', id: 'work', items: workspaceLinks.slice(0, 2) },
    { title: 'Settings', id: 'settings', items: settingsLinks },
    { title: 'Archive', id: 'archive', items: workspaceLinks.slice(2) },
];

export default function Sidebar({ compact = false, onDismiss }: { compact?: boolean; onDismiss?: () => void }) {
    const { name, initials, signOut } = useWorkspaceAccount();
    const groupId = useId();
    const [closed, setClosed] = useState(() => (localStorage.getItem('sidebar-sections') ?? '').split(',').filter(Boolean));
    const link = (item: (typeof workspaceLinks)[number]) => (
        <NavLink key={item.path} to={item.path} end={item.path === '/'} title={compact ? item.title : undefined} onClick={onDismiss} className="orbit-nav-link">
            <Icon name={item.icon} />
            <span>{item.title}</span>
        </NavLink>
    );
    const settingsLink = (item: (typeof settingsLinks)[number]) => (
        <WorkspaceLink key={item.path} to={item.path as '/slotsetting' | '/settings/profile'} title={compact ? item.title : undefined}
            onClick={onDismiss} className="orbit-nav-link"><Icon name={item.icon} /><span>{item.title}</span></WorkspaceLink>
    );

    return (
        <aside id="workspace-navigation" className="orbit-sidebar" data-compact={compact}>
            <NavLink to="/" className="orbit-brand" onClick={onDismiss} aria-label="TaskOrbit dashboard">
                <TaskOrbitMark /><span><strong>TaskOrbit</strong><small>Personal workspace</small></span>
            </NavLink>
            <WorkspaceLink to="/tasks/create" className="orbit-rail-create" onClick={onDismiss} title={compact ? 'New task' : undefined}>
                <Icon name="plus" /><span>New task</span>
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
                <WorkspaceLink to="/settings/profile" onClick={onDismiss} className="orbit-rail-profile" aria-label="Profile settings" title={compact ? 'Profile settings' : undefined}>
                    <span className="orbit-avatar" aria-hidden="true">{initials}</span>
                    <span className="orbit-rail-account"><strong>{name}</strong><small>Profile settings</small></span>
                </WorkspaceLink>
                <button className="orbit-icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><IconLogout className="h-4 w-4" /></button>
            </footer>
        </aside>
    );
}
