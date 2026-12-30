import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { useState, type FormEvent } from 'react';
import { CalendarDays, CheckSquare, ClipboardList, FileText, Plus, X } from './Icons';
import { Hash } from './Icons';
import { post } from '../pages/api/ApiCalls';

export type FieldScope = { workspace?: number; team?: number; onSaved: () => void };
type Props = {
    scope?: FieldScope;
    labels: Record<string, string>;
    hidden: string[];
    accessor: string;
    original: string;
    onClose: () => void;
    onShow: (key: string) => void;
    onRename: (title: string) => void;
};
const types = [
    ['text', 'Text', FileText], ['number', 'Number', Hash], ['date', 'Date', CalendarDays], ['select', 'Dropdown', ClipboardList], ['checkbox', 'Checkbox', CheckSquare],
] as const;

export default function TaskColumnEditor({ scope, labels, hidden, accessor, original, onClose, onShow, onRename }: Props) {
    const [name, setName] = useState(labels[accessor] || '');
    const [type, setType] = useState('');
    const [options, setOptions] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (busy) return;
        const title = name.trim();
        if (!title) return setError('Enter a column name.');
        if (Object.entries(labels).some(([key, label]) => key !== accessor && label.toLowerCase() === title.toLowerCase())) return setError('This name is already in use.');
        if (accessor) return onRename(title === original ? '' : title);
        if (!scope || !type) return;
        const choices = type === 'select' ? [...new Set(options.split('\n').map(value => value.trim()).filter(Boolean))] : [];
        if (type === 'select' && !choices.length) return setError('Add at least one choice.');
        setBusy(true);
        setError('');
        try {
            const result: any = await post('task-resources/fields', { workspace: scope.workspace || null, team: scope.team || null, name: title, type, required: false, options: choices, expected_version: 0 });
            if (!result?.success) return setError(String(Object.values(result?.errors || {}).flat()[0] || result?.message || 'Unable to create the field.'));
            scope.onSaved();
            onShow(`custom_${result.data.id}`);
        } catch { setError('Unable to add the field. Check your connection and permissions.'); }
        finally { setBusy(false); }
    };
    return <Dialog open onClose={() => { if (!busy) onClose(); }} className="task-table-preview-dialog">
        <div className="task-table-preview-backdrop" />
        <DialogPanel className="task-table-preview-panel task-column-editor">
            <header><DialogTitle>{accessor ? 'Rename column' : 'Add column'}</DialogTitle>
                <button type="button" aria-label="Close column editor" disabled={busy} onClick={onClose}><X size={16} /></button></header>
            <form onSubmit={submit}>
                {!accessor && !type && <>
                    {hidden.length > 0 && <><strong>Show existing columns</strong><div className="task-field-kinds">{hidden.map(key =>
                        <button type="button" key={key} onClick={() => onShow(key)}><Plus size={15} />{labels[key]}</button>)}</div></>}
                    {scope && <><strong>Create a custom field</strong><div className="task-field-kinds">{types.map(([key, label, Glyph]) =>
                        <button type="button" key={key} onClick={() => setType(key)}><Glyph size={17} />{label}</button>)}</div></>}
                </>}
                {(accessor || type) && <>
                    <label>Column name<input autoFocus required maxLength={80} value={name} disabled={busy} onChange={event => setName(event.target.value)} /></label>
                    {type === 'select' && <label>Choices<textarea rows={4} required placeholder="One choice per line" value={options} disabled={busy} onChange={event => setOptions(event.target.value)} /></label>}
                    <p>{accessor ? 'Changes this label in your browser only.' : scope?.team ? 'This field will be available on tasks in this team.' : 'This field will be available on your personal tasks.'}</p>
                    {error && <p role="alert">{error}</p>}
                    <footer>
                        {accessor && labels[accessor] !== original && <button type="button" onClick={() => onRename('')}>Reset name</button>}
                        <button type="button" disabled={busy} onClick={() => { if (accessor) onClose(); else { setType(''); setError(''); } }}>{accessor ? 'Cancel' : 'Back'}</button>
                        <button type="submit" disabled={busy}>{busy ? 'Saving…' : accessor ? 'Rename' : 'Add column'}</button>
                    </footer>
                </>}
            </form>
        </DialogPanel>
    </Dialog>;
}
