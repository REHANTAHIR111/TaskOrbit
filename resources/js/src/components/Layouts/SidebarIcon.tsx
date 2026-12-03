import type { ReactNode } from 'react';

type SidebarIconName = 'overview' | 'tasks' | 'profile' | 'hours' | 'recycle' | 'create' | 'signout';

const icons: Record<SidebarIconName, ReactNode> = {
    overview: <><rect x="3.5" y="3.5" width="7" height="7" rx="2" /><rect x="13.5" y="3.5" width="7" height="7" rx="2" /><rect x="3.5" y="13.5" width="7" height="7" rx="2" /><rect x="13.5" y="13.5" width="7" height="7" rx="2" /></>,
    tasks: <><rect x="3.5" y="4" width="17" height="16" rx="3" /><path d="m7 9 1.3 1.3L10.5 8M12.5 9.5h4M7 15h3M12.5 15h4" /></>,
    profile: <><circle cx="12" cy="8.2" r="3.2" /><path d="M5.5 19c.8-3.2 3-4.8 6.5-4.8s5.7 1.6 6.5 4.8" /><path d="M4.5 12a7.5 7.5 0 0 1 15 0" opacity=".45" /></>,
    hours: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.2v5l3.4 2" /><path d="M12 2.2v1M21.8 12h-1M12 21.8v-1M2.2 12h1" opacity=".55" /></>,
    recycle: <><path d="M5 7h14M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M7 7l.7 11a2 2 0 0 0 2 2h4.6a2 2 0 0 0 2-2L17 7" /><path d="M10 10.5v5.5M14 10.5v5.5" /></>,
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
