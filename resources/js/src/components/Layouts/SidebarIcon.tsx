import type { ReactNode } from 'react';

type SidebarIconName = 'overview' | 'tasks' | 'profile' | 'hours' | 'recycle' | 'create' | 'signout';

const icons: Record<SidebarIconName, ReactNode> = {
    overview: <><path d="m12 3 8.5 4.7L12 12.5 3.5 7.7 12 3Z" fill="currentColor" fillOpacity=".16" /><path d="m3.5 12 8.5 4.8 8.5-4.8M3.5 16.2 12 21l8.5-4.8" /></>,
    tasks: <><circle cx="6.5" cy="7" r="2.5" fill="currentColor" fillOpacity=".14" /><path d="m5.4 7 0.8.8 1.5-1.6M12 7h8M4 14h5M12 14h8M4 19h5M12 19h8" /></>,
    profile: <><circle cx="12" cy="8" r="3.5" fill="currentColor" fillOpacity=".16" /><path d="M5 19.5c.5-3.4 3-5.5 7-5.5s6.5 2.1 7 5.5" /></>,
    hours: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" fill="currentColor" fillOpacity=".10" /><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h17" /><circle cx="12" cy="15" r="3" /><path d="M12 13.4v1.8l1.2.7" /></>,
    recycle: <><path d="M5 7h14M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M7 7l.7 11a2 2 0 0 0 2 2h4.6a2 2 0 0 0 2-2L17 7" fill="currentColor" fillOpacity=".10" /><path d="M10 10.5v5.5M14 10.5v5.5" /></>,
    create: <><path d="M12 5.5v13M5.5 12h13" /></>,
    signout: <><path d="M13 5H8a3 3 0 0 0-3 3v8a3 3 0 0 0 3 3h5" /><path d="M11 12h9m-3-3 3 3-3 3" /></>,
};

const paths: Record<string, SidebarIconName> = {
    '/': 'overview',
    '/tasklist': 'tasks',
    '/settings/profile': 'profile',
    '/slotsetting': 'hours',
    '/recyclebin': 'recycle',
};

export function sidebarIconForPath(path: string): SidebarIconName {
    return paths[path] ?? 'tasks';
}

export default function SidebarIcon({ name, size = 20 }: { name: SidebarIconName; size?: number }) {
    return <svg className={`orbit-sidebar-glyph orbit-sidebar-glyph--${name}`} width={size} height={size} viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{icons[name]}</svg>;
}
