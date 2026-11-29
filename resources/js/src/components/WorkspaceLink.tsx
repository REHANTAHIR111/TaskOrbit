import { Link, useLocation, type LinkProps } from 'react-router-dom';

export const panels = { '/tasks/create': 'create', '/slotsetting': 'hours', '/settings/profile': 'profile' } as const;
type Panel = typeof panels[keyof typeof panels];

export function workspaceDestination(path: string, location: { pathname: string; search: string; hash: string }) {
    const panel = panels[path as keyof typeof panels];
    if (!panel) return path;
    const search = new URLSearchParams(location.search);
    search.set('panel', panel);
    return { pathname: location.pathname, search: '?' + search.toString(), hash: location.hash };
}

export function activePanel(search: string): Panel | undefined {
    const value = new URLSearchParams(search).get('panel');
    return Object.values(panels).find(panel => panel === value);
}

export default function WorkspaceLink({ to, ...props }: Omit<LinkProps, 'to'> & { to: keyof typeof panels }) {
    const location = useLocation();
    const current = activePanel(location.search);
    return <Link {...props} to={workspaceDestination(to, location)} replace={Boolean(current)}
        state={{ closePanelWithBack: current ? location.state?.closePanelWithBack : true }} />;
}
