import MyRoles from '../MyRoles';
import { useEffect, useId, useState } from 'react';
import { LayoutDashboard, ClipboardList, CheckCircle2, History, UsersRound, Network, CalendarClock, GitBranch, Bell, UserRound, Timer, ArrowLeft } from 'lucide-react';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';
import { Link, NavLink, useLocation } from 'react-router-dom';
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
    const workspaceId = new URLSearchParams(location.search).get('workspace') || window.sessionStorage.getItem('taskorbit.selected-workspace');
    const workspaceMode = location.pathname === '/workspaces' && Boolean(workspaceId) && !new URLSearchParams(location.search).has('choose');
    const [workspaceRole, setWorkspaceRole] = useState('');
    useEffect(() => {
        setWorkspaceRole('');
        const update = (event: Event) => { const detail = (event as CustomEvent).detail; if (String(detail?.workspace) === workspaceId) setWorkspaceRole(detail.role || ''); };
        window.addEventListener('taskorbit:workspace-access', update);
        return () => window.removeEventListener('taskorbit:workspace-access', update);
    }, [workspaceId]);
    const workspaceSection = new URLSearchParams(location.search).get('section') || 'overview';
    const workspaceNavGroups = [
        { title: 'WORKSPACE', items: [
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'tasks', label: 'Team tasks', icon: ClipboardList },
            { id: 'qa', label: 'QA queue', icon: CheckCircle2 },
            { id: 'activity', label: 'Activity', icon: History },
        ]},
        { title: 'TEAM SETTINGS', items: [
            { id: 'members', label: 'People & roles', icon: UsersRound },
            ...(workspaceRole === 'owner' ? [{ id: 'roles', label: 'Custom roles', icon: UsersRound }] : []),
            { id: 'structure', label: 'Departments & teams', icon: Network },
            { id: 'hours', label: 'Scheduling & availability', icon: CalendarClock },
            { id: 'task-options', label: 'Request forms', icon: ClipboardList },
            { id: 'workflow', label: 'Workflow & QA rules', icon: GitBranch },
            { id: 'notifications', label: 'Notifications', icon: Bell },
        ]},
    ];
    const workspaceNavLink = (id: string) => `/workspaces?section=${id}&workspace=${workspaceId}`;

    const teamSettingsActive = location.pathname === '/workspaces' && ['members', 'roles', 'task-options', 'structure', 'hours', 'workflow', 'notifications'].includes(new URLSearchParams(location.search).get('section') || '');
    const groupId = useId();
    const [closed, setClosed] = useState(() => (localStorage.getItem('sidebar-sections') ?? '').split(',').filter(Boolean));
    const link = (item: (typeof workspaceLinks)[number]) => (
        item.path === '/notifications' ? <button key={item.path} type="button" className="orbit-nav-link" onClick={() => { window.dispatchEvent(new CustomEvent('taskorbit:notifications-open')); onDismiss?.(); }} title={compact ? 'Notifications' : undefined}><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">Notifications</span></button> :
        <NavLink key={item.path} to={item.path} end={item.path === '/'} aria-current={currentPanel || (item.path === '/workspaces' && teamSettingsActive) ? false : undefined} title={compact ? item.title : undefined} onClick={onDismiss} className={({ isActive }) => `orbit-nav-link${isActive && !currentPanel && !(item.path === '/workspaces' && teamSettingsActive) ? ' active' : ''}`}>
            <span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span>
            <span className="orbit-nav-label">{item.title}</span>
        </NavLink>
    );
    const settingsLink = (item: (typeof settingsLinks)[number]) => item.path.startsWith('/workspaces') ? (
        <NavLink key={item.path} to={item.path} onClick={onDismiss} aria-current={teamSettingsActive && !currentPanel ? 'page' : false} className={() => `orbit-nav-link${teamSettingsActive && !currentPanel ? ' active' : ''}`} title={compact ? item.title : undefined}><span className="orbit-nav-icon"><SidebarIcon name="workspace" /></span><span className="orbit-nav-label">{item.title}</span></NavLink>
    ) : (
        <WorkspaceLink key={item.path} to={item.path as '/slotsetting' | '/settings/profile'} title={compact ? item.title : undefined}
            aria-current={Boolean(currentPanel) && currentPanel === panels[item.path as keyof typeof panels] ? 'page' : undefined}
            onClick={onDismiss} className="orbit-nav-link"><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">{item.title}</span></WorkspaceLink>
    );

    const toggleLabel = onDismiss ? 'Close navigation' : compact ? 'Expand sidebar' : 'Collapse sidebar';

    return (
        <aside id="workspace-navigation" className="orbit-sidebar" data-compact={compact} data-workspace-mode={workspaceMode}>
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
                <span className="orbit-rail-account"><strong>{name}</strong><MyRoles sidebar /></span>
            </WorkspaceLink>
            <OverlayScrollbarsComponent element="nav" className="orbit-navigation" aria-label="Workspace navigation" defer options={{ scrollbars: { theme: "os-theme-taskorbit", visibility: "auto", autoHide: "scroll", autoHideDelay: 850, dragScroll: true, clickScroll: true } }}>
                {workspaceMode ? <>
                    <section className="orbit-nav-group orbit-workspace-nav-back">
                        <Link to="/workspaces?choose=1" className="orbit-nav-link orbit-workspace-back-link" onClick={onDismiss}><span className="orbit-nav-icon"><ArrowLeft size={18} /></span><span className="orbit-nav-label">All workspaces</span></Link>
                    </section>
                    {workspaceNavGroups.map(group => <section key={group.title} className="orbit-nav-group">
                        <h2><span className="orbit-nav-group-label">{group.title}</span></h2>
                        <div className="orbit-nav-items">{group.items.map(item => {
                            const Glyph = item.icon;
                            return <Link key={item.id} to={workspaceNavLink(item.id)} onClick={onDismiss} className={`orbit-nav-link${workspaceSection === item.id ? ' active' : ''}`} aria-current={workspaceSection === item.id ? 'page' : undefined} title={compact ? item.label : undefined}>
                                <span className="orbit-nav-icon"><Glyph size={18} strokeWidth={1.75} /></span><span className="orbit-nav-label">{item.label}</span>
                            </Link>;
                        })}</div>
                    </section>)}
                    <section className="orbit-nav-group">
                        <h2><span className="orbit-nav-group-label">ACCOUNT</span></h2>
                        <div className="orbit-nav-items">
                            <WorkspaceLink to="/settings/profile" onClick={onDismiss} className="orbit-nav-link"><span className="orbit-nav-icon"><UserRound size={18} /></span><span className="orbit-nav-label">Profile</span></WorkspaceLink>
                            <WorkspaceLink to="/slotsetting" onClick={onDismiss} className="orbit-nav-link"><span className="orbit-nav-icon"><Timer size={18} /></span><span className="orbit-nav-label">Working hours</span></WorkspaceLink>
                        </div>
                    </section>
                </> : groups.map(group => {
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
