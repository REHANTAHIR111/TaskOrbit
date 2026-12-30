import { uploadTaskFile } from './uploadTaskFile';
import Swal from 'sweetalert2';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Paperclip } from './Icons';
import { Api } from '../pages/api/Api';
import './TaskAttachments.css';

type Attachment = { id: number; original_name: string; size: number; version_number: number };
type AttachmentVersion = Attachment & { is_current: boolean; created_at: string };
export default function TaskAttachments({ taskId, readOnly = false }: { taskId: number; readOnly?: boolean }) {
    const [files, setFiles] = useState<Attachment[] | null>(null);
    const [progress, setProgress] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [versions, setVersions] = useState<Record<number, AttachmentVersion[]>>({});
    const endpoint = `${Api}task/${taskId}/attachments`;
    const sequence = useRef(0);
    const versionGeneration = useRef(0);
    const scope = useRef(endpoint); scope.current = endpoint;
    const headers = { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '' };
    const load = async () => {
        if (scope.current !== endpoint) return;
        const request = ++sequence.current;
        versionGeneration.current++;
        try { const response = await fetch(endpoint, { headers }); const data = await response.json(); if (request !== sequence.current || scope.current !== endpoint) return; if (!response.ok || !data.success) throw new Error(); setFiles(data.data); setVersions({}); setError(''); }
        catch { if (request === sequence.current && scope.current === endpoint) { setFiles([]); setError('Unable to load attachments.'); } }
    };
    useEffect(() => { setFiles(null); setVersions({}); void load(); const refresh = () => { void load(); }; window.addEventListener('taskorbit:data-changed', refresh); return () => { sequence.current++; versionGeneration.current++; window.removeEventListener('taskorbit:data-changed', refresh); }; }, [endpoint]);
    const showVersions = async (file: Attachment) => {
        if (versions[file.id]) { setVersions(current => { const next = { ...current }; delete next[file.id]; return next; }); return; }
        const generation = versionGeneration.current;
        try { const response = await fetch(`${endpoint}/${file.id}/versions`, { headers }); const result = await response.json(); if (generation !== versionGeneration.current || scope.current !== endpoint) return; if (!response.ok || !result.success) throw new Error(); setVersions(current => ({ ...current, [file.id]: result.data })); }
        catch { if (generation === versionGeneration.current && scope.current === endpoint) setError('Unable to load file versions.'); }
    };
    const replace = async (file: Attachment, event: ChangeEvent<HTMLInputElement>) => {
        const chosen = event.target.files?.[0]; event.target.value = ''; if (!chosen) return;
        setBusy(true); setError('');
        try { await uploadTaskFile(taskId, chosen, value => setProgress(value), file.id); setVersions({}); await load(); }
        catch (failure) { setError(failure instanceof Error ? failure.message : 'Unable to upload a new version.'); }
        finally { setBusy(false); setProgress(null); }
    };
    const upload = async (event: ChangeEvent<HTMLInputElement>) => {
        const chosen = Array.from(event.target.files || []); event.target.value = '';
        if (!chosen.length) return;
        setBusy(true); setError('');
        try {
            for (const file of chosen) {
                await uploadTaskFile(taskId, file, value => { if (scope.current === endpoint) setProgress(value); });
            }
            await load();
        } catch (failure) { await load(); setError(failure instanceof Error ? failure.message : 'Upload failed.'); }
        finally { setBusy(false); setProgress(null); }
    };
    const remove = async (file: Attachment) => {
        const result = await Swal.fire({ target: document.querySelector<HTMLElement>('.task-edit-drawer') || document.body, keydownListenerCapture: true, title: 'Remove attachment?', text: file.original_name, icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove file', cancelButtonText: 'Cancel' });
        if (!result.isConfirmed) return;
        setBusy(true);
        try { const response = await fetch(`${endpoint}/${file.id}`, { method: 'DELETE', headers }); if (!response.ok) throw new Error(); await load(); }
        catch { setError('Unable to remove the attachment.'); } finally { setBusy(false); setProgress(null); }
    };
    return <section className="task-attachments"><h4><Paperclip size={16} /> Attachments</h4><p>Images, audio and documents, up to 10 MB each.</p>{error && <p role="alert">{error}</p>}{progress !== null && <div className="advanced-upload-progress" role="progressbar" aria-label="File upload progress" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}><span>Uploading {progress}%</span><i style={{ width: `${progress}%` }} /></div>}{files === null ? <p role="status">Loading attachments…</p> : files.length ? <ul>{files.map(file => <li key={file.id}><a href={`${endpoint}/${file.id}`}>{file.original_name}</a><span>v{file.version_number} · {Math.ceil(file.size / 1024)} KB</span><button type="button" disabled={busy} onClick={() => void showVersions(file)}>History</button>{!readOnly && <label className="task-attachment-replace">New version<input type="file" accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.mp3,.wav,.ogg,.webm,.aac,.flac,.m4a,.mp4" disabled={busy} onChange={event => void replace(file, event)} hidden /></label>}{!readOnly && <button type="button" disabled={busy} onClick={() => void remove(file)}>Remove</button>}{versions[file.id] && <div className="task-attachment-versions">{versions[file.id].map(version => <a key={version.id} href={`${endpoint}/${version.id}`}>Version {version.version_number} · {version.original_name} · {new Date(version.created_at).toLocaleString()}</a>)}</div>}</li>)}</ul> : <p>No files attached yet.</p>}{!readOnly && <label className="btn btn-outline-secondary">{busy ? 'Uploading…' : 'Add files'}<input type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx,.mp3,.wav,.ogg,.webm,.aac,.flac,.m4a,.mp4" disabled={busy} onChange={event => void upload(event)} hidden /></label>}</section>;
}
