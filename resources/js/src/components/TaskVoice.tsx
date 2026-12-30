import { useEffect, useRef, useState } from 'react';
import { MicrophoneIcon } from '@phosphor-icons/react/dist/csr/Microphone';
import { FileUp, Trash2, ChevronDown, Square, Check } from './Icons';
import SelectField from './SelectField';
import { taskVoiceDraft } from './taskVoiceDraft';
import './TaskVoice.css';

type Props = {
    timeZone?: string;
    disabled?: boolean;
    onBusy: (value: boolean) => void;
    onAttachment?: (file: File | null) => void;
    onApply: (draft: ReturnType<typeof taskVoiceDraft>) => void;
};
const limit = 300;
const speechLanguages: Record<string, string> = { hi: 'Hindi', ur: 'Urdu', en: 'English', hindi: 'Hindi', urdu: 'Urdu', english: 'English' };
const formats = '.mp3,.mp4,.m4a,.webm,.ogg,.wav,.aac,.flac';
const attachable = /\.(webm|mp3|wav|ogg|m4a|mp4|aac|flac)$/i;

export default function TaskVoice({ timeZone, disabled, onApply, onAttachment, onBusy }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const recorder = useRef<MediaRecorder | null>(null);
    const worker = useRef<Worker | null>(null);
    const workerEntry = useRef('');
    const stopWorker = () => {
        worker.current?.terminate();
        worker.current = null;
        if (workerEntry.current) URL.revokeObjectURL(workerEntry.current);
        workerEntry.current = '';
    };
    const job = useRef(0);
    const [phase, setPhase] = useState<'idle' | 'permission' | 'recording' | 'transcribing'>('idle');
    const [seconds, setSeconds] = useState(0);
    const [file, setFile] = useState<File | null>(null);
    const [url, setUrl] = useState('');
    const [language, setLanguage] = useState('');
    const [attached, setAttached] = useState(false);
    const [text, setText] = useState('');
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const [applied, setApplied] = useState(false);
    const busy = phase !== 'idle';
    const latest = useRef({ onApply, timeZone, disabled });
    latest.current = { onApply, timeZone, disabled };
    const draft = taskVoiceDraft(text, timeZone);

    useEffect(() => {
        if (!file) { setUrl(''); return; }
        const objectUrl = URL.createObjectURL(file);
        setUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [file]);
    useEffect(() => {
        if (phase !== 'recording') return;
        const start = Date.now();
        const timer = window.setInterval(() => {
            setSeconds(Math.floor((Date.now() - start) / 1000));
            if (Date.now() - start >= limit * 1000 && recorder.current?.state === 'recording') recorder.current.stop();
        }, 500);
        return () => window.clearInterval(timer);
    }, [phase]);
    useEffect(() => {
        onBusy(busy);
        return () => onBusy(false);
    }, [busy, onBusy]);
    useEffect(() => () => {
        job.current++;
        stopWorker();
        const capture = recorder.current;
        if (capture?.state === 'recording') capture.stop();
        capture?.stream.getTracks().forEach(track => track.stop());
    }, []);

    const changeFile = (next: File | null) => {
        if (next && (!attachable.test(next.name) || !next.size || next.size > 10 * 1024 * 1024)) {
            setError('Choose a supported audio file up to 10 MB.');
            return;
        }
        setFile(next);
        setAttached(false);
        onAttachment?.(null);
        setError('');
        setMessage('');
        setApplied(false);
    };
    const cancel = () => {
        job.current++;
        stopWorker();
        setPhase('idle');
        setMessage('');
    };
    const record = async () => {
        const current = ++job.current;
        setError('');
        setMessage('');
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
            setError('Recording requires HTTPS or localhost and a supported browser. You can choose a voice file instead.');
            return;
        }
        setPhase('permission');
        let stream: MediaStream | undefined;
        try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            if (current !== job.current) { stream.getTracks().forEach(track => track.stop()); return; }
            const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
            const capture = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32000 });
            recorder.current = capture;
            const chunks: Blob[] = [];
            capture.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
            capture.onerror = () => {
                capture.stream.getTracks().forEach(track => track.stop());
                if (job.current === current) { cancel(); setError('Recording stopped unexpectedly. Try again.'); }
            };
            capture.onstop = () => {
                capture.stream.getTracks().forEach(track => track.stop());
                if (job.current !== current) return;
                recorder.current = null;
                setPhase('idle');
                const type = capture.mimeType || chunks[0]?.type || 'audio/webm';
                const extension = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
                const recording = new File(chunks, 'voice-' + Date.now() + '.' + extension, { type });
                changeFile(recording);
                if (recording.size && recording.size <= 10 * 1024 * 1024) void transcribe(recording);
            };
            capture.start(1000);
            setSeconds(0);
            setPhase('recording');
        } catch {
            stream?.getTracks().forEach(track => track.stop());
            if (current !== job.current) return;
            setPhase('idle');
            setError('Could not access the microphone. Check permission or choose a file.');
        }
    };
    const transcribe = async (clip: File) => {
        const current = ++job.current;
        setPhase('transcribing');
        setError('');
        setMessage('Reading audio…');
        const fail = (reason: string) => {
            if (current !== job.current) return;
            cancel();
            setError(reason);
        };
        let samples: Float32Array;
        try {
            const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await clip.arrayBuffer());
            if (current !== job.current) return;
            if (audio.duration > limit + 1) return fail('Choose an audio clip up to five minutes long.');
            samples = new Float32Array(audio.length);
            for (let channel = 0; channel < audio.numberOfChannels; channel++) {
                const source = audio.getChannelData(channel);
                for (let i = 0; i < samples.length; i++) samples[i] += source[i] / audio.numberOfChannels;
            }
            if (!samples.some(sample => Math.abs(sample) > 0.001)) return fail('The recording is silent. Check your microphone and try again.');
        } catch {
            return fail('This browser could not decode the audio. Try a WAV or MP3 file, or record again.');
        }

        setMessage('Loading local speech model…');
        try {
            const { default: entry } = await import('./taskVoice.worker?worker&url');
            if (current !== job.current) return;
            const script = new URL(entry, document.baseURI);
            // Laravel and Vite can run on separate ports. Start the worker on the page's
            // origin and let the module loader fetch Vite's entry using normal CORS.
            if (script.origin !== window.location.origin) {
                const bootstrap = new Blob(['import ' + JSON.stringify(script.href) + ';'], { type: 'text/javascript' });
                workerEntry.current = URL.createObjectURL(bootstrap);
            }
            const engine = new Worker(workerEntry.current || script.href, { type: 'module' });
            worker.current = engine;
            engine.onerror = () => fail('The local speech engine failed to load. Check your connection and retry Transcribe.');
            engine.onmessage = ({ data }) => {
                if (current !== job.current) return;
                if (data.error) return fail(data.error);
                if (data.text) {
                    const transcript = data.text.trim();
                    const result = taskVoiceDraft(transcript, latest.current.timeZone);
                    const spoken = speechLanguages[data.language] || data.language;
                    const prefix = (language ? 'Transcribed in ' : 'Detected ') + spoken + '. ';
                    setText(transcript);
                    cancel();
                    const apply = result.hasTaskDetails && !latest.current.disabled;
                    if (apply) latest.current.onApply(result);
                    setApplied(apply);
                    if (!result.hasTaskDetails) setMessage(prefix + 'No clear task details found. Check the transcript or change the language and retry. Fields unchanged.');
                    else setMessage(prefix + (apply ? 'Review the task details and schedule before saving.' : 'Review the transcript and apply it when ready.'));
                } else if (data.detecting) setMessage('Detecting speech language on this device…');
                else if (data.processing) setMessage('Transcribing ' + (speechLanguages[data.language] || data.language) + ' on this device…');
                else if (data.file) setMessage('Loading ' + (data.file.includes('encoder') ? 'encoder' : 'decoder') + ' · ' + data.progress + '%');
            };
            engine.postMessage({ samples, language }, [samples.buffer]);
        } catch {
            fail('Could not start the local speech engine. Retry Transcribe or reload TaskOrbit.');
        }
    };
    return <details className="task-voice" onToggle={event => { if (busy && !event.currentTarget.open) event.currentTarget.open = true; }}>
        <summary><MicrophoneIcon size={16} weight="fill" /> Voice & transcript <ChevronDown size={14} /></summary>
        <fieldset disabled={disabled}>
            <p>Stop recording to fill task fields locally. First use downloads a speech model. Up to 5 minutes, 10 MB.</p>
            <div className="voice-actions">
                <SelectField aria-label="Speech language" value={language} onChange={event => setLanguage(event.target.value)} disabled={busy}>
                    <option value="">Auto-detect language</option><option value="english">English only</option><option value="urdu">Urdu</option><option value="hindi">Hindi</option>
                </SelectField>
            </div>
            <p>{language === 'english' ? 'For English mixed with Urdu or Hindi, choose Auto-detect or the main spoken language.' : 'Try “Task name, Design review. Kal subah 10 baje se 11 baje tak. Description, Check the new layout.”'}</p>
            {!file && <div className="voice-actions">
                {phase === 'recording' ? <button type="button" className="btn voice-recording" onClick={() => recorder.current?.state === 'recording' && recorder.current.stop()}>
                    <Square size={13} /> Stop · {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                </button> : phase === 'permission' ? <button type="button" className="btn btn-outline-secondary" onClick={cancel}>Cancel microphone request</button> : <>
                    <button type="button" className="btn btn-outline-secondary" onClick={record}><MicrophoneIcon weight="fill" size={15} /> Record</button>
                    <button type="button" className="btn btn-outline-secondary" onClick={() => input.current?.click()}><FileUp size={15} /> Upload audio</button>
                    <input hidden ref={input} type="file" accept={formats} aria-label="Choose voice recording" onChange={event => {
                        const next = event.target.files?.[0];
                        if (next) changeFile(next);
                        event.target.value = '';
                    }} />
                </>}
            </div>}
            {file && <>
                <div className="voice-actions">
                    <audio src={url || undefined} controls preload="metadata" aria-label="Recording preview" />
                    <button type="button" className="orbit-icon-button" disabled={busy} aria-label="Remove recording" onClick={() => changeFile(null)}><Trash2 size={16} /></button>
                </div>
                <div className="voice-actions">
                    {busy ? <button type="button" className="btn btn-outline-secondary" onClick={cancel}>Cancel</button>
                        : <button type="button" className="btn btn-primary" onClick={() => transcribe(file)}>Transcribe</button>}
                </div>
                {onAttachment && (file.size <= 2 * 1024 * 1024 ?
                    <label className="voice-attach"><input type="checkbox" checked={attached} onChange={event => { setAttached(event.target.checked); onAttachment(event.target.checked ? file : null); }} />
                        Attach audio to this task when created</label>
                    : <p>Audio over 2 MB can be transcribed only.</p>)}
            </>}
            {message && <p role="status">{message}</p>}
            {error && <p role="alert">{error}</p>}
            <textarea className="form-textarea" aria-label="Voice transcript" rows={3} disabled={busy} value={text} dir="auto" placeholder="Review or paste a transcript, e.g. Prepare the report. High priority, 2 hours, due tomorrow."
                onChange={event => { setText(event.target.value); setApplied(false); setMessage(''); }} />
            {draft.description && <div className="voice-suggestions">
                {draft.startDate && <span>{draft.startDate}</span>}{draft.startTime && <span>{draft.startTime}{draft.endTime && ' – ' + draft.endTime}</span>}
                <span>{draft.name}</span>{draft.hours && <span>{draft.hours} h</span>}{draft.priority && <span>{draft.priority}</span>}{draft.dueDate && <span>{draft.dueDate}</span>}
            </div>}
            <div className="voice-actions">
                <button className="btn btn-outline-secondary" type="button" disabled={busy || !draft.description || applied} onClick={() => { onApply(draft); setApplied(true); }}>
                    <Check size={15} />{applied ? 'Applied' : 'Fill task fields'}
                </button>
                <p>Keeps manual entries. Say “Task name” and “Description” to separate them.</p>
            </div>
        </fieldset>
    </details>;
}
