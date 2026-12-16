import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Paperclip } from 'lucide-react';
import { Api } from '../pages/api/Api';
import './TaskAttachments.css';

type Attachment = { id: number; original_name: string; size: number };
export default function TaskAttachments({ taskId, readOnly = false }: { taskId: number; readOnly?: boolean }) {
    const [files, setFiles] = useState<Attachment[] | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const endpoint = `${Api}task/${taskId}/attachments`;
    const sequence = useRef(0);
    const scope = useRef(endpoint); scope.current = endpoint;
    const headers = { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '' };
    const load = async () => {
        if (scope.current !== endpoint) return;
        const request = ++sequence.current;
        try { const response = await fetch(endpoint, { headers }); const data = await response.json(); if (request !== sequence.current || scope.current !== endpoint) return; if (!response.ok || !data.success) throw new Error(); setFiles(data.data); setError(''); }
        catch { if (request === sequence.current && scope.current === endpoint) { setFiles([]); setError('Unable to load attachments.'); } }
    };
    useEffect(() => { setFiles(null); void load(); const refresh = () => { void load(); }; window.addEventListener('taskorbit:data-changed', refresh); return () => { sequence.current++; window.removeEventListener('taskorbit:data-changed', refresh); }; }, [endpoint]);
    const upload = async (event: ChangeEvent<HTMLInputElement>) => {
        const chosen = Array.from(event.target.files || []); event.target.value = '';
        if (!chosen.length) return;
        setBusy(true); setError('');
        try {
            for (const file of chosen) {
                const body = new FormData(); body.append('file', file);
                const response = await fetch(endpoint, { method: 'POST', headers, body });
                const data = await response.json();
                if (!response.ok || !data.success) throw new Error(data.message || `Unable to upload ${file.name}.`);
            }
            await load();
        } catch (failure) { await load(); setError(failure instanceof Error ? failure.message : 'Upload failed.'); }
        finally { setBusy(false); }
    };
    const remove = async (file: Attachment) => {
        if (!window.confirm(`Remove ${file.original_name}?`)) return;
        setBusy(true);
        try { const response = await fetch(`${endpoint}/${file.id}`, { method: 'DELETE', headers }); if (!response.ok) throw new Error(); await load(); }
        catch { setError('Unable to remove the attachment.'); } finally { setBusy(false); }
    };
    return <section className="task-attachments"><h4><Paperclip size={16} /> Attachments</h4><p>Images and documents, up to 10 MB each.</p>{error && <p role="alert">{error}</p>}{files === null ? <p role="status">Loading attachments…</p> : files.length ? <ul>{files.map(file => <li key={file.id}><a href={`${endpoint}/${file.id}`}>{file.original_name}</a><span>{Math.ceil(file.size / 1024)} KB</span>{!readOnly && <button type="button" disabled={busy} onClick={() => void remove(file)}>Remove</button>}</li>)}</ul> : <p>No files attached yet.</p>}{!readOnly && <label className="btn btn-outline-secondary">{busy ? 'Uploading…' : 'Add files'}<input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx" disabled={busy} onChange={event => void upload(event)} hidden /></label>}</section>;
}
