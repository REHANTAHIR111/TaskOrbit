import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faCompass, faRectangleList, faCircleUser, faClock, faTrashCan, faSquarePlus } from '@fortawesome/free-regular-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';

type SidebarIconName = 'overview' | 'tasks' | 'profile' | 'hours' | 'recycle' | 'create' | 'signout';

const icons: Record<Exclude<SidebarIconName, 'signout'>, IconDefinition> = {
    overview: faCompass,
    tasks: faRectangleList,
    profile: faCircleUser,
    hours: faClock,
    recycle: faTrashCan,
    create: faSquarePlus,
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
    const className = `orbit-sidebar-glyph orbit-sidebar-glyph--${name}`;
    if (name === 'signout') {
        return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M10 5H7a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3M14 8l4 4-4 4M8 12h10" /></svg>;
    }
    return <FontAwesomeIcon className={className} icon={icons[name]} style={{ width: size, height: size }} aria-hidden="true" />;
}
