import MyRoles from '../MyRoles';
import { Avatar, useAccountPhoto } from '../AccountPhoto';
import { Combobox, ComboboxInput, ComboboxOption, ComboboxOptions, Dialog, DialogPanel, DialogTitle, Menu, MenuButton, MenuItem, MenuItems } from '@headlessui/react';
import { useContext, useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { IRootState } from '../../store';
import { toggleTheme } from '../../store/themeConfigSlice';
import { MenuIcon as IconMenu, Sun as IconSun, Moon as IconMoon, LogOut as IconLogout, Search as IconSearch, Plus } from '../Icons';
import { Icon } from '../../pages/dashboard/DashboardIcons';
import TaskOrbitMark from '../TaskOrbitMark';
import WorkspaceLink, { activePanel, workspaceDestination } from '../WorkspaceLink';
import { WorkspaceNavigationContext, createTaskPage, settingsLinks, useWorkspaceAccount, workspaceLinks } from '../Workspace';

import { NotificationBell } from '../../pages/Notifications';

const commands = [...workspaceLinks, createTaskPage, ...settingsLinks];

export default function Header({ navigationExpanded, toggleNavigation }: { navigationExpanded: boolean; toggleNavigation: () => void }) {
    const location = useLocation();
    const { pathname } = location;
    const workspace = useContext(WorkspaceNavigationContext);
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const dark = useSelector((state: IRootState) => state.themeConfig.isDarkMode);
    const photo = useAccountPhoto();
    const { name, email, signOut } = useWorkspaceAccount();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const current = pathname === '/settings/task-options' ? { title: 'Task options', description: 'Custom fields and reusable templates' } : commands.find(item => item.path === pathname) ?? { title: 'Edit task', description: 'Update task details and review schedule changes' };
    const results = commands.filter(item => `${item.title} ${item.description}`.toLowerCase().includes(query.trim().toLowerCase()));

    const close = () => {
        setOpen(false);
        setQuery('');
    };

    useEffect(() => {
        const handleShortcut = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !event.repeat && !activePanel(location.search)) {
                event.preventDefault();
                setOpen(value => !value);
                setQuery('');
            }
        };
        const openSearch = () => setOpen(true);
        window.addEventListener('keydown', handleShortcut);
        window.addEventListener('taskorbit:search-open', openSearch);
        return () => {
            window.removeEventListener('keydown', handleShortcut);
            window.removeEventListener('taskorbit:search-open', openSearch);
        };
    }, [location.search]);

    return (
        <header className="orbit-header">
            <button className="orbit-icon-button" type="button" aria-label="Toggle navigation" aria-expanded={navigationExpanded} aria-controls={navigationExpanded ? 'workspace-navigation' : undefined} onClick={toggleNavigation}>
                <IconMenu className="h-5 w-5" />
            </button>
            <Link className="orbit-header-brand" to="/" aria-label="TaskOrbit overview"><TaskOrbitMark /></Link>
            <WorkspaceLink className="orbit-global-create" to="/tasks/create" title="Create personal task"><Plus size={15} /><span>Create</span></WorkspaceLink>
            <div className="orbit-header-context">
                <strong>{pathname === '/workspaces' && workspace ? <><span>Workspaces / </span>{workspace.name}</> : current.title}</strong>
            </div>
            <div className="orbit-header-tools">
                <button className="orbit-search-trigger" type="button" onClick={() => setOpen(true)} aria-label="Open command menu" aria-keyshortcuts="Control+K Meta+K">
                    <IconSearch className="h-4 w-4" /><span>Search workspace</span><kbd>{navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'} K</kbd>
                </button>
                <button className="orbit-icon-button" type="button" aria-label={dark ? 'Switch to light theme' : 'Switch to dark theme'} onClick={() => dispatch(toggleTheme(dark ? 'light' : 'dark'))}>
                    {dark ? <IconSun className="h-5 w-5" /> : <IconMoon className="h-5 w-5" />}
                </button>
                <NotificationBell />
                {/*<Menu>
                    <MenuButton className="orbit-account-trigger" aria-label="Account menu"><Avatar name={name} source={photo} /></MenuButton>
                    <MenuItems anchor={{ to: 'bottom end', gap: 9, padding: 12 }} portal className="orbit-account-menu">
                        <div className="orbit-account-profile"><strong>{name}</strong>{email && <small>{email}</small>}<MyRoles compact /></div>
                        <MenuItem><WorkspaceLink to="/settings/profile"><Icon name="user" size={16} /> Profile settings</WorkspaceLink></MenuItem>
                        <MenuItem><button type="button" onClick={signOut}><IconLogout className="h-4 w-4" /> Sign out</button></MenuItem>
                    </MenuItems>
                </Menu>*/}
            </div>
            <Dialog transition open={open} onClose={close} className="orbit-command">
                <DialogPanel className="orbit-command-panel">
                    <DialogTitle className="sr-only">TaskOrbit command menu</DialogTitle>
                    <Combobox immediate onChange={(path: string | null) => {
                        if (path) {
                            close();
                            const destination = workspaceDestination(path, location);
                            navigate(destination, { state: typeof destination === 'string' ? null : { closePanelWithBack: true } });
                        }
                    }}>
                        <div className="orbit-command-input"><IconSearch className="h-5 w-5" /><ComboboxInput data-autofocus aria-label="Search commands" placeholder="Search pages and actions…" onChange={event => setQuery(event.target.value)} /><kbd>Esc</kbd></div>
                        {results.length ? <ComboboxOptions static className="orbit-command-results">
                            {results.map(item => <ComboboxOption key={item.path} value={item.path} className="orbit-command-option"><Icon name={item.icon} /><span><strong>{item.title}</strong><small>{item.description}</small></span></ComboboxOption>)}
                        </ComboboxOptions> : <p className="orbit-command-empty" role="status">No matching pages or actions.</p>}
                    </Combobox>
                    <footer><span>↑ ↓ Navigate</span><span>Enter to open</span></footer>
                </DialogPanel>
            </Dialog>
        </header>
    );
}
