import { createPortal } from 'react-dom';
import { TableIcon } from '@phosphor-icons/react/dist/csr/Table';
import { FileTextIcon } from '@phosphor-icons/react/dist/csr/FileText';
import { FileArrowUpIcon } from '@phosphor-icons/react/dist/csr/FileArrowUp';
import { ArrowSquareOutIcon } from '@phosphor-icons/react/dist/csr/ArrowSquareOut';
import { FunnelSimpleIcon } from '@phosphor-icons/react/dist/csr/FunnelSimple';
import { ArrowsDownUpIcon } from '@phosphor-icons/react/dist/csr/ArrowsDownUp';
import { MagnifyingGlassIcon } from '@phosphor-icons/react/dist/csr/MagnifyingGlass';
import { SlidersHorizontalIcon } from '@phosphor-icons/react/dist/csr/SlidersHorizontal';
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogPanel, DialogTitle, Menu, MenuButton, MenuItems, MenuItem, Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { ImageIcon } from '@phosphor-icons/react/dist/csr/Image';
import { DotsThreeIcon } from '@phosphor-icons/react/dist/csr/DotsThree';
import { DownloadSimpleIcon } from '@phosphor-icons/react/dist/csr/DownloadSimple';
import { ArrowsInIcon } from '@phosphor-icons/react/dist/csr/ArrowsIn';
import { FileText, FileUp, LayoutDashboard, ListTodo, Paperclip, Plus, X } from './Icons';
import { get } from '../pages/api/ApiCalls';
import { Api } from '../pages/api/Api';
import './Knowledge.css';

type Kind = 'page' | 'table' | 'file' | 'link';
type Item = { id: number; title: string; kind: Kind; body?: string; version: number; author: string; image: boolean; created_at: string; can_delete: boolean };
type Grid = { columns: string[]; rows: string[][] };
const blankGrid = (): Grid => ({ columns: ['Name', 'Status'], rows: [['', '']] });
const labels = { page: 'Page', table: 'Table', file: 'Upload file', link: 'Cloud link' };
const providers = { google: 'Google Drive', microsoft: 'OneDrive / SharePoint', box: 'Box', dropbox: 'Dropbox' };
type CloudFile = { title: string; url: string };
function ProviderLogo({ source }: { source: string }) {
    return <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true">
        {source === 'Google Drive' ? <>
            <path fill="#00ac47" d="M1 21 11 3h10L11 21Z" /><path fill="#ffba00" d="M11 3h10l10 18H21Z" />
            <path fill="#2684fc" d="M1 21h30l-5 8H6Z" /><path fill="#00832d" d="m1 21 5 8 5-8Z" />
            <path fill="#ea4335" d="M21 21h10l-5 8Z" /><path fill="#0066da" d="M11 3h10l-5 9Z" />
        </> : source === 'Dropbox' ? <path fill="#1677ff" d="m8 3 8 5-8 5-8-5Zm16 0 8 5-8 5-8-5ZM8 13l8 5-8 5-8-5Zm16 0 8 5-8 5-8-5Zm-8 6 8 5-8 5-8-5Z" />
        : source === 'Box' ? <><rect width="32" height="32" rx="4" fill="#1677ff" /><text x="2" y="21" fontSize="16" fill="white" fontWeight="bold">box</text></>
        : <><circle cx="15" cy="14" r="10" fill="#0364b8" /><circle cx="9" cy="17" r="9" fill="#0078d4" /><circle cx="24" cy="18" r="8" fill="#1490df" /><path fill="#28a8ea" d="M3 24 21 13l10 9q-2 4-7 4H9Z" /></>}
    </svg>;
}

function gridOf(body?: string): Grid { return body ? JSON.parse(body) : blankGrid(); }

