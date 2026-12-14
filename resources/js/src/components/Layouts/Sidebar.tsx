import { useId, useState } from 'react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';
import { NavLink, useLocation } from 'react-router-dom';
import TaskOrbitMark from '../TaskOrbitMark';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import WorkspaceLink, { activePanel, panels } from '../WorkspaceLink';
import { settingsLinks, useWorkspaceAccount, workspaceLinks } from '../Workspace';

const groups = [
    { title: 'Workspace', id: 'work', items: workspaceLinks.filter(item => item.path !== '/recyclebin') },
    { title: 'Settings', id: 'settings', items: settingsLinks },
    { title: 'Archive', id: 'archive', items: workspaceLinks.filter(item => item.path === '/recyclebin') },
];

export default function Sidebar({ compact = false, onDismiss, onToggleCompact }: { compact?: boolean; onDismiss?: () => void; onToggleCompact?: () => void }) {
    const { name, initials, signOut } = useWorkspaceAccount();
    const location = useLocation();
    const currentPanel = activePanel(location.search);
    const groupId = useId();
    const [closed, setClosed] = useState(() => (localStorage.getItem('sidebar-sections') ?? '').split(',').filter(Boolean));
    const [workspacesOpen, setWorkspacesOpen] = useState(false);
    const link = (item: (typeof workspaceLinks)[number]) => (
        item.path === '/notifications' ? <button key={item.path} type="button" className="orbit-nav-link" onClick={() => { window.dispatchEvent(new CustomEvent('taskorbit:notifications-open')); onDismiss?.(); }} title={compact ? 'Notifications' : undefined}><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">Notifications</span></button> : item.path === '/workspaces' && !compact ? <div className="orbit-workspace-menu" key={item.path}><button type="button" className="orbit-nav-link orbit-workspace-toggle" aria-expanded={workspacesOpen} onClick={() => setWorkspacesOpen(value => !value)} title={compact ? item.title : undefined}><span className="orbit-nav-icon"><SidebarIcon name="workspace" /></span><span className="orbit-nav-label">Workspaces</span><SidebarIcon name="chevron" size={14} /></button>{workspacesOpen && <div className="orbit-workspace-subnav">{[['', 'All workspaces'], ['members', 'People & roles'], ['structure', 'Departments & teams'], ['hours', 'Working hours'], ['tasks', 'Team tasks'], ['qa', 'QA queue'], ['workflow', 'Workflows'], ['activity', 'Activity']].map(([section, title]) => <NavLink key={section} to={section ? `/workspaces?section=${section}` : '/workspaces'} onClick={onDismiss} className={() => `orbit-workspace-sublink ${location.pathname === '/workspaces' && (new URLSearchParams(location.search).get('section') || '') === section ? 'is-active' : ''}`}>{title}</NavLink>)}</div>}</div> :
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
                    <SidebarIcon name={onDismiss ? 'close' : 'chevron'} size={16} />
                </button>}
            </div>
            <WorkspaceLink to="/settings/profile" onClick={onDismiss} className="orbit-rail-profile" aria-label="Profile settings" title={compact ? 'Profile settings' : undefined}>
                <span className="orbit-avatar" aria-hidden="true">{initials}</span>
                <span className="orbit-rail-account"><strong>{name}</strong><small>Personal workspace</small></span>
            </WorkspaceLink>
            <OverlayScrollbarsComponent element="nav" className="orbit-navigation" aria-label="Workspace navigation" defer options={{ scrollbars: { theme: "os-theme-taskorbit", visibility: "auto", autoHide: "scroll", autoHideDelay: 850, dragScroll: true, clickScroll: true } }}>
                {groups.map(group => {
                    const expanded = compact || !closed.includes(group.id);
                    const id = groupId + group.id;
                    return (
                        <section key={group.id} className="orbit-nav-group">
                            <h2><button type="button" aria-expanded={expanded} aria-controls={id} onClick={() => {
                                const next = expanded ? closed.concat(group.id) : closed.filter(item => item !== group.id);
                                setClosed(next);
                                localStorage.setItem('sidebar-sections', next.join(','));
                            }}>{group.title}<SidebarIcon name="chevron" size={14} /></button></h2>
                            <div className="orbit-nav-items" id={id} hidden={!expanded}>{group.items.map(group.id === 'settings' ? settingsLink : link)}</div>
                        </section>
                    );
                })}
            </OverlayScrollbarsComponent>
            <footer className="orbit-rail-footer">
                <WorkspaceLink to="/tasks/create" className="orbit-rail-create" onClick={onDismiss} title={compact ? 'New task' : undefined}>
                    <SidebarIcon name="create" size={18} /><span className="orbit-nav-label">New task</span>
                </WorkspaceLink>
                <button className="orbit-icon-button" type="button" aria-label="Sign out" title="Sign out" onClick={signOut}><SidebarIcon name="signout" size={18} /></button>
            </footer>
        </aside>
    );
}
