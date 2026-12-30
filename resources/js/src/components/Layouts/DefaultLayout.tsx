import TaskModalExpand from '../TaskModalExpand';
import { photoRevision, publishPhoto } from '../AccountPhoto';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { X, ClipboardList } from '../Icons';
import Swal from 'sweetalert2';
import { useLocation, useNavigate, useOutlet, UNSAFE_LocationContext, useNavigationType } from 'react-router-dom';
import App from '../../App';
import RealtimeConnection from '../RealtimeConnection';
import Portals from '../Portals';
import { ScreenLoading, SetWorkspaceNavigation, WorkspaceNavigationContext, type WorkspaceNavigation } from '../Workspace';
import Header from './Header';
import Sidebar from './Sidebar';
import WorkspaceDrawer from './WorkspaceDrawer';
import { get } from '../../pages/api/ApiCalls';

const TaskListBackground = lazy(() => import('../../pages/Task/tasklist'));
const TeamBackground = lazy(() => import('../../pages/Workspaces'));

declare global {
    interface Window {
        Echo: any;
    }
}

export default function DefaultLayout() {
    const location = useLocation();
    const { pathname } = location;
    const navigate = useNavigate();
    const outlet = useOutlet();
    const navigationType = useNavigationType();
    const editMatch = pathname.match(/^\/workspaces\/(\d+)\/teams\/(\d+)\/tasks\/(\d+)\/edit$/);
    const editing = Boolean(editMatch || /^\/tasks\/edit\/\d+$/.test(pathname));
    const background = useRef<{ outlet: React.ReactNode; path: string; location: typeof location; navigationType: typeof navigationType } | null>(null);
    if (!editing) background.current = { outlet, path: pathname + location.search + location.hash, location, navigationType };
    const [editDirty, setEditDirty] = useState(false);
    useEffect(() => { setEditDirty(false); }, [pathname]);
    const closeEdit = async () => {
        if (Swal.isVisible() || document.querySelector('.task-edit-drawer [aria-busy="true"]')) return;
        if (editDirty) { const result = await Swal.fire({ target: document.querySelector<HTMLElement>('.task-edit-drawer') || document.body, keydownListenerCapture: true, title: 'Close task details?', text: 'Unsaved field changes will be lost. Changes already saved stay saved.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Close details', cancelButtonText: 'Keep editing' }); if (!result.isConfirmed) return; }
        navigate(background.current?.path || (editMatch ? `/workspaces?section=tasks&workspace=${editMatch[1]}&team=${editMatch[2]}` : '/tasklist'));
    };
    const [compact, setCompact] = useState(() => localStorage.getItem('sidebar') === 'true');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [navigation, setNavigation] = useState<WorkspaceNavigation | null>(null);
    const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 64rem)').matches);
    const [sessionReady, setSessionReady] = useState(false);
    const welcomeStartedAt = useRef(Date.now());
    const [sessionError, setSessionError] = useState(false);
    const [sessionAttempt, setSessionAttempt] = useState(0);

    useEffect(() => {
        let mounted = true;
        let welcomeTimer: ReturnType<typeof setTimeout> | undefined;
        get('account/session').then((response: any) => {
            if (!mounted) return;
            if (!response) {
                setSessionError(true);
                return;
            }
            if (!response.success || !response.user_data) {
                localStorage.removeItem('user_id');
                window.location.replace('/auth/login');
                return;
            }
            const user = response.user_data;
            localStorage.setItem('user_id', String(user.id));
            publishPhoto(String(user.id), user.avatar_url);
            localStorage.setItem('username', user.name || '');
            localStorage.setItem('email', user.email || '');
            localStorage.setItem('phone_number', user.phone_number || '');
            welcomeTimer = setTimeout(() => { if (mounted) setSessionReady(true); }, Math.max(0, 650 - (Date.now() - welcomeStartedAt.current)));
        });
        return () => { mounted = false; clearTimeout(welcomeTimer); };
    }, [sessionAttempt]);
    useEffect(() => {
        if (!sessionReady) return;
        let sequence = 0;
        const refreshPhoto = async () => {
            const request = ++sequence;
            const version = photoRevision();
            const user = localStorage.getItem('user_id');
            const response: any = await get('account/session');
            if (request !== sequence || version !== photoRevision() || !user || user !== localStorage.getItem('user_id')) return;
            if (response?.success && String(response.user_data?.id) === user) publishPhoto(user, response.user_data.avatar_url);
            else if (response) publishPhoto(user, null);
        };
        window.addEventListener('taskorbit:data-changed', refreshPhoto);
        return () => { sequence++; window.removeEventListener('taskorbit:data-changed', refreshPhoto); };
    }, [sessionReady]);

    useEffect(() => {
        const query = matchMedia('(min-width: 64rem)');
        const sync = () => {
            setDesktop(query.matches);
            setDrawerOpen(false);
        };
        query.addEventListener('change', sync);
        return () => query.removeEventListener('change', sync);
    }, []);

    useEffect(() => {
        setDrawerOpen(false);
        window.scrollTo(0, 0);
        const content = document.getElementById('workspace-content');
        if (!content || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        content.classList.remove('is-entering');
        const frame = requestAnimationFrame(() => content.classList.add('is-entering'));
        const clear = () => content.classList.remove('is-entering');
        content.addEventListener('animationend', clear, { once: true });
        return () => { cancelAnimationFrame(frame); content.removeEventListener('animationend', clear); clear(); };
    }, [pathname]);

    const toggleNavigation = () => {
        if (desktop) {
            localStorage.setItem('sidebar', String(!compact));
            setCompact(!compact);
        } else {
            setDrawerOpen(!drawerOpen);
        }
    };

    if (sessionError) return <div className="orbit-notice" role="alert">Could not verify your session. <button type="button" onClick={() => { setSessionError(false); setSessionAttempt(value => value + 1); }}>Try again</button></div>;
    if (!sessionReady) return <ScreenLoading welcome />;

    return (
        <App>
            <SetWorkspaceNavigation.Provider value={setNavigation}>
                <WorkspaceNavigationContext.Provider value={navigation}>
                    <RealtimeConnection />
                    <a className="orbit-skip" href="#workspace-content">Skip to content</a>
                    <div className="orbit-shell" data-compact={compact}>
                        {desktop && <div className="orbit-rail"><Sidebar compact={compact} onToggleCompact={toggleNavigation} /></div>}
                        <div className="orbit-body">
                            <Header navigationExpanded={desktop ? !compact : drawerOpen} toggleNavigation={toggleNavigation} />
                            <main id="workspace-content" tabIndex={-1} className="orbit-content">
                                <Suspense fallback={<ScreenLoading />}>{editing ? <UNSAFE_LocationContext.Provider value={{ location: background.current?.location || { ...location, pathname: editMatch ? '/workspaces' : '/tasklist', search: editMatch ? `?section=tasks&workspace=${editMatch[1]}&team=${editMatch[2]}` : '' }, navigationType: background.current?.navigationType || navigationType }}>{background.current?.outlet || (editMatch ? <TeamBackground /> : <TaskListBackground />)}</UNSAFE_LocationContext.Provider> : outlet}</Suspense>
                            </main>
                        </div>
                    </div>
                    <Dialog transition open={drawerOpen && !desktop} onClose={setDrawerOpen} className="orbit-drawer">
                        <DialogPanel className="orbit-drawer-panel">
                            <DialogTitle className="sr-only">Workspace navigation</DialogTitle>
                            <Sidebar onDismiss={() => setDrawerOpen(false)} />
                        </DialogPanel>
                    </Dialog>
                    <Dialog transition open={editing} onClose={() => void closeEdit()} className="workspace-drawer task-edit-drawer"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel task-edit-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><ClipboardList size={18} /></span><DialogTitle>Task details</DialogTitle></div><div className="task-modal-header-actions"><div data-task-tools-host /><TaskModalExpand /><button type="button" className="orbit-icon-button" aria-label="Close task details" onClick={() => void closeEdit()}><X size={18} /></button></div></header><div className="workspace-drawer-body" onChangeCapture={() => setEditDirty(true)} onClickCapture={event => { if ((event.target as HTMLElement).closest('button[aria-pressed]')) setEditDirty(true); }}><Suspense fallback={<ScreenLoading />}>{editing && outlet}</Suspense></div><div id="task-edit-actions" className="task-edit-actions-host" /></DialogPanel></Dialog>
                    {!editing && <WorkspaceDrawer />}
                    <Portals />
                </WorkspaceNavigationContext.Provider>
            </SetWorkspaceNavigation.Provider>
        </App>
    );
}
