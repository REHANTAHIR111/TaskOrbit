import type { PropsWithChildren } from 'react';
import SidebarIcon, { sidebarIconForPath } from './SidebarIcon';
import { settingsLinks } from '../Workspace';
import WorkspaceLink, { panels } from '../WorkspaceLink';
import './SettingsLayout.css';

export default function SettingsLayout({ selected, children }: PropsWithChildren<{ selected: 'hours' | 'profile' }>) {
    return (
        <div className="settings-layout">
            <nav className="settings-navigation" aria-label="Settings">
                {settingsLinks.map(item => {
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
