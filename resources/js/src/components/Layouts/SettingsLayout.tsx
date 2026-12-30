import { useEffect, useState, type PropsWithChildren } from 'react';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import { settingsLinks } from '../Workspace';
import WorkspaceLink, { panels } from '../WorkspaceLink';
import { DisplayPreferences, NavigationPreferences, WorkspaceNotifications } from './SettingsPreferences';
import { Bell, LayoutDashboard, PanelLeftOpen } from '../Icons';
import './SettingsLayout.css';
import { Link, useLocation } from 'react-router-dom';

export default function SettingsLayout({ selected, children }: PropsWithChildren<{ selected: 'hours' | 'profile' }>) {
    const location = useLocation();
    const [tab, setTab] = useState('');
    const [visited, setVisited] = useState(false);
    useEffect(() => { setTab(location.state?.settingsTab === 'Navigation' ? 'Navigation' : ''); }, [selected, location.key]);
    return (
        <div className="settings-layout">
            <nav className="settings-navigation" aria-label="Settings">
                {settingsLinks.map(item => {
                    if (item.path.startsWith('/workspaces')) return <Link key={item.path} to={item.path}><SidebarIcon name="workspace" size={17} />{item.title}</Link>;
                    const path = item.path as '/slotsetting' | '/settings/profile';
                    return <WorkspaceLink key={path} to={path} onClick={() => setTab('')} aria-current={!tab && panels[path] === selected ? 'page' : undefined}>
                        <SidebarIcon name={sidebarIconForPath(item.path)} size={17} />
                        {item.title}
                    </WorkspaceLink>;
                })}
                {([['Notifications', Bell], ['Display', LayoutDashboard], ['Navigation', PanelLeftOpen]] as const).map(([title, Glyph]) =>
                    <button type="button" key={title} aria-current={tab === title ? 'page' : undefined} onClick={() => {
                        setTab(title);
                        if (title === 'Notifications') setVisited(true);
                    }}><Glyph size={16} />{title}</button>)}
            </nav>
            <div className="settings-content">
                <div hidden={!!tab}>{children}</div>
                {tab === 'Display' && <DisplayPreferences />}
                {tab === 'Navigation' && <NavigationPreferences />}
                {visited && <div hidden={tab !== 'Notifications'}><WorkspaceNotifications /></div>}
            </div>
        </div>
    );
}
