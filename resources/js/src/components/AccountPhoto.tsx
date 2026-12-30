import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Api } from '../pages/api/Api';

let photo = '';
let owner = '';
let revision = 0;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export function publishPhoto(id: string, value?: string | null) {
    if (id !== localStorage.getItem('user_id')) return;
    owner = id;
    photo = value || '';
    revision++;
    listeners.forEach(listener => listener());
}
export function photoRevision() { return revision; }
export function useAccountPhoto() {
    return useSyncExternalStore(subscribe, () => owner === localStorage.getItem('user_id') ? photo : '');
}
export function Avatar({ name, source }: { name: string; source?: string | null }) {
    const [failed, setFailed] = useState('');
    const url = source?.startsWith('account/profile/photo/') ? Api + source : source?.startsWith('https://') ? source : '';
    const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
    return <span className="orbit-avatar" aria-hidden="true">{url && failed !== url
        ? <img referrerPolicy="no-referrer" alt="" src={url} onError={() => setFailed(url)} />
        : initials || '?'}</span>;
}
export default function AccountPhoto({ name }: { name: string }) {
    const source = useAccountPhoto();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [confirm, setConfirm] = useState(false);
    const pending = useRef<AbortController>();
    const user = localStorage.getItem('user_id') || '';
    useEffect(() => () => pending.current?.abort(), []);
    const change = async (file?: File) => {
        if (busy) return;
        if (file && (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 2097152)) {
            setError('Choose a JPG, PNG or WebP file up to 2 MB.');
            return;
        }
        const controller = new AbortController();
        pending.current = controller;
        const form = new FormData();
        form.append('action', file ? 'replace' : 'remove');
        form.append('expected_photo', source);
        if (file) form.append('photo', file);
        setBusy(true);
        setError('');
        try {
            const response = await fetch(Api + 'account/profile/photo', {
                method: 'POST', body: form, signal: controller.signal, credentials: 'same-origin',
                headers: { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '' },
            });
            const body = await response.json();
            if (!response.ok || !body.success) {
                if (response.status === 409) window.dispatchEvent(new Event('taskorbit:data-changed'));
                setError(body.errors?.photo?.[0] || body.message || 'Could not save your photo.');
                return;
            }
            publishPhoto(user, body.avatar_url);
            setConfirm(false);
        } catch {
            if (!controller.signal.aborted) setError('Could not save your photo. Try again.');
        } finally { if (!controller.signal.aborted) setBusy(false); }
    };
    return <div className="settings-photo" aria-busy={busy}>
        <Avatar name={name} source={source} />
        <div>
            <input id="account-photo-file" type="file" hidden accept="image/jpeg,image/png,image/webp" disabled={busy}
                onChange={event => { const file = event.target.files?.[0]; if (file) void change(file); event.target.value = ''; }} />
            {confirm ? <><button type="button" disabled={busy} onClick={() => void change()}>Confirm removal</button>
                <button type="button" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button></> : <>
                <button type="button" disabled={busy} onClick={() => document.getElementById('account-photo-file')?.click()}>Upload new photo</button>
                {source && <button type="button" disabled={busy} onClick={() => setConfirm(true)}>Remove photo</button>}</>}
            <p role="status">{busy ? 'Saving photo…' : confirm ? 'Remove your photo from TaskOrbit?' : 'JPG, PNG or WebP · Up to 2 MB'}</p>
            {error && <p role="alert">{error}</p>}
        </div>
    </div>;
}
