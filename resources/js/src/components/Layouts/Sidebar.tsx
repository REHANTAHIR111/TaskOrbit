import { UserPlusIcon } from '@phosphor-icons/react/dist/csr/UserPlus';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { NotebookIcon } from '@phosphor-icons/react/dist/csr/Notebook';
import { OutlineIcons } from '../Icons';
import AccountAbsence from '../AccountAbsence';
import { shortcuts, useNavigationSettings } from './navigationSettings';
import { Avatar, useAccountPhoto } from '../AccountPhoto';
import { useContext, useId, useState } from 'react';
import { LayoutDashboard, ClipboardList, CheckCircle2, History, UsersRound, Network, CalendarClock, GitBranch, Bell, UserRound, Timer, ArrowLeft, ChevronDown, ChevronRight, Grid2X2, PanelLeftClose, PanelLeftOpen, CalendarDays, Search, Trash2, Building2 } from '../Icons';
import { OverlayScrollbarsComponent } from 'overlayscrollbars-react';
import 'overlayscrollbars/overlayscrollbars.css';
import { Link, NavLink, useLocation } from 'react-router-dom';
import TaskOrbitMark from '../TaskOrbitMark';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import WorkspaceLink, { activePanel, panels, workspaceDestination } from '../WorkspaceLink';
import { WorkspaceNavigationContext, settingsLinks, useWorkspaceAccount, workspaceLinks } from '../Workspace';

const groups = [
    { title: 'Personal', id: 'work', items: workspaceLinks.filter(item => item.path !== '/recyclebin') },
    { title: 'Settings', id: 'settings', items: settingsLinks },
    { title: 'Archive', id: 'archive', items: workspaceLinks.filter(item => item.path === '/recyclebin') },
];

