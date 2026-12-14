import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import App from '../../App';
import RealtimeConnection from '../RealtimeConnection';
import Portals from '../Portals';
import { ScreenLoading } from '../Workspace';
import Header from './Header';
import Sidebar from './Sidebar';
import WorkspaceDrawer from './WorkspaceDrawer';
import { get } from '../../pages/api/ApiCalls';

declare global {
    interface Window {
        Echo: any;
    }
}

export default function DefaultLayout() {
    const location = useLocation();
    const { pathname } = location;
    const [compact, setCompact] = useState(() => localStorage.getItem('sidebar') === 'true');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 64rem)').matches);
    const [sessionReady, setSessionReady] = useState(false);
    const [sessionError, setSessionError] = useState(false);
    const [sessionAttempt, setSessionAttempt] = useState(0);

    useEffect(() => {
        let mounted = true;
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
            localStorage.setItem('username', user.name || '');
            localStorage.setItem('email', user.email || '');
            localStorage.setItem('phone_number', user.phone_number || '');
            setSessionReady(true);
        });
        return () => { mounted = false; };
    }, [sessionAttempt]);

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
    if (!sessionReady) return <ScreenLoading />;

    return (
        <App>
            <RealtimeConnection />
            <a className="orbit-skip" href="#workspace-content">Skip to content</a>
            <div className="orbit-shell" data-compact={compact}>
                {desktop && <div className="orbit-rail"><Sidebar compact={compact} onToggleCompact={toggleNavigation} /></div>}
                <div className="orbit-body">
                    <Header navigationExpanded={desktop ? !compact : drawerOpen} toggleNavigation={toggleNavigation} />
                    <main id="workspace-content" tabIndex={-1} className="orbit-content">
                        <Suspense fallback={<ScreenLoading />}><Outlet /></Suspense>
                    </main>
                </div>
            </div>
            <Dialog open={drawerOpen && !desktop} onClose={setDrawerOpen} className="orbit-drawer">
                <DialogPanel className="orbit-drawer-panel">
                    <DialogTitle className="sr-only">Workspace navigation</DialogTitle>
                    <Sidebar onDismiss={() => setDrawerOpen(false)} />
                </DialogPanel>
            </Dialog>
            <WorkspaceDrawer />
            <Portals />
        </App>
    );
}
