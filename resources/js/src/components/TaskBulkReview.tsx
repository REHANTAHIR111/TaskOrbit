import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { AlertTriangle, CheckSquare, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import './TaskBulkReview.css';

export type BulkReviewItem = { id: number | string; name: string; detail?: string; blocked?: string };
export type BulkReviewChoice = { key: string; label: string; description: string; danger?: boolean };

export default function TaskBulkReview({ open, onClose, items, title, description, choices, onAction }: {
    open: boolean;
    onClose: () => void;
    items: BulkReviewItem[];
    title: string;
    description: string;
    choices: BulkReviewChoice[];
    onAction: (key: string) => Promise<{ success: boolean; message?: string }>;
}) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    useEffect(() => { if (!open) { setBusy(false); setError(''); } }, [open]);
    const blocked = items.filter(item => item.blocked);
    const act = async (key: string) => {
        if (busy || !items.length || blocked.length) return;
        setBusy(true); setError('');
        try {
            const result = await onAction(key);
            if (result.success) onClose();
            else setError(result.message || 'No selected tasks were changed. Review the list and try again.');
        } catch { setError('Unable to apply this action. Your selection is still available.'); }
        finally { setBusy(false); }
    };
    return <Dialog transition open={open} onClose={() => { if (!busy) onClose(); }} className="task-bulk-review">
        <div className="task-bulk-review-backdrop" aria-hidden="true" />
        <DialogPanel className="task-bulk-review-panel">
            <header><span className="task-bulk-review-icon"><CheckSquare size={20} /></span><div><small>BULK ACTION PREVIEW</small><DialogTitle>{title}</DialogTitle></div><button type="button" className="orbit-icon-button" aria-label="Close bulk review" disabled={busy} onClick={onClose}><X size={19} /></button></header>
            <div className="task-bulk-review-body"><p>{description}</p><div className="task-bulk-review-count">{items.length} selected task{items.length === 1 ? '' : 's'}{blocked.length > 0 && <span><AlertTriangle size={14} /> {blocked.length} cannot be changed</span>}</div>
                <ul>{items.map(item => <li key={item.id}><span className="task-bulk-review-row-icon"><CheckSquare size={15} /></span><div><strong>{item.name}</strong><small>#{item.id}{item.detail ? ` · ${item.detail}` : ''}</small>{item.blocked && <em>{item.blocked}</em>}</div></li>)}</ul>
                {error && <div className="task-bulk-review-error" role="alert">{error}</div>}
            </div>
            <footer><button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={onClose}>Cancel</button>{choices.map(choice => <button key={choice.key} type="button" className={choice.danger ? 'btn btn-outline-danger' : 'btn btn-primary'} disabled={busy || !items.length || blocked.length > 0} onClick={() => void act(choice.key)}>{busy ? 'Applying…' : choice.label}</button>)}</footer>
            {choices.length > 0 && <div className="task-bulk-review-notes">{choices.map(choice => <p key={choice.key}><strong>{choice.label}:</strong> {choice.description}</p>)}</div>}
        </DialogPanel>
    </Dialog>;
}