export default function Sidebar({ compact = false, onDismiss, onToggleCompact }: { compact?: boolean; onDismiss?: () => void; onToggleCompact?: () => void }) {
    const { prefs } = useNavigationSettings();
    const photo = useAccountPhoto();
    const { name, email, signOut } = useWorkspaceAccount();
    const [away, setAway] = useState(false);
    const location = useLocation();
    const currentPanel = activePanel(location.search);
    const workspaceId = new URLSearchParams(location.search).get('workspace') || window.sessionStorage.getItem('taskorbit.selected-workspace');
    const peopleUrl = '/workspaces?section=people' + (workspaceId ? '&workspace=' + encodeURIComponent(workspaceId) : '');
    const workspaceMode = location.pathname === '/workspaces' && Boolean(workspaceId) && !new URLSearchParams(location.search).has('choose');
    const navigation = useContext(WorkspaceNavigationContext);
    const workspace = workspaceMode && String(navigation?.id) === workspaceId ? navigation : null;
    const workspaceRole = workspace?.role;
    const admin = workspaceRole === 'owner' || workspaceRole === 'admin';
    const workspaceSection = new URLSearchParams(location.search).get('section') || 'overview';
    const peopleActive = location.pathname === '/workspaces' && workspaceSection === 'people';
    const knowledgeActive = location.pathname === '/tasklist' && new URLSearchParams(location.search).get('view') === 'knowledge';
    const workspaceNavGroups = [
        { title: 'WORKSPACE', items: [
            { id: 'overview', label: 'Workspace overview', icon: LayoutDashboard },
            { id: 'tasks', label: 'Team tasks', icon: ClipboardList },
            { id: 'qa', label: 'QA queue', icon: CheckCircle2 },
            ...(admin ? [{ id: 'activity', label: 'Activity', icon: History }] : []),
        ]},
        { title: 'TEAM SETTINGS', items: [
            ...(admin ? [{ id: 'members', label: 'People & roles', icon: UsersRound }] : []),
            ...(workspaceRole === 'owner' ? [{ id: 'roles', label: 'Custom roles', icon: UsersRound }] : []),
            { id: 'structure', label: 'Departments & teams', icon: Network },
            { id: 'hours', label: 'Scheduling & availability', icon: CalendarClock },
            { id: 'task-options', label: 'Request forms', icon: ClipboardList },
            { id: 'workflow', label: 'Workflow & QA rules', icon: GitBranch },
            { id: 'notifications', label: 'Notification settings', icon: Bell },
        ]},
    ];
    const workspaceNavLink = (id: string) => {
        const query = new URLSearchParams({ section: id, workspace: workspaceId || '' });
        if (workspace?.department) {
            query.set('department', String(workspace.department));
            if (workspace.team) query.set('team', String(workspace.team));
        }
        return '/workspaces?' + query;
    };

    const teamSettingsActive = location.pathname === '/workspaces' && ['members', 'roles', 'task-options', 'structure', 'hours', 'workflow', 'notifications'].includes(new URLSearchParams(location.search).get('section') || '');
    const groupId = useId();
    const [closed, setClosed] = useState(() => (localStorage.getItem('sidebar-sections') ?? '').split(',').filter(Boolean));
    const link = (item: (typeof workspaceLinks)[number]) => (
        item.path === '/notifications' ? <button key={item.path} type="button" className="orbit-nav-link" onClick={() => { window.dispatchEvent(new CustomEvent('taskorbit:notifications-open')); onDismiss?.(); }} title={compact ? 'Notifications' : undefined}><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">Notifications</span></button> :
        <NavLink key={item.path} to={item.path} end aria-current={currentPanel || (item.path === '/workspaces' && teamSettingsActive) ? false : undefined} title={compact ? item.title : undefined} onClick={onDismiss} className={({ isActive }) => `orbit-nav-link${isActive && !currentPanel && !(item.path === '/workspaces' && teamSettingsActive) ? ' active' : ''}`}>
            <span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span>
            <span className="orbit-nav-label">{item.title}</span>
        </NavLink>
    );
    const settingsLink = (item: (typeof settingsLinks)[number]) => item.path.startsWith('/workspaces') ? (
        <NavLink key={item.path} to={item.path} end onClick={onDismiss} aria-current={teamSettingsActive && !currentPanel ? 'page' : false} className={() => `orbit-nav-link${teamSettingsActive && !currentPanel ? ' active' : ''}`} title={compact ? item.title : undefined}><span className="orbit-nav-icon"><SidebarIcon name="workspace" /></span><span className="orbit-nav-label">{item.title}</span></NavLink>
    ) : (
        <WorkspaceLink key={item.path} to={item.path as '/slotsetting' | '/settings/profile'} title={compact ? item.title : undefined}
            aria-current={Boolean(currentPanel) && currentPanel === panels[item.path as keyof typeof panels] ? 'page' : undefined}
            onClick={onDismiss} className="orbit-nav-link"><span className="orbit-nav-icon"><SidebarIcon name={sidebarIconForPath(item.path)} /></span><span className="orbit-nav-label">{item.title}</span></WorkspaceLink>
    );

    const toggleLabel = onDismiss ? 'Close navigation' : compact ? 'Expand sidebar' : 'Collapse sidebar';

    return (
        <div className="orbit-navigation-frame" data-compact={compact}>
            {<nav className="orbit-dock" aria-label="Quick navigation">
                {prefs.order.filter(key => !prefs.hidden.includes(key)).map(key => {
                    const { title, icon: Glyph, path } = shortcuts[key];
                    const content = <><Glyph />{!prefs.iconsOnly && title}</>;
                    if (key === 'inbox') return <button type="button" key={key} aria-label={title} title={title} onClick={() => { onDismiss?.(); window.dispatchEvent(new Event('taskorbit:notifications-open')); }}>{content}</button>;
                    if (key === 'teams') return <Link key={key} to={path} aria-label={title} title={title} onClick={onDismiss} aria-current={location.pathname === '/workspaces' && !teamSettingsActive && !peopleActive ? 'page' : undefined}>{content}</Link>;
                    if (key === 'tasks') return <Link key={key} to={path} aria-label={title} title={title} onClick={onDismiss} aria-current={location.pathname === path && !knowledgeActive ? 'page' : undefined}>{content}</Link>;
                    return <NavLink key={key} to={path} end={key === 'home'} aria-label={title} title={title} onClick={onDismiss}>{content}</NavLink>;
                })}
                <Link to="/tasklist?view=knowledge" className="knowledge-shortcut" aria-current={knowledgeActive ? 'page' : undefined} aria-label="Knowledge" title="Knowledge" onClick={onDismiss}><NotebookIcon size={18} weight="fill" />{!prefs.iconsOnly && 'Knowledge'}</Link>
                <Link to={peopleUrl} aria-current={peopleActive ? 'page' : undefined} aria-label="People" title="People" onClick={onDismiss}><UsersRound />{!prefs.iconsOnly && 'People'}</Link>
                <Popover className="orbit-dock-more">
                    <PopoverButton aria-label="More"><DotsThreeIcon size={18} weight="bold" />{!prefs.iconsOnly && 'More'}</PopoverButton>
                    <PopoverPanel anchor="right end" className="orbit-shortcuts">{({ close }) => <>
                        <Link to={workspaceDestination('/settings/profile', location)} state={{ settingsTab: 'Navigation', closePanelWithBack: true }} onClick={() => { close(); onDismiss?.(); }}><PanelLeftOpen />Customize navigation</Link>
                        <WorkspaceLink to="/settings/profile" onClick={() => close()}>Settings</WorkspaceLink>
                        <button type="button" onClick={signOut}>Sign out</button>
                    </>}</PopoverPanel>
                </Popover>
                {(!workspace || admin) && <Link to={peopleUrl + '&invite=1'} className="orbit-invite-people" aria-label="Invite people" title="Invite people" onClick={onDismiss}><UserPlusIcon size={16} weight="regular" aria-hidden="true" /></Link>}
                <Popover className="orbit-profile-dock">
                    <PopoverButton aria-label="Profile" title="Profile"><Avatar name={name} source={photo} /></PopoverButton>
                    <PopoverPanel anchor="right end" className="orbit-shortcuts orbit-profile-menu">{({ close }) => <>
                        <header><Avatar name={name} source={photo} /><div><strong>{name}</strong><small>{email}</small></div></header>
                        <button type="button" onClick={() => { close(); setAway(true); }}><CalendarDays />Set out of office</button>
                        <WorkspaceLink to="/settings/profile" onClick={() => { close(); onDismiss?.(); }}><UserRound />Profile</WorkspaceLink>
                        <WorkspaceLink to="/slotsetting" onClick={() => { close(); onDismiss?.(); }}><CalendarClock />Working hours</WorkspaceLink>
                        <button type="button" onClick={signOut}><SidebarIcon name="signout" />Log out</button>
                    </>}</PopoverPanel>
                </Popover>
                {away && <AccountAbsence close={() => setAway(false)} />}
            </nav>}
            {!compact && <OutlineIcons.Provider value={!compact}><aside id="workspace-navigation" className="orbit-sidebar" data-compact={compact} data-workspace-mode={workspaceMode}>
                <div className="orbit-rail-heading">
                    <NavLink to="/" end className="orbit-brand" onClick={onDismiss} aria-label="TaskOrbit dashboard">
                        <TaskOrbitMark /><span><strong>TaskOrbit</strong></span>
                    </NavLink>
                    {!compact && <Popover className="orbit-shortcut-menu">
                        {({ close }) => {
                            const dismiss = () => { close(); onDismiss?.(); };
                            return <>
                                <PopoverButton type="button" className="orbit-rail-toggle" aria-label="Shortcuts" title="Shortcuts"><Grid2X2 size={15} /></PopoverButton>
                                <PopoverPanel as="nav" anchor={{ to: 'bottom start', gap: 6, padding: 10 }} className="orbit-shortcuts" aria-label="Shortcuts">
                                    <NavLink end to="/" title="Personal overview" aria-label="Personal overview" onClick={dismiss}><LayoutDashboard />Personal overview</NavLink>
                                    <Link to="/workspaces" title="Workspaces" aria-label="Workspaces" className={location.pathname === '/workspaces' ? 'active' : undefined} onClick={dismiss}><Building2 />Workspaces</Link>
                                    <NavLink to="/tasklist" title="All tasks" aria-label="All tasks" onClick={dismiss}><ClipboardList />All tasks</NavLink>
                                    <NavLink to="/calendar" title="Calendar" aria-label="Calendar" onClick={dismiss}><CalendarDays />Calendar</NavLink>
                                    <button type="button" title="Notifications" aria-label="Notifications" onClick={() => { dismiss(); window.dispatchEvent(new Event('taskorbit:notifications-open')); }}><Bell />Notifications</button>
                                    <NavLink to="/recyclebin" title="Recycle bin" aria-label="Recycle bin" onClick={dismiss}><Trash2 />Recycle bin</NavLink>
                                    <WorkspaceLink to="/slotsetting" title="Working hours" aria-label="Working hours" onClick={dismiss}><Timer />Working hours</WorkspaceLink>
                                    <WorkspaceLink to="/settings/profile" title="Profile" aria-label="Profile" onClick={dismiss}><UserRound />Profile</WorkspaceLink>
                                </PopoverPanel>
                            </>;
                        }}
                    </Popover>}
                    {(onDismiss || onToggleCompact) && <button type="button" className="orbit-rail-toggle" onClick={onDismiss ?? onToggleCompact}
                        aria-label={toggleLabel} title={toggleLabel} aria-expanded={onDismiss ? undefined : !compact}>
                        {onDismiss ? <SidebarIcon name="close" size={16} /> : compact ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
                    </button>}
                </div>
                {!compact && <>
                    <div className="orbit-mode-switch">
                        <Link to={location.pathname === '/workspaces' ? location : '/workspaces'} aria-current={location.pathname === '/workspaces' ? 'true' : undefined} onClick={onDismiss}>Team</Link>
                        <Link to={location.pathname === '/tasklist' ? location : '/tasklist'} aria-current={location.pathname !== '/workspaces' ? 'true' : undefined} onClick={onDismiss}>Personal</Link>
                    </div>
                    {workspaceMode && workspace && <Link to="/workspaces?choose=1" className="orbit-switch-workspace" onClick={onDismiss} title="Switch workspace">
                        <span>{workspace.name.slice(0, 1)}</span><strong>{workspace.name}</strong><ChevronDown size={14} />
                    </Link>}
                </>}
                <OverlayScrollbarsComponent element="nav" className="orbit-navigation" aria-label="Workspace navigation" defer options={{ scrollbars: { theme: "os-theme-taskorbit", visibility: "auto", autoHide: "scroll", autoHideDelay: 850, dragScroll: true, clickScroll: true } }}>
                    {workspaceMode && workspace && workspaceSection === 'people' ? <section className="orbit-nav-group">
                        <Link className="orbit-nav-link" to={peopleUrl} onClick={onDismiss} aria-current="page"><Avatar name={name} source={photo} />Profile</Link>
                        <h2>Teams</h2>
                        {workspace.departments.flatMap(group => group.teams.map(team => <Link key={team.id} className="orbit-nav-link" onClick={onDismiss}
                            to={'/workspaces?section=tasks&workspace=' + workspace.id + '&department=' + group.id + '&team=' + team.id}><UsersRound size={16} />{team.name}</Link>))}
                    </section> : workspaceMode ? <>
                        {compact && <section className="orbit-nav-group">
                            <div className="orbit-nav-items">{workspaceLinks.filter(item => item.path !== '/workspaces' && item.path !== '/recyclebin').map(link)}</div>
                        </section>}
                        {(!workspace || compact) && <section className="orbit-nav-group orbit-workspace-nav-back">
                            <Link to="/workspaces?choose=1" className="orbit-nav-link orbit-workspace-back-link" onClick={onDismiss}><span className="orbit-nav-icon"><ArrowLeft size={18} /></span><span className="orbit-nav-label">All workspaces</span></Link>
                        </section>}
                        {workspaceNavGroups.map(group => <section key={group.title} className="orbit-nav-group">
                            <h2><button type="button" aria-expanded={compact || !closed.includes(group.title)} onClick={() => {
                                const next = closed.includes(group.title) ? closed.filter(key => key !== group.title) : [...closed, group.title];
                                setClosed(next);
                                localStorage.setItem('sidebar-sections', next.join(','));
                            }}>{group.title === 'WORKSPACE' ? 'Workspace' : 'Team settings'}<ChevronRight size={13} /></button></h2>
                            <div className="orbit-nav-items" hidden={!compact && closed.includes(group.title)}>{group.items.map(item => {
                                const Glyph = item.icon;
                                if (item.id === 'tasks' && workspace?.departments.length && !compact) {
                                    return <div className="orbit-tree" key={item.id}>
                                        {workspace.departments.map(dept => {
                                            const current = dept.id === workspace.department;
                                            const path = `/workspaces?workspace=${workspace.id}&department=${dept.id}`;
                                            return <div key={dept.id}>
                                                <Link to={path + '&section=structure'} className="orbit-nav-link" onClick={onDismiss}
                                                    aria-current={current && workspaceSection === 'structure' ? 'page' : undefined} title={dept.name}>
                                                    <span className="orbit-nav-icon">{current ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</span>
                                                    <span className="orbit-nav-label">{dept.name}</span>
                                                </Link>
                                                {current && dept.teams.map(team => <Link key={team.id} to={path + '&section=tasks&team=' + team.id}
                                                    className="orbit-nav-link orbit-team-link" onClick={onDismiss} title={team.name}
                                                    aria-current={team.id === workspace.team && workspaceSection === 'tasks' ? 'page' : undefined}>
                                                    <span className="orbit-team-mark" aria-hidden="true">{team.name.trim().slice(0, 1).toUpperCase()}</span><span className="orbit-nav-label">{team.name}</span>
                                                </Link>)}
                                            </div>;
                                        })}
                                    </div>;
                                }
                                const active = workspaceSection === item.id && !(item.id === 'structure' && workspace?.department && !compact);
                                return <Link key={item.id} to={workspaceNavLink(item.id)} onClick={onDismiss} className={`orbit-nav-link${active ? ' active' : ''}`} aria-current={active ? 'page' : undefined} title={compact ? item.label : undefined}>
                                    <span className="orbit-nav-icon"><Glyph size={18} strokeWidth={1.75} /></span><span className="orbit-nav-label">{item.label}</span>
                                </Link>;
                            })}</div>
                        </section>)}
                        <section className="orbit-nav-group">
                            <h2><span className="orbit-nav-group-label">ACCOUNT</span></h2>
                            <div className="orbit-nav-items">
                                {workspaceLinks.filter(item => item.path === '/recyclebin').map(link)}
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
            </aside></OutlineIcons.Provider>}
        </div>
    );
}
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
