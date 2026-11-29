import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Suspense, useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import App from '../../App';
import Portals from '../Portals';
import { ScreenLoading } from '../Workspace';
import Header from './Header';
import Sidebar from './Sidebar';
import WorkspaceDrawer from './WorkspaceDrawer';

declare global {
    interface Window {
        Echo: any;
    }
}

export default function DefaultLayout() {
    const { pathname } = useLocation();
    const [compact, setCompact] = useState(() => localStorage.getItem('sidebar') === 'true');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [desktop, setDesktop] = useState(() => matchMedia('(min-width: 64rem)').matches);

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

    return (
        <App>
            <a className="orbit-skip" href="#workspace-content">Skip to content</a>
            <div className="orbit-shell" data-compact={compact}>
                {desktop && <div className="orbit-rail"><Sidebar compact={compact} /></div>}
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
