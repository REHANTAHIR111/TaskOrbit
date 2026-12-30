import TaskModalExpand from '../TaskModalExpand';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { lazy, Suspense, useEffect, useState } from 'react';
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
    const [visiblePanel, setVisiblePanel] = useState(panel);
    useEffect(() => { if (panel) { setVisiblePanel(panel); return; } const timer = setTimeout(() => setVisiblePanel(undefined), 260); return () => clearTimeout(timer); }, [panel]);
    const currentPanel = panel || visiblePanel;
    if (!currentPanel) return null;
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
        <Dialog transition open={Boolean(panel)} onClose={close} className="workspace-drawer">
            <div className="workspace-drawer-backdrop" aria-hidden="true" />
            <DialogPanel className={`workspace-drawer-panel${currentPanel === 'create' ? ' task-create-panel' : ''}`}>
                <header className="workspace-drawer-header">
                    <div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><SidebarIcon name={currentPanel === 'create' ? 'create' : currentPanel === 'hours' ? 'hours' : 'profile'} size={18} /></span><DialogTitle>{currentPanel === 'create' ? 'New task' : 'Settings'}</DialogTitle></div>
                    <div className="task-modal-header-actions"><div data-task-tools-host />{currentPanel === 'create' && <TaskModalExpand />}<button type="button" autoFocus className="orbit-icon-button" aria-label="Close panel" onClick={close}>
                        <Icon name="close" size={19} />
                    </button></div>
                </header>
                <div className="workspace-drawer-body">
                    <Suspense fallback={<ScreenLoading />}>
                        {currentPanel === 'create' ? <CreateTask onClose={close} group={location.state?.taskGroup} /> : (
                            <SettingsLayout selected={currentPanel}>
                                {currentPanel === 'hours' ? <SlotSetting /> : <ProfileSettings />}
                            </SettingsLayout>
                        )}
                    </Suspense>
                </div>
            </DialogPanel>
        </Dialog>
    );
}