function Attachment({ item, endpoint, refresh }: { item: Item; endpoint: string; refresh: () => void }) {
    const url = Api + endpoint + '/' + item.id;
    const download = url + '/download';
    const preview = download + '?preview=1';
    const [action, setAction] = useState<'view' | 'delete' | null>(null);
    const [zoom, setZoom] = useState(0);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const photo = useRef<HTMLImageElement>(null);
    function fit() {
        const img = photo.current;
        const frame = img?.parentElement;
        if (!img?.naturalWidth || !frame) return;
        setZoom(Math.max(1, Math.floor(100 * Math.min(1, (frame.clientWidth - 32) / img.naturalWidth, (frame.clientHeight - 88) / img.naturalHeight))));
    }
    useEffect(() => {
        if (action !== 'view') return;
        window.addEventListener('resize', fit);
        return () => window.removeEventListener('resize', fit);
    }, [action]);
    async function remove() {
        setBusy(true);
        try {
            const response = await fetch(url, { method: 'DELETE', headers: { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '' } });
            if (!response.ok || !(await response.json()).success) throw new Error();
            setAction(null);
            refresh();
        } catch {
            setError('Could not delete this file. Check access and try again.');
        } finally { setBusy(false); }
    }
    const label = <><span className="knowledge-filename">{item.image ? <ImageIcon size={18} /> : <FileTextIcon size={18} />}
        <span><strong>{item.title}</strong><small>{item.author}</small></span></span>
        {item.image && <img loading="lazy" src={preview} alt="" />}</>;
    return <li className="knowledge-attachment">
        {item.image ? <button type="button" onClick={() => { setAction('view'); setError(''); setZoom(0); }}>{label}</button> : <a href={download}>{label}</a>}
        <Menu><MenuButton className="knowledge-more" aria-label={'Options for ' + item.title}><DotsThreeIcon size={22} weight="bold" /></MenuButton>
            <MenuItems anchor="bottom start" className="knowledge-options">
                <MenuItem><a href={download}>Download</a></MenuItem>
                {item.can_delete && <MenuItem><button type="button" onClick={() => { setAction('delete'); setError(''); }}>Delete</button></MenuItem>}
            </MenuItems>
        </Menu>
        <Dialog open={!!action} onClose={() => { if (!busy) setAction(null); }} className="knowledge-dialog">
            {action === 'view' ? <DialogPanel className="knowledge-viewer">
                <header><div><DialogTitle>{item.title}</DialogTitle><small>{new Date(item.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</small></div>
                    <div className="knowledge-zoom">
                        <button type="button" aria-label="Zoom out" onClick={() => setZoom(Math.max(1, zoom - 10))}>−</button>
                        <span>{zoom}%</span>
                        <button type="button" aria-label="Zoom in" onClick={() => setZoom(Math.min(400, zoom + 10))}>+</button>
                        <button type="button" aria-label="Fit to screen" onClick={fit}><ArrowsInIcon size={18} /></button>
                    </div>
                    <a href={download}><DownloadSimpleIcon size={17} /> Download</a>
                    <button type="button" aria-label="Close preview" onClick={() => setAction(null)}><X size={19} /></button>
                </header>
                <div className="knowledge-viewport">{error || <img ref={photo} alt={item.title} src={preview} onLoad={fit} onError={() => setError('Preview unavailable. Download the file to view it.')} style={{ width: zoom ? (photo.current?.naturalWidth || 0) * zoom / 100 : undefined }} />}</div>
            </DialogPanel> : <div className="knowledge-dialog-wrap knowledge-backdrop"><DialogPanel className="knowledge-confirm">
                <DialogTitle>Delete {item.title}?</DialogTitle><p>This permanently removes the attachment.</p>
                {error && <p role="alert">{error}</p>}
                <button className="btn btn-outline-secondary" disabled={busy} onClick={() => setAction(null)}>Cancel</button>
                <button className="btn btn-danger" disabled={busy} onClick={remove}>Delete</button>
            </DialogPanel></div>}
        </Dialog>
    </li>;
}

export default function Knowledge({ endpoint }: { endpoint: string }) {
    const [items, setItems] = useState<Item[]>([]);
    const [loading, setLoading] = useState(true);
    const [canWrite, setCanWrite] = useState(false);
    const [problem, setProblem] = useState('');
    const [explore, setExplore] = useState(false);
    const [category, setCategory] = useState<'page' | 'table'>('page');
    const [query, setQuery] = useState('');
    const [listMode, setListMode] = useState(false);
    const [kindFilter, setKindFilter] = useState<Kind | ''>('');
    const [sortByTitle, setSortByTitle] = useState(false);
    const [groupByType, setGroupByType] = useState(false);
    const [page, setPage] = useState(1);
    const [lastPage, setLastPage] = useState(1);
    const [revision, setRevision] = useState(0);
    const [dialog, setDialog] = useState<Kind | null>(null);
    const [provider, setProvider] = useState('');
    const [current, setCurrent] = useState<Item | null>(null);
    const [title, setTitle] = useState('');
    const [body, setBody] = useState('');
    const [grid, setGrid] = useState<Grid>(blankGrid);
    const [file, setFile] = useState<File | null>(null);
    const [saving, setSaving] = useState(false);
    const [notice, setNotice] = useState('');
    const [dirty, setDirty] = useState(false);
    const [newer, setNewer] = useState(false);
    const sequence = useRef(0);
    const input = useRef<HTMLInputElement>(null);
    const account = localStorage.getItem('user_id');
    const popup = useRef<Window | null>(null);
    const [cloudFiles, setCloudFiles] = useState<CloudFile[]>();
    useEffect(() => {
        if (!provider || dialog !== 'link' || !popup.current) return;
        const timer = window.setInterval(() => {
            if (popup.current?.closed) {
                popup.current = null;
                setNotice('The sign-in window closed. Select the provider to try again.');
            }
            if (!popup.current) window.clearInterval(timer);
        }, 800);
        return () => window.clearInterval(timer);
    }, [provider, dialog, notice]);
    useEffect(() => {
        function receive(event: MessageEvent) {
            if (!popup.current || event.source !== popup.current || event.origin !== window.location.origin || event.data?.type !== 'taskorbit:cloud') return;
            popup.current = null;
            if (account !== localStorage.getItem('user_id')) return;
            setCloudFiles(event.data.files);
            setNotice(event.data.error || '');
        }
        window.addEventListener('message', receive);
        return () => {
            window.removeEventListener('message', receive);
            popup.current?.close();
            popup.current = null;
        };
    }, [account, endpoint]);
    useEffect(() => {
        if (dialog !== 'link' || !provider) {
            popup.current?.close();
            popup.current = null;
            setCloudFiles(undefined);
        }
    }, [dialog, provider]);

    useEffect(() => {
        const refresh = async () => {
            const request = ++sequence.current;
            const result = await get(endpoint + '?page=' + page) as { success: boolean; can_write: boolean; data: { data: Item[]; last_page: number } } | undefined;
            if (request !== sequence.current || account !== localStorage.getItem('user_id')) return;
            setLoading(false);
            setCanWrite(Boolean(result?.success && result.can_write));
            setItems(result?.success ? result.data.data : []);
            setLastPage(result?.success ? result.data.last_page : 1);
            setProblem(result?.success ? '' : 'Knowledge is unavailable. Check your access or retry.');
        };
        void refresh();
        window.addEventListener('taskorbit:data-changed', refresh);
        return () => { sequence.current++; window.removeEventListener('taskorbit:data-changed', refresh); };
    }, [account, endpoint, page, revision]);

    function populate(item: Item) {
        setProvider(''); setCurrent(item); setTitle(item.title); setBody(item.body || '');
        setGrid(item.kind === 'table' ? gridOf(item.body) : blankGrid());
        setDirty(false); setNewer(false);
    }

    useEffect(() => {
        if (!current || !dialog) return;
        let active = true;
        let request = 0;
        const refresh = async () => {
            const check = ++request;
            const result = await get(endpoint + '/' + current.id) as { success: boolean; data: Item } | undefined;
            if (!active || check !== request || account !== localStorage.getItem('user_id')) return;
            if (!result?.success) {
                setDialog(null); setProblem('This item is no longer available.');
            } else if (result.data.version !== current.version) {
                if (dirty) setNewer(true);
                else populate(result.data);
            }
        };
        window.addEventListener('taskorbit:data-changed', refresh);
        return () => { active = false; window.removeEventListener('taskorbit:data-changed', refresh); };
    }, [account, endpoint, current, dialog, dirty]);

    function start(kind: Kind, source = '') {
        setCurrent(null); setTitle(''); setBody(''); setGrid(blankGrid()); setFile(null);
        setNotice(''); setNewer(false); setDirty(false); setProvider(source); setDialog(kind);
    }

    async function open(item: Item) {
        setNotice('');
        const result = await get(endpoint + '/' + item.id) as { success: boolean; data: Item } | undefined;
        if (account !== localStorage.getItem('user_id')) return;
        if (!result?.success) { setProblem('Could not open this item.'); return; }
        populate(result.data);
        setDialog(item.kind);
    }

    function connect(key: string, label: string) {
        start('link', label);
        setCloudFiles(undefined);
        popup.current?.close();
        popup.current = window.open(Api.replace(/api\/$/, '') + 'knowledge/connect/' + key, '_blank', 'width=560,height=720');
        if (!popup.current) setNotice('Allow pop-ups to open the provider sign-in window.');
    }

    async function save(upload?: File, selected?: CloudFile) {
        if (!dialog || saving || !canWrite || newer) return;
        const form = new FormData();
        form.set('kind', dialog);
        form.set('title', (selected?.title || upload?.name || title.trim()).slice(0, 160));
        if (current) form.set('version', String(current.version));
        if (dialog === 'file' && upload) form.set('file', upload);
        else form.set('body', selected?.url || (dialog === 'table' ? JSON.stringify(grid) : body.trim()));
        setSaving(true);
        setNotice('');
        try {
            const response = await fetch(Api + endpoint + (current ? '/' + current.id : ''), {
                method: 'POST', body: form,
                headers: { Accept: 'application/json', 'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '' },
            });
            const result = await response.json();
            if (!response.ok || !result.success) {
                if (response.status === 409) setNewer(true);
                setNotice(String(Object.values(result.errors || {}).flat()[0] || result.message || 'Could not save this item.'));
                return;
            }
            setDialog(null); setPage(1); setRevision(value => value + 1);
            setKindFilter(''); setQuery('');
        } catch {
            setNotice('Could not save this item. Try again.');
        } finally { setSaving(false); }
    }

    function choose(next?: File) {
        if (!next) return;
        if (next.size > 2 * 1024 * 1024) { setNotice('Choose a file up to 2 MB.'); return; }
        setFile(next);
        void save(next);
    }

    const visible = items.filter(item => (!explore || item.kind === category)
        && (!kindFilter || item.kind === kindFilter) && item.title.toLowerCase().includes(query.trim().toLowerCase()));
    if (sortByTitle) visible.sort((a, b) => a.title.localeCompare(b.title));
    const groups = groupByType ? (Object.keys(labels) as Kind[]).map(kind => ({
        label: labels[kind], items: visible.filter(item => item.kind === kind),
    })).filter(group => group.items.length) : [{ label: '', items: visible }];
    const readOnly = !canWrite || Boolean(current?.kind === 'link');
    const [tool, setTool] = useState('');
    const main = explore ? document.querySelector('.orbit-content') : null;
    const [rail, setRail] = useState<Element | null>(null);
    useEffect(() => {
        if (!main) { setRail(null); return; }
        const update = () => setRail(document.querySelector('.orbit-rail .orbit-navigation-frame[data-compact="false"]'));
        update();
        const shell = main.closest('.orbit-shell');
        const observer = new MutationObserver(update);
        if (shell) observer.observe(shell, { attributes: true, attributeFilter: ['data-compact'], childList: true });
        return () => observer.disconnect();
    }, [main]);
    const navigation = <nav className="knowledge-navigation" aria-label="Knowledge categories">
                    <strong className="knowledge-nav-label">Knowledge</strong>
                    {(['page', 'table'] as const).map(kind => <button type="button" key={kind} aria-pressed={explore && category === kind}
                        onClick={() => { setKindFilter(''); setQuery(''); setCategory(kind); setExplore(true); }}>{kind === 'page' ? <FileTextIcon size={16} /> : <TableIcon size={16} />}{labels[kind] + 's'}</button>)}
                    <strong className="knowledge-nav-label">Recent</strong>
                    {items.slice(0, 4).map(item => item.kind === 'file' ? <a key={item.id} href={Api + endpoint + '/' + item.id + '/download'}>{item.title}</a> : <button type="button" key={item.id} onClick={() => void open(item)}>{item.title}</button>)}
                    {!items.length && <p><FileTextIcon size={62} weight="thin" />Write it down, keep it connected, and turn ideas into action</p>}
                    {explore && <button type="button" className="knowledge-return" onClick={() => setExplore(false)}>← All knowledge</button>}
                </nav>;
    const content = <section className={explore ? 'orbit-knowledge knowledge-explorer' : 'orbit-knowledge'} aria-label="Knowledge">
        {explore && rail && createPortal(navigation, rail)}
        {!explore && <>
        <div className="knowledge-toolbar">
            {canWrite && <button className="btn btn-outline-secondary" type="button" onClick={() => start('file')}><Plus size={15} /> Add knowledge</button>}
            <div className="knowledge-tools">
                <label className="knowledge-filter"><FunnelSimpleIcon size={15} />{kindFilter ? labels[kindFilter] : 'Filter'}<select className="form-select" aria-label="Filter knowledge by type" value={kindFilter} onChange={event => setKindFilter(event.target.value as Kind | '')}>
                    <option value="">Filter by type</option>
                    {(Object.keys(labels) as Kind[]).map(kind => <option value={kind} key={kind}>{labels[kind]}</option>)}
                </select></label>
                <button type="button" aria-pressed={sortByTitle} onClick={() => setSortByTitle(value => !value)}><ArrowsDownUpIcon size={15} />Sort</button>
                <button type="button" aria-pressed={groupByType} onClick={() => setGroupByType(value => !value)}><TableIcon size={14} />Group</button>
                <div className="knowledge-layout-switch" role="group" aria-label="Knowledge layout">
                    <button type="button" aria-label="Grid" aria-pressed={!listMode} onClick={() => setListMode(false)}><LayoutDashboard size={16} /></button>
                    <button type="button" aria-label="List" aria-pressed={listMode} onClick={() => setListMode(true)}><ListTodo size={16} /></button>
                </div>
                <Popover><PopoverButton><SlidersHorizontalIcon size={16} />Options</PopoverButton>
                    <PopoverPanel anchor="bottom end" className="knowledge-options">{({ close }) => <>
                        <button type="button" onClick={() => { close(); setQuery(''); setKindFilter(''); setExplore(true); }}>Browse knowledge</button>
                        <button type="button" onClick={() => { close(); setKindFilter(''); setQuery(''); setGroupByType(false); setSortByTitle(false); setListMode(false); setTool(''); }}>Reset view</button>
                    </>}</PopoverPanel>
                </Popover>
                <button type="button" aria-label="Search knowledge" onClick={() => setTool(tool === 'search' ? '' : 'search')}><MagnifyingGlassIcon size={16} /></button>
                {(tool === 'search' || query) && <input autoFocus type="search" className="form-input" aria-label="Find knowledge" placeholder="Find knowledge" value={query} onChange={event => setQuery(event.target.value)} />}
            </div>
        </div>
        </>}
        {problem && <div className="orbit-notice" role="alert">{problem} <button type="button" className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>}
        {loading ? <p role="status">Loading knowledge…</p> : !problem && <>
            {!explore && !items.length ? <div className="knowledge-welcome">
                <svg aria-hidden="true" className="knowledge-folder" width="136" height="136" viewBox="0 0 136 136" stroke="#222" strokeLinejoin="round" fill="#fff">
                    <rect x="8" y="51" width="120" height="79" rx="6" />
                    <g transform="rotate(-15 38 40)">
                        <rect x="11" y="8" width="54" height="71" rx="2" />
                        {[20, 37, 54].map(y => <g key={y}><circle cx="21" cy={y} r="6" fill={y === 37 ? '#ff584a' : '#eee'} /><rect x="32" y={y-3} rx="3" width="25" height="6" fill={y === 37 ? '#ff584a' : '#eee'} /></g>)}
                    </g>
                    <rect x="65" y="8" width="49" height="61" rx="3" />
                    <g transform="rotate(21 103 46)"><rect x="84" y="23" width="43" height="54" rx="2" /><path d="M105 30a17 17 0 1 0 17 17h-17Z" /><path d="M108 27v17h17a17 17 0 0 0-17-17" fill="#ff584a" /></g>
                    <path d="M9 50h33l12 12h70q6 0 6 6v58q0 6-6 6H12q-6 0-6-6V56q0-6 3-6Z" fill="#f4f4f4" />
                    <path d="M53 109V85h6v24Zm12 0V97h6v12Zm12 0V91h6v18Z" fill="#ff584a" />
                </svg>
                <h2>Put your team’s knowledge to work</h2><p>Bring pages, meetings, tables, and records into one shared space for your whole team.</p>
                <button type="button" className="btn btn-primary" onClick={() => { setKindFilter(''); setQuery(''); setCategory('page'); setExplore(true); }}>Start exploring</button>
            </div> : <div className="knowledge-library">
                {explore && !rail && navigation}
                <div className="knowledge-results" data-kind={category}>
                    <h2>{!explore ? 'All knowledge' : labels[category] + 's'}</h2>
                    {visible.length ? groups.map(group => <section className="knowledge-item-group" key={group.label}>
                        {group.label && <h3>{group.label}</h3>}
                        <ul className={listMode ? '' : 'knowledge-card-grid'}>{group.items.map(item => item.kind === 'file' ? <Attachment key={item.id} item={item} endpoint={endpoint} refresh={() => setRevision(value => value + 1)} /> : <li key={item.id}><FileText size={16} />
                        <button type="button" onClick={() => void open(item)}>{item.title}</button>
                        <small>{labels[item.kind]}</small>
                    </li>)}</ul></section>) : explore && !query ? <div className="knowledge-intro">
                        {category === 'page' ? <><h3>Keep notes, docs, and plans connected to work with <strong>pages</strong></h3><p>Collaborate with your team to turn ideas into action all in one tool.</p></>
                            : <><h3><strong>Your data, organized and connected</strong></h3><p>Build tables with records and reference them across your work.</p></>}
                    </div> : <p>{items.length ? 'No matching items on this page.' : 'Upload a reference file or add a cloud link.'}</p>}
                    {lastPage > 1 && <div className="knowledge-pagination"><button type="button" className="btn btn-outline-secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span>{page} / {lastPage}</span><button type="button" className="btn btn-outline-secondary" disabled={page >= lastPage} onClick={() => setPage(page + 1)}>Next</button></div>}
                    {explore && !visible.length && !query && <div role="img" aria-label={category === 'page' ? 'Strategy and planning document preview' : 'Customers table preview'} className={'knowledge-preview knowledge-preview-' + category} />}
                </div>
            </div>}
        </>}
        <Dialog open={dialog !== null} onClose={() => { if (!saving) setDialog(null); }} className="knowledge-dialog">
            <div className="knowledge-backdrop" aria-hidden="true" />
            <div className="knowledge-dialog-wrap"><DialogPanel className="knowledge-panel orbit-form-surface">
                <header><DialogTitle>{current ? labels[current.kind] : dialog === 'file' || dialog === 'link' ? 'Attach knowledge' : 'Add knowledge'}</DialogTitle><button type="button" className="orbit-icon-button" aria-label="Close" disabled={saving} onClick={() => setDialog(null)}><X size={18} /></button></header>
                <form onSubmit={event => { event.preventDefault(); if (dialog !== 'file') void save(); }} className={current ? 'knowledge-edit' : dialog === 'file' ? 'knowledge-upload-form' : ''}>
                    {!current && <nav aria-label="Knowledge source">
                        <button type="button" disabled={saving} aria-pressed={dialog === 'file'} onClick={() => start('file')}><FileUp size={16} />Upload</button>
                        <hr />
                        {Object.entries(providers).map(([key, source]) => <button type="button" key={key} disabled={saving} aria-pressed={provider === source} onClick={() => connect(key, source)}><ProviderLogo source={source} /><span>{source}</span><ArrowSquareOutIcon size={13} /></button>)}
                        <button type="button" disabled={saving} onClick={() => start('link')}><Paperclip size={16} />Cloud link</button>
                    </nav>}
                    <div className="knowledge-form">
                        {newer && <div className="orbit-notice" role="status">A newer version is available. Your edits are still here. <button type="button" className="btn btn-outline-secondary" onClick={() => current && void open(current)}>Reload saved version</button></div>}
                        {provider && dialog === 'link' && !current ? <div className="knowledge-cloud-list">
                            <strong>{provider}</strong>
                            {!notice && !cloudFiles && <p>Continue in the provider window. Select the provider again to reconnect.</p>}
                            {!notice && cloudFiles?.length === 0 && <p>No files available here.</p>}
                            {cloudFiles?.map(file => <button type="button" key={file.url} disabled={saving} onClick={() => save(undefined, file)}><FileTextIcon size={16} />{file.title}</button>)}
                        </div> : dialog === 'file' ? <>
                            <input hidden ref={input} type="file" onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
                            <button type="button" className="knowledge-dropzone" disabled={saving} onClick={() => input.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (!saving) choose(event.dataTransfer.files[0]); }}>
                                <FileArrowUpIcon size={60} weight="thin" /><strong>{saving && file ? 'Uploading ' + file.name + '…' : 'Choose a file to upload'}</strong><small>Up to 2 MB</small>
                            </button>
                        </> : <>
                            <label>Title<input required maxLength={160} className="form-input" value={title} disabled={saving || readOnly} onChange={event => { setTitle(event.target.value); setDirty(true); }} /></label>
                            {dialog === 'page' && <label>Content<textarea rows={12} maxLength={40000} className="form-textarea" value={body} disabled={saving || readOnly} onChange={event => { setBody(event.target.value); setDirty(true); }} /></label>}
                            {dialog === 'link' && (current ? <a href={body} target="_blank" rel="noreferrer">Open shared link</a> : <label>Share URL<input required type="url" className="form-input" value={body} placeholder="https://" disabled={saving} onChange={event => { setBody(event.target.value); setDirty(true); }} /></label>)}
                            {dialog === 'table' && <><div className="knowledge-grid"><table><thead><tr>{grid.columns.map((column, index) => <th key={index}><input className="form-input" aria-label={'Column ' + (index + 1)} value={column} disabled={saving || readOnly} maxLength={160} onChange={event => { setGrid({ ...grid, columns: grid.columns.map((value, col) => col === index ? event.target.value : value) }); setDirty(true); }} /></th>)}</tr></thead>
                                <tbody>{grid.rows.map((row, index) => <tr key={index}>{row.map((cell, col) => <td key={col}><input className="form-input" aria-label={`Row ${index + 1}, column ${col + 1}`} value={cell} disabled={saving || readOnly} maxLength={500} onChange={event => { setGrid({ ...grid, rows: grid.rows.map((values, rowIndex) => rowIndex === index ? values.map((value, colIndex) => colIndex === col ? event.target.value : value) : values) }); setDirty(true); }} /></td>)}</tr>)}</tbody></table></div>
                                {!readOnly && <div className="knowledge-pagination"><button type="button" className="btn btn-outline-secondary" disabled={saving || grid.rows.length >= 100} onClick={() => { setGrid({ ...grid, rows: [...grid.rows, grid.columns.map(() => '')] }); setDirty(true); }}>Add row</button>
                                <button type="button" className="btn btn-outline-secondary" disabled={saving || grid.columns.length >= 12} onClick={() => { setGrid({ columns: [...grid.columns, 'New column'], rows: grid.rows.map(row => [...row, '']) }); setDirty(true); }}>Add column</button></div>}</>}
                        </>}
                        {notice && <p role="alert">{notice}</p>}
                        {!readOnly && !provider && dialog !== 'file' && <footer><button type="submit" className="btn btn-primary" disabled={saving || newer || !title.trim()}>{saving ? 'Saving…' : 'Save'}</button></footer>}
                    </div>
                </form>
            </DialogPanel></div>
        </Dialog>
    </section>;
    return main ? createPortal(content, main) : content;
}
