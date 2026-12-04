import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { lazy, Suspense } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ScreenLoading } from '../Workspace';
import { activePanel } from '../WorkspaceLink';
import SettingsLayout from './SettingsLayout';
import SidebarIcon from './SidebarIcon';
import { Icon } from '../../pages/dashboard/DashboardIcons';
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
                    <div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><SidebarIcon name={panel === 'create' ? 'create' : panel === 'hours' ? 'hours' : 'profile'} size={18} /></span><DialogTitle>{panel === 'create' ? 'New task' : 'Settings'}</DialogTitle></div>
                    <button type="button" autoFocus className="orbit-icon-button" aria-label="Close panel" onClick={close}>
                        <Icon name="close" size={19} />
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
