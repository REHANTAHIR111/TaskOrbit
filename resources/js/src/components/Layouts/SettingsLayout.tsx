import type { PropsWithChildren } from 'react';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import { settingsLinks } from '../Workspace';
import WorkspaceLink, { panels } from '../WorkspaceLink';
import './SettingsLayout.css';
import { Link } from 'react-router-dom';

export default function SettingsLayout({ selected, children }: PropsWithChildren<{ selected: 'hours' | 'profile' }>) {
    return (
        <div className="settings-layout">
            <nav className="settings-navigation" aria-label="Settings">
                {settingsLinks.map(item => {
                    if (item.path.startsWith('/workspaces')) return <Link key={item.path} to={item.path}><SidebarIcon name="workspace" size={17} />{item.title}</Link>;
                    const path = item.path as '/slotsetting' | '/settings/profile';
                    return <WorkspaceLink key={path} to={path} aria-current={panels[path] === selected ? 'page' : undefined}>
                        <SidebarIcon name={sidebarIconForPath(item.path)} size={17} />
                        {item.title}
                    </WorkspaceLink>;
                })}
            </nav>
            <div className="settings-content">{children}</div>
        </div>
    );
}
