import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { lazy, Suspense } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ScreenLoading } from '../Workspace';
import { activePanel } from '../WorkspaceLink';
import SettingsLayout from './SettingsLayout';
import './WorkspaceDrawer.css';

const CreateTask = lazy(() => import('../../pages/Task/createTask'));
const SlotSetting = lazy(() => import('../../pages/Task/slotSetting'));
const ProfileSettings = lazy(() => import('../../pages/ProfileSettings'));

export default function WorkspaceDrawer() {
    const location = useLocation();
    const navigate = useNavigate();
    const panel = activePanel(location.search);
    if (!panel) return null;
    if (!localStorage.getItem('user_id')) return <Navigate to="/auth/login" replace />;
    const close = () => {
        if (location.state?.closePanelWithBack) {
            navigate(-1);
            return;
        }
        const search = new URLSearchParams(location.search);
        search.delete('panel');
        navigate({ pathname: location.pathname, search: search.toString(), hash: location.hash }, { replace: true });
    };

    return (
        <Dialog open onClose={close} className="workspace-drawer">
            <div className="workspace-drawer-backdrop" aria-hidden="true" />
            <DialogPanel className="workspace-drawer-panel">
                <header className="workspace-drawer-header">
                    <DialogTitle>{panel === 'create' ? 'New task' : 'Settings'}</DialogTitle>
                    <button type="button" autoFocus className="orbit-icon-button" aria-label="Close panel" onClick={close}>
                        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m6 6 12 12M6 18 18 6" /></svg>
                    </button>
                </header>
                <div className="workspace-drawer-body">
                    <Suspense fallback={<ScreenLoading />}>
                        {panel === 'create' ? <CreateTask onClose={close} /> : (
                            <SettingsLayout selected={panel}>
                                {panel === 'hours' ? <SlotSetting /> : <ProfileSettings />}
                            </SettingsLayout>
                        )}
                    </Suspense>
                </div>
            </DialogPanel>
        </Dialog>
    );
}
