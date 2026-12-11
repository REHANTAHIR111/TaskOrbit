import { Bell, Building2, CalendarDays, CheckSquare2, ChevronRight, CircleUserRound, Clock3, LayoutDashboard, LogOut, Plus, Trash2, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

type SidebarIconName = 'overview' | 'tasks' | 'profile' | 'hours' | 'recycle' | 'create' | 'signout' | 'calendar' | 'workspace' | 'chevron' | 'close' | 'inbox';

const icons: Record<SidebarIconName, LucideIcon> = {
    overview: LayoutDashboard,
    tasks: CheckSquare2,
    profile: CircleUserRound,
    hours: Clock3,
    recycle: Trash2,
    create: Plus,
    signout: LogOut,
    calendar: CalendarDays,
    workspace: Building2,
    chevron: ChevronRight,
    close: X,
    inbox: Bell,
};

const paths: Record<string, SidebarIconName> = {
    '/': 'overview',
    '/tasklist': 'tasks',
    '/calendar': 'calendar',
    '/workspaces': 'workspace',
    '/settings/profile': 'profile',
    '/slotsetting': 'hours',
    '/recyclebin': 'recycle',
    '/notifications': 'inbox',
};

export function sidebarIconForPath(path: string): SidebarIconName {
    return paths[path] ?? 'tasks';
}

export default function SidebarIcon({ name, size = 18 }: { name: SidebarIconName; size?: number }) {
    const Glyph = icons[name];
    return <Glyph className={`orbit-sidebar-glyph orbit-sidebar-glyph--${name}`} size={size} strokeWidth={1.75} aria-hidden="true" focusable="false" />;
}
