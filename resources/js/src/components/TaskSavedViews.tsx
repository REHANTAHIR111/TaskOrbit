import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { Bookmark, Plus, Trash2, X } from './Icons';
import SelectField from './SelectField';
import type { TaskRule, TaskRuleMode } from './TaskRuleFilters';
import { get, post } from '../pages/api/ApiCalls';
import './TaskSavedViews.css';

export type SavedDefinition = { search?: string; filter?: string; stage?: string; per_page?: number; assignee_id?: string; schedule?: string; priority?: string; status?: string; sort?: string; direction?: 'asc' | 'desc'; secondary_sort?: string; secondary_direction?: 'asc' | 'desc'; group?: boolean; group_by?: 'none' | 'schedule' | 'progress' | 'priority' | 'assignee' | 'due_date'; rules?: TaskRule[]; rule_mode?: TaskRuleMode; layout?: { hidden: string[]; order: string[]; compact: boolean; pinned?: boolean; pinnedAssignee?: boolean; widths?: Record<string, number> } };
type SavedView = { id: number; owner_id: number; name: string; visibility: 'personal' | 'shared'; definition: SavedDefinition };

export default function TaskSavedViews({ workspace, team, definition, onApply, canShare = false, layoutKey }: {
    workspace?: number;
    team?: number;
    definition: SavedDefinition;
    onApply: (definition: SavedDefinition) => void;
    canShare?: boolean;
    layoutKey?: string;
}) {
    const [views, setViews] = useState<SavedView[]>([]);
    const [selected, setSelected] = useState('');
    const [open, setOpen] = useState(false);
    const [removing, setRemoving] = useState(false);
    const [name, setName] = useState('');
    const [shared, setShared] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const sequence = useRef(0);
    const scope = workspace ? `?workspace=${workspace}${team ? `&team=${team}` : ''}` : '';
    const actor = Number(localStorage.getItem('user_id'));
    const load = useCallback(async () => {
        const request = ++sequence.current;
        const result: any = await get(`task-saved-views${scope}`);
        if (request !== sequence.current) return;
        if (!result?.success || !Array.isArray(result.data)) { setViews([]); setSelected(''); setError('Unable to load saved views.'); return; }
        setError(''); setViews(result.data);
        setSelected(current => result.data.some((view: SavedView) => String(view.id) === current) ? current : '');
    }, [scope]);
    useEffect(() => { setViews([]); setSelected(''); void load(); return () => { sequence.current++; }; }, [load]);
    useEffect(() => { const refresh = () => void load(); window.addEventListener('taskorbit:data-changed', refresh); return () => window.removeEventListener('taskorbit:data-changed', refresh); }, [load]);
    const save = async (event: FormEvent) => {
        event.preventDefault();
        if (busy || !name.trim()) return;
        setBusy(true); setError('');
        try {
            let layout: SavedDefinition['layout'];
            try { if (layoutKey) layout = JSON.parse(localStorage.getItem(`taskorbit:table-layout:${localStorage.getItem('user_id') || 'guest'}:${layoutKey}`) || 'null') || undefined; } catch { /* Keep the filter view when local layout is unavailable. */ }
            const result: any = await post('task-saved-views', { workspace, team, name: name.trim(), visibility: shared && canShare ? 'shared' : 'personal', definition: { ...definition, ...(layout ? { layout } : {}) } });
            if (!result?.success) { setError(result?.message || Object.values(result?.errors || {}).flat().join(' ') || 'Unable to save this view.'); return; }
            setOpen(false); setName(''); setShared(false); await load(); setSelected(String(result.data.id));
        } catch { setError('Unable to save this view.'); }
        finally { setBusy(false); }
    };
    const remove = async () => {
        if (busy || !selected) return;
        setBusy(true); setError('');
        try {
            const result: any = await post(`task-saved-views/${selected}/remove`, { workspace, team });
            if (!result?.success) { setError(result?.message || 'Unable to remove this view.'); return; }
            setSelected(''); setRemoving(false); await load();
        } catch { setError('Unable to remove this view.'); }
        finally { setBusy(false); }
    };
    const current = views.find(view => String(view.id) === selected);
    return <div className="task-saved-views">
        <Bookmark size={16} aria-hidden="true" />
        <SelectField aria-label="Saved task views" value={selected} onChange={event => { const id = event.target.value; setSelected(id); const view = views.find(item => String(item.id) === id); if (view) { onApply(view.definition); if (layoutKey && view.definition.layout) { localStorage.setItem(`taskorbit:table-layout:${localStorage.getItem('user_id') || 'guest'}:${layoutKey}`, JSON.stringify(view.definition.layout)); window.dispatchEvent(new CustomEvent('taskorbit:table-layout', { detail: { key: layoutKey, layout: view.definition.layout } })); } } }}>
            <option value="">Current filters</option>{views.map(view => <option key={view.id} value={view.id}>{view.name}{view.visibility === 'shared' ? (team ? ' · Team' : ' · Workspace') : ''}</option>)}
        </SelectField>
        <button type="button" className="btn btn-outline-secondary" onClick={() => { setError(''); setOpen(true); }}><Plus size={15} /> Save view</button>
        {(current?.owner_id === actor || (current?.visibility === 'shared' && canShare)) && <button type="button" className="orbit-icon-button" aria-label={`Remove saved view ${current.name}`} data-orbit-tooltip="Remove saved view" onClick={() => { setError(''); setRemoving(true); }}><Trash2 size={16} /></button>}
        {error && !open && !removing && <span role="alert" className="task-saved-error">{error}</span>}
        <Dialog transition open={open} onClose={() => { if (!busy) setOpen(false); }} className="task-saved-dialog"><div className="task-saved-backdrop" aria-hidden="true" /><DialogPanel className="task-saved-panel"><header><span><Bookmark size={18} /></span><DialogTitle>Save this view</DialogTitle><button type="button" className="orbit-icon-button" aria-label="Close saved view" onClick={() => setOpen(false)}><X size={18} /></button></header><form onSubmit={save}><p>Keep your current filters and sorting for quick access.</p><label htmlFor="task-view-name">View name</label><input id="task-view-name" className="form-input" required maxLength={80} minLength={2} value={name} onChange={event => setName(event.target.value)} placeholder="e.g. This week's priorities" />{canShare && <label className="task-saved-share"><input type="checkbox" checked={shared} onChange={event => setShared(event.target.checked)} /> Share with this {team ? 'team' : 'workspace'}</label>}{error && <p role="alert" className="task-saved-error">{error}</p>}<footer><button type="button" className="btn btn-outline-secondary" onClick={() => setOpen(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy || name.trim().length < 2}>{busy ? 'Saving…' : 'Save view'}</button></footer></form></DialogPanel></Dialog>
        <Dialog transition open={removing} onClose={() => { if (!busy) setRemoving(false); }} className="task-saved-dialog"><div className="task-saved-backdrop" aria-hidden="true" /><DialogPanel className="task-saved-panel"><header><span><Trash2 size={18} /></span><DialogTitle>Remove saved view?</DialogTitle><button type="button" className="orbit-icon-button" aria-label="Close confirmation" onClick={() => setRemoving(false)}><X size={18} /></button></header><div className="task-saved-confirm"><p>Remove “{current?.name}” from saved views? Tasks and schedules stay as they are.</p>{error && <p role="alert" className="task-saved-error">{error}</p>}<footer><button type="button" className="btn btn-outline-secondary" onClick={() => setRemoving(false)}>Cancel</button><button type="button" className="btn btn-outline-danger" disabled={busy} onClick={() => void remove()}>{busy ? 'Removing…' : 'Remove view'}</button></footer></div></DialogPanel></Dialog>
    </div>;
}
