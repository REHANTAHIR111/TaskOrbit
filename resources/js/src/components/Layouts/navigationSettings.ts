import { useEffect, useState } from 'react';
import { LayoutDashboard, CheckCircle2, Building2, CalendarDays, Bell } from '../Icons';

export const shortcuts = {
    home: { title: 'Home', icon: LayoutDashboard, path: '/' },
    tasks: { title: 'My tasks', icon: CheckCircle2, path: '/tasklist' },
    teams: { title: 'Teams', icon: Building2, path: '/workspaces' },
    calendar: { title: 'Calendar', icon: CalendarDays, path: '/calendar' },
    inbox: { title: 'Inbox', icon: Bell, path: '/notifications' },
};
type Shortcut = keyof typeof shortcuts;
const keys = Object.keys(shortcuts) as Shortcut[];
type Navigation = { iconsOnly: boolean; order: Shortcut[]; hidden: Shortcut[] };
const defaults: Navigation = { iconsOnly: false, order: keys, hidden: [] };

export function useNavigationSettings() {
    const key = 'taskorbit:navigation:' + localStorage.getItem('user_id');
    const read = (): Navigation => {
        try {
            const saved = JSON.parse(localStorage.getItem(key) || '{}');
            const order = Array.isArray(saved.order) ? saved.order.filter((item: Shortcut) => keys.includes(item)) : [];
            return { iconsOnly: saved.iconsOnly === true, order: [...new Set<Shortcut>([...order, ...keys])], hidden: keys.filter(item => saved.hidden?.includes(item)) };
        } catch { return defaults; }
    };
    const [prefs, setPrefs] = useState(read);
    useEffect(() => {
        const refresh = () => setPrefs(read());
        refresh();
        window.addEventListener('taskorbit:navigation', refresh);
        window.addEventListener('storage', refresh);
        return () => {
            window.removeEventListener('taskorbit:navigation', refresh);
            window.removeEventListener('storage', refresh);
        };
    }, [key]);
    const update = (next: Partial<Navigation>) => {
        localStorage.setItem(key, JSON.stringify({ ...prefs, ...next }));
        window.dispatchEvent(new Event('taskorbit:navigation'));
    };
    return { prefs, update, reset: () => update(defaults) };
}
