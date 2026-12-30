import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { useEffect, useRef, useState } from 'react';
import { get, post } from '../pages/api/ApiCalls';
import DateField from './DateField';
import { useRealtimeForm, useWorkspaceAccount } from './Workspace';
import { Avatar, useAccountPhoto } from './AccountPhoto';
import { Plus, Trash2, X } from './Icons';

type Range = { start: string; end: string };
type Result = { success: boolean; data?: { ranges: Range[]; pause: boolean }; message?: string };
const empty = () => ({ start: '', end: '' });

export default function AccountAbsence({ close }: { close: () => void }) {
    const account = localStorage.getItem('user_id');
    const { name } = useWorkspaceAccount();
    const photo = useAccountPhoto();
    const [ranges, setRanges] = useState<Range[]>();
    const [pause, setPause] = useState(false);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const revision = useRef(0);
    const clock = new Date();
    const today = new Date(clock.getTime() - clock.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

    async function load() {
        const token = ++revision.current;
        const result = await get('account/absence') as Result | undefined;
        if (token !== revision.current || account !== localStorage.getItem('user_id')) return;
        if (!result?.success || !result.data) {
            setRanges(undefined);
            setError('Unable to load your dates.');
            return;
        }
        setRanges(result.data.ranges?.length ? result.data.ranges : [empty()]);
        setPause(result.data.pause ?? false);
        setError('');
    }
    const live = useRealtimeForm(load, 'absence-' + account);
    useEffect(() => {
        void load();
        return () => { revision.current++; };
    }, [account]);
    async function save() {
        if (!ranges || saving || account !== localStorage.getItem('user_id')) return;
        setSaving(true);
        const result = await post('account/absence', {
            ranges,
            pause_timezone: pause ? Intl.DateTimeFormat().resolvedOptions().timeZone : null,
        }) as Result | undefined;
        setSaving(false);
        if (!result?.success) return setError(result?.message || 'Could not save your dates. Try again.');
        live.markSaved();
        close();
    }
    function change(value: Range[]) {
        revision.current++;
        live.markDirty();
        setError('');
        setRanges(value);
    }
    const past = ranges?.filter(range => range.end && range.end < today) || [];
    const invalid = ranges?.some(range => !range.start || !range.end || range.start > range.end);
    function remove(target: Range) {
        change((ranges || []).filter(range => range !== target));
    }
    return <Dialog open onClose={() => !saving && close()} className="orbit-absence-dialog">
        <div className="orbit-absence-wrap">
            <DialogPanel className="orbit-absence orbit-form-surface">
                <header><DialogTitle>Set out of office</DialogTitle><button type="button" aria-label="Close" disabled={saving} onClick={close}><X /></button></header>
                {live.notice}
                {error && <p role="alert">{error} {!ranges && <button type="button" onClick={load}>Retry</button>}</p>}
                {ranges ? <>
                    <div className="absence-list">
                        {ranges.map((range, index) => past.includes(range) ? null : <div className="orbit-absence-dates" key={index}>
                            <label>First day<DateField value={range.start} disabled={saving} onChange={event => change(ranges.map(row => row === range ? { ...row, start: event.target.value } : row))} /></label>
                            <label>Last day<DateField min={range.start || undefined} value={range.end} disabled={saving} onChange={event => change(ranges.map(row => row === range ? { ...row, end: event.target.value } : row))} /></label>
                            <button type="button" aria-label="Remove date range" disabled={saving} onClick={() => remove(range)}><Trash2 size={16} /></button>
                        </div>)}
                        <button type="button" disabled={saving || ranges.length >= 24} onClick={() => change([...ranges, empty()])}><Plus size={14} /> Add date range</button>
                        <details><summary>Past ({past.length})</summary>{past.map(range => <div key={range.start}>{range.start} – {range.end} <button disabled={saving} onClick={() => remove(range)}>Remove</button></div>)}</details>
                    </div>
                    <div><p>How you’ll appear when you’re out of office</p><div className="absence-person"><Avatar name={name} source={photo} />{name} · Away</div></div>
                    <footer>
                        <label><input type="checkbox" checked={pause} disabled={saving} onChange={event => { change(ranges); setPause(event.target.checked); }} /> Pause team task alerts and reminders</label>
                        <button type="button" className="btn btn-outline-secondary" disabled={saving} onClick={close}>Cancel</button>
                        <button type="button" className="btn btn-primary" disabled={saving || !!live.notice || invalid} onClick={save}>Save</button>
                    </footer>
                </> : !error && <p role="status">Loading dates…</p>}
            </DialogPanel>
        </div>
    </Dialog>;
}
