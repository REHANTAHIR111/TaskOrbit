import { useDispatch, useSelector } from 'react-redux';
import { useEffect, useState } from 'react';
import type { IRootState } from '../../store';
import { toggleTheme } from '../../store/themeConfigSlice';
import { get } from '../../pages/api/ApiCalls';
import { NotificationPreferences } from '../../pages/Notifications';
import SelectField from '../SelectField';
import { FormSection } from '../Workspace';
import { ArrowUp, ArrowDown } from '../Icons';
import { shortcuts, useNavigationSettings } from './navigationSettings';

export function DisplayPreferences() {
    const theme = useSelector((state: IRootState) => state.themeConfig?.theme || localStorage.getItem('theme') || 'system');
    const dispatch = useDispatch();
    return <FormSection title="Display" description="Choose a theme for this browser.">
        <label>Theme<SelectField aria-label="Theme" value={theme} onChange={event => dispatch(toggleTheme(event.target.value))}>
            <option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option>
        </SelectField></label>
    </FormSection>;
}

export function NavigationPreferences() {
    const { prefs, update, reset } = useNavigationSettings();
    const move = (index: number, delta: number) => {
        const order = [...prefs.order];
        const [item] = order.splice(index, 1);
        order.splice(index + delta, 0, item);
        update({ order });
    };
    return <>
        <FormSection title="Navigation labels and icons">
            {['Icon and text', 'Icon only'].map((title, index) => <label className="nav-label-choice" key={title}>
                <input type="radio" name="navigation-mode" checked={prefs.iconsOnly === !!index} onChange={() => update({ iconsOnly: !!index })} />{title}
            </label>)}
        </FormSection>
        <FormSection title="Navigation visibility and order" description="Customize the quick navigation bar on this browser. Hidden links remain available in Shortcuts.">
            {prefs.order.map((key, index) => {
                const { icon: Glyph, title } = shortcuts[key];
                const hidden = prefs.hidden.includes(key);
                return <div className="nav-preference-row" key={key}>
                    <button type="button" className="weekly-switch" role="switch" aria-checked={!hidden} aria-label={'Show ' + title} onClick={() => update({ hidden: hidden ? prefs.hidden.filter(id => id !== key) : [...prefs.hidden, key] })}><span /></button>
                    <Glyph size={16} /><strong>{title}</strong>
                    <button type="button" className="orbit-icon-button" aria-label={'Move ' + title + ' up'} disabled={!index} onClick={() => move(index, -1)}><ArrowUp size={14} /></button>
                    <button type="button" className="orbit-icon-button" aria-label={'Move ' + title + ' down'} disabled={index === prefs.order.length - 1} onClick={() => move(index, 1)}><ArrowDown size={14} /></button>
                </div>;
            })}
            <button type="button" className="btn btn-outline-secondary" onClick={reset}>Restore defaults</button>
        </FormSection>
    </>;
}

type Space = { id: number; name: string; status: string };
export function WorkspaceNotifications() {
    const [spaces, setSpaces] = useState<Space[]>();
    const [selected, setSelected] = useState(0);
    const [visited, setVisited] = useState<number[]>([]);
    const [error, setError] = useState(false);
    const [revision, retry] = useState(0);
    useEffect(() => {
        let seq = 0;
        const actor = localStorage.getItem('user_id');
        const load = async () => {
            const request = ++seq;
            const result: any = await get('workspaces');
            if (seq !== request) return;
            const valid = actor === localStorage.getItem('user_id') && result?.success && Array.isArray(result.data);
            setError(!valid);
            const active: Space[] = valid ? result.data.filter((space: Space) => space.status === 'active') : [];
            setSpaces(active);
            setSelected(current => active.some(space => space.id === current) ? current : active[0]?.id || 0);
        };
        void load();
        window.addEventListener('taskorbit:data-changed', load);
        return () => { seq++; window.removeEventListener('taskorbit:data-changed', load); };
    }, [revision]);
    return <FormSection title="Notifications" description="Manage delivery and alerts for each workspace.">
        {error ? <button type="button" className="btn btn-outline-secondary" onClick={() => retry(revision + 1)}>Retry loading workspaces</button>
            : !spaces ? <p role="status">Loading workspaces…</p> : !spaces.length ? <p>No active workspaces.</p> : <>
                <SelectField aria-label="Notification workspace" value={selected} onChange={event => {
                    setVisited(ids => ids.includes(selected) ? ids : [...ids, selected]);
                    setSelected(Number(event.target.value));
                }}>
                    {spaces.map(space => <option key={space.id} value={space.id}>{space.name}</option>)}
                </SelectField>
                {spaces.map(space => <div key={space.id} hidden={selected !== space.id}>
                    {(space.id === selected || visited.includes(space.id)) && <NotificationPreferences workspace={space.id} />}
                </div>)}
            </>}
    </FormSection>;
}
