import TaskListToolbar, { type ListTools } from './TaskListToolbar';
import TaskColumnEditor, { type FieldScope } from './TaskColumnEditor';
import { useContextMenu, type ContextAction } from './ContextMenu';
import { Plus, ArrowDown, ArrowUp, ChevronDown, Clock3, Layers, Check, CheckSquare, Columns3, Eye, LoaderCircle, Maximize2, Pencil, Square, X } from './Icons';
import { Dialog, DialogPanel, DialogTitle, Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { Link } from 'react-router-dom';
import SelectField from './SelectField';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Icon } from '../pages/dashboard/DashboardIcons';
import './TaskTable.css';

const groupSequence: Record<string, string[]> = {
    progress: ['Overdue', 'Backlog', 'Pending', 'Assigned', 'In progress', 'Blocked', 'Ready for QA', 'In review', 'Changes requested', 'Approved', 'Completed'],
    priority: ['urgent', 'high', 'medium', 'low', 'No priority'],
};
export function compareTaskGroups(group: string, left: string, right: string) {
    const labels = groupSequence[group];
    const rank = (value: string) => {
        const index = labels?.indexOf(value) ?? -1;
        return index < 0 ? Number.MAX_SAFE_INTEGER : index;
    };
    return rank(left) - rank(right) || left.localeCompare(right);
}

export type TaskSort = { columnAccessor: string; direction: 'asc' | 'desc' };
export const taskCustomText = (value: unknown, type: string): string => type === 'checkbox' ? value === true ? 'Yes' : value === false ? 'No' : '—' : value === null || value === undefined || value === '' ? '—' : String(value);

type Column<T> = { accessor: string; title: ReactNode; sortable?: boolean; render: (record: T, index: number) => ReactNode };
type RowId = number | string;
type MovePosition = 'before' | 'after';
type TableLayout = { hidden: string[]; order: string[]; compact: boolean; pinned: boolean; pinnedAssignee: boolean; widths: Record<string, number> };

type TaskTableProps<T> = {
    tools?: ListTools;
    columns: Column<T>[];
    records: T[];
    allMatchingRecords?: T[];
    selectedRecords: T[];
    onSelectedRecordsChange: (records: T[]) => void;
    sortStatus: TaskSort;
    onSortStatusChange: (sort: TaskSort) => void;
    page: number;
    recordsPerPage: number;
    totalRecords: number;
    onPageChange: (page: number) => void;
    recordsPerPageOptions: number[];
    onRecordsPerPageChange: (size: number) => void;
    fetching: boolean;
    noRecordsText: string;
    emptyAction?: ReactNode;
    group?: (record: T) => string;
    groupKey?: string;
    contextActions?: (record: T) => ContextAction[];
    onMove?: (source: RowId, target: RowId, position: MovePosition) => void;
    layoutKey?: string;
    fieldScope?: FieldScope;
    onAddTask?: (label: string, sample: T) => void;
    taskHref?: (record: T) => string;
    onRename?: (record: T, name: string, expectedName: string) => Promise<{ success: boolean; message?: string }>;
    canRename?: (record: T) => boolean;
};

export default function TaskTable<T extends { id: number | string; task_name?: string }>({
    tools, columns: sourceColumns, records, allMatchingRecords, selectedRecords, onSelectedRecordsChange, sortStatus, onSortStatusChange, page, recordsPerPage, totalRecords,
    onPageChange, recordsPerPageOptions, onRecordsPerPageChange, fetching, noRecordsText, emptyAction, group, groupKey, onAddTask, fieldScope, onMove, contextActions, layoutKey, taskHref, onRename, canRename,
}: TaskTableProps<T>) {
    const context = useContextMenu();
    const [dragged, setDragged] = useState<RowId>();
    const [drop, setDrop] = useState<{ id: RowId; position: MovePosition }>();
    const [announcement, setAnnouncement] = useState('');
    const [preview, setPreview] = useState<T | null>(null);
    const identityHeader = useRef<HTMLTableCellElement | null>(null);
    const [identityWidth, setIdentityWidth] = useState(240);
    const [rename, setRename] = useState<{ id: RowId; original: string; value: string; error: string; saving: boolean } | null>(null);
    useEffect(() => { if (preview && !records.some(record => record.id === preview.id)) setPreview(null); }, [records, preview]);
    useEffect(() => { if (rename && !records.some(record => record.id === rename.id)) setRename(null); }, [records, rename]);
    const labelsKey = `taskorbit:column-labels:${localStorage.getItem('user_id') || 'guest'}:${layoutKey}:${fieldScope?.workspace || ''}:${fieldScope?.team || ''}`;
    const [editor, setEditor] = useState<string | null>(null);
    const [labelRevision, setLabelRevision] = useState(0);
    const aliases = useMemo<Record<string, string>>(() => {
        try { return JSON.parse(localStorage.getItem(labelsKey) || '{}') || {}; } catch { return {}; }
    }, [labelsKey, labelRevision]);
    useEffect(() => { setEditor(null); }, [labelsKey]);
    const columns = sourceColumns.map(column => typeof aliases[column.accessor] === 'string' ? { ...column, title: aliases[column.accessor] } : column);
    const labels = Object.fromEntries(columns.filter(column => typeof column.title === 'string').map(column => [column.accessor, String(column.title)]));
    const [layout, setLayout] = useState<TableLayout>(() => {
        if (!layoutKey) return { hidden: [], order: [], compact: false, pinned: false, pinnedAssignee: false, widths: {} };
        try {
            const saved = JSON.parse(localStorage.getItem(`taskorbit:table-layout:${localStorage.getItem('user_id') || 'guest'}:${layoutKey}`) || '{}');
            return { hidden: Array.isArray(saved.hidden) ? saved.hidden.filter((value: unknown): value is string => typeof value === 'string') : [], order: Array.isArray(saved.order) ? saved.order.filter((value: unknown): value is string => typeof value === 'string') : [], compact: saved.compact === true, pinned: saved.pinned === true, pinnedAssignee: saved.pinnedAssignee === true, widths: saved.widths && typeof saved.widths === 'object' ? saved.widths : {} };
        } catch { return { hidden: [], order: [], compact: false, pinned: false, pinnedAssignee: false, widths: {} }; }
    });
    const updateLayout = (next: TableLayout) => {
        setLayout(next);
        if (layoutKey) localStorage.setItem(`taskorbit:table-layout:${localStorage.getItem('user_id') || 'guest'}:${layoutKey}`, JSON.stringify(next));
    };
    useEffect(() => {
        if (!layoutKey) return;
        const apply = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.key !== layoutKey || !detail.layout) return;
            const next = { hidden: Array.isArray(detail.layout.hidden) ? detail.layout.hidden : [], order: Array.isArray(detail.layout.order) ? detail.layout.order : [], compact: detail.layout.compact === true, pinned: detail.layout.pinned === true, pinnedAssignee: detail.layout.pinnedAssignee === true, widths: detail.layout.widths && typeof detail.layout.widths === 'object' ? detail.layout.widths : {} };
            updateLayout(next);
        };
        window.addEventListener('taskorbit:table-layout', apply);
        return () => window.removeEventListener('taskorbit:table-layout', apply);
    }, [layoutKey]);
    const reorderHelp = useId();
    const rowElements = useRef(new Map<string, HTMLElement>());
    const rowPositions = useRef(new Map<string, number>());
    const animateMove = useRef(false);
    const pointerDrag = useRef<{ pointerId: number; source: RowId; startY: number; active: boolean }>();
    const pointerDrop = useRef<{ id: RowId; position: MovePosition }>();
    const resizing = useRef<{ accessor: string; startX: number; startWidth: number }>();

    useLayoutEffect(() => {
        const next = new Map<string, number>();
        rowElements.current.forEach((node, key) => {
            if (!node.getClientRects().length) return;
            const top = node.getBoundingClientRect().top;
            next.set(key, top);
            const previous = rowPositions.current.get(key);
            if (animateMove.current && previous != null && previous !== top && node.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
                node.animate([{ transform: `translateY(${previous - top}px)` }, { transform: 'translateY(0)' }], { duration: 190, easing: 'cubic-bezier(.2,.7,.2,1)' });
            }
        });
        rowPositions.current = next;
        animateMove.current = false;
    }, [records]);
    const selected = new Set(selectedRecords.map(record => record.id));
    const pageIds = new Set(records.map(record => record.id));
    const allSelected = records.length > 0 && records.every(record => selected.has(record.id));
    const someSelected = records.some(record => selected.has(record.id));
    const offPageSelected = selectedRecords.filter(record => !pageIds.has(record.id)).length;
    const canSelectAllMatching = Boolean(allMatchingRecords && allMatchingRecords.length === totalRecords && totalRecords > records.length);
    const allMatchingSelected = canSelectAllMatching && allMatchingRecords!.every(record => selected.has(record.id));
    const pages = Math.max(1, Math.ceil(totalRecords / recordsPerPage));
    const identity = columns.find(column => column.accessor === 'task_name');
    const actions = columns.find(column => column.accessor === 'action');
    const optionalColumns = columns.filter(column => column !== identity && column !== actions).sort((a, b) => {
        if (layout.pinnedAssignee && a.accessor === 'assignee_id') return -1;
        if (layout.pinnedAssignee && b.accessor === 'assignee_id') return 1;
        const left = layout.order.indexOf(a.accessor);
        const right = layout.order.indexOf(b.accessor);
        return (left < 0 ? columns.indexOf(a) + layout.order.length : left) - (right < 0 ? columns.indexOf(b) + layout.order.length : right);
    });
    const orderedColumns = [identity, ...optionalColumns, actions].filter((column): column is Column<T> => Boolean(column));
    const visibleColumns = orderedColumns.filter(column => column === identity || column === actions || (column.accessor === 'assignee_id' && layout.pinnedAssignee) || !layout.hidden.includes(column.accessor));
    const hasAssigneeColumn = visibleColumns.some(column => column.accessor === 'assignee_id');
    useLayoutEffect(() => {
        const header = identityHeader.current;
        if (!header || !layout.pinnedAssignee || !hasAssigneeColumn) return;
        const measure = () => setIdentityWidth(Math.ceil(header.getBoundingClientRect().width));
        measure();
        if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
        const observer = new ResizeObserver(measure);
        observer.observe(header);
        return () => observer.disconnect();
    }, [layout.pinnedAssignee, layout.widths.task_name, hasAssigneeColumn]);
    const currentPreview = preview ? records.find(record => record.id === preview.id) || null : null;
    const startRename = (record: T) => setRename({ id: record.id, original: record.task_name || '', value: record.task_name || '', error: '', saving: false });
    const saveRename = async (record: T) => {
        if (!rename || rename.saving || rename.id !== record.id || !onRename) return;
        const value = rename.value.trim();
        if (!value) { setRename({ ...rename, error: 'Enter a task name.' }); return; }
        if (value === rename.original) { setRename(null); return; }
        setRename({ ...rename, saving: true, error: '' });
        try {
            const result = await onRename(record, value, rename.original);
            if (result.success) setRename(null);
            else setRename(current => current?.id === record.id ? { ...current, saving: false, error: result.message || 'Unable to rename this task.' } : current);
        } catch { setRename(current => current?.id === record.id ? { ...current, saving: false, error: 'Unable to rename this task. Try again.' } : current); }
    };
    const identityCell = (record: T, index: number) => rename?.id === record.id ? <form className="task-table-inline-rename" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onSubmit={event => { event.preventDefault(); void saveRename(record); }}>
        <input autoFocus aria-label={`Rename ${record.task_name || 'task'}`} maxLength={255} value={rename.value} disabled={rename.saving} onChange={event => setRename({ ...rename, value: event.target.value, error: '' })} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); setRename(null); } }} />
        <button type="submit" aria-label="Save task name" disabled={rename.saving || rename.original !== record.task_name}>{rename.saving ? <LoaderCircle size={15} className="task-table-inline-spinner" /> : <Check size={15} />}</button>
        <button type="button" aria-label="Cancel task rename" onClick={() => setRename(null)}><X size={15} /></button>
        {rename.original !== record.task_name && <span role="status">Task changed elsewhere. <button type="button" onClick={() => setRename({ ...rename, original: record.task_name || '', value: record.task_name || '', error: '' })}>Reload name</button></span>}
        {rename.error && <span role="alert">{rename.error}</span>}
    </form> : <div className="task-table-identity-cell">{identity?.render(record, index) ?? record.task_name}</div>;
    const details = visibleColumns.filter(column => column !== identity && column !== actions);
    const toggleRecord = (record: T) => onSelectedRecordsChange(selected.has(record.id)
        ? selectedRecords.filter(item => item.id !== record.id)
        : [...selectedRecords, record]);
    const rowContext = (record: T) => ({
        onClick: (event: React.MouseEvent<HTMLElement>) => {
            if (!taskHref || event.defaultPrevented || event.button !== 0 || window.getSelection()?.toString()) return;
            const target = event.target as Element;
            if (!event.currentTarget.contains(target) || target.closest('a,button,input,label,select,textarea,form,[role="button"],[contenteditable]')) return;
            event.currentTarget.querySelector<HTMLElement>('.task-table-identity-cell a, .task-table-identity-cell .team-task-link')?.click();
        },
        tabIndex: 0,
        'aria-label': record.task_name || `Task ${record.id}`,
        'aria-keyshortcuts': 'Enter Space P F2',
        'aria-haspopup': 'menu' as const,
        onContextMenu: (event: React.MouseEvent<HTMLElement>) => context.open(event, record.task_name || 'Task actions', [
            ...(contextActions?.(record) || []),
            ...(taskHref ? [{ label: 'Quick preview', icon: Eye, run: () => setPreview(record) }] : []),
            ...(onRename && (canRename?.(record) ?? true) ? [{ label: 'Rename inline', icon: Pencil, run: () => startRename(record) }] : []),
            { label: selected.has(record.id) ? 'Deselect task' : 'Select task', icon: selected.has(record.id) ? CheckSquare : Square, separator: Boolean(contextActions), run: () => toggleRecord(record) },
        ]),
        onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => {
            if (event.target !== event.currentTarget) return;
            if (event.key === ' ') { event.preventDefault(); toggleRecord(record); return; }
            if (event.key.toLowerCase() === 'p' && taskHref) { event.preventDefault(); setPreview(record); return; }
            if (event.key === 'F2' && onRename && (canRename?.(record) ?? true)) { event.preventDefault(); startRename(record); return; }
            if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.querySelector<HTMLAnchorElement>('a[href]')?.click(); return; }
            if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
                context.open(event, record.task_name || 'Task actions', [...(contextActions?.(record) || []), ...(taskHref ? [{ label: 'Quick preview', icon: Eye, run: () => setPreview(record) }] : []), ...(onRename && (canRename?.(record) ?? true) ? [{ label: 'Rename inline', icon: Pencil, run: () => startRename(record) }] : []), { label: selected.has(record.id) ? 'Deselect task' : 'Select task', run: () => toggleRecord(record) }]);
            }
        },
    });
    const togglePage = () => onSelectedRecordsChange(allSelected
        ? selectedRecords.filter(record => !pageIds.has(record.id))
        : [...selectedRecords, ...records.filter(record => !selected.has(record.id))]);
    const selectAllMatching = () => onSelectedRecordsChange([...selectedRecords, ...(allMatchingRecords || []).filter(record => !selected.has(record.id))]);
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
    useEffect(() => { setCollapsedGroups(new Set()); }, [groupKey, layoutKey, page]);
    const rowsByGroup = new Map<string, T[]>();
    for (const record of records) {
        const key = group?.(record) ?? '';
        const rows = rowsByGroup.get(key) ?? [];
        rows.push(record);
        rowsByGroup.set(key, rows);
    }
    const addTaskRow = (label: string, sample: T) => <button className="task-group-add" type="button" aria-label={label ? `Add task to ${label}` : 'Add task'} onClick={() => onAddTask?.(label, sample)}><Plus size={14} /> Add task</button>;
    const groupHeading = (label: string, rows: T[]) => {
        const minutes = rows.reduce((total, record) => {
            const task = record as T & { estimated_minutes?: number; hour?: number };
            return total + (Number(task.estimated_minutes) || Number(task.hour) * 60 || 0);
        }, 0);
        return <button type="button" className="task-group-heading" data-group={label.toLowerCase()} aria-expanded={!collapsedGroups.has(label)}
            onClick={() => setCollapsedGroups(current => {
                const next = new Set(current);
                if (next.has(label)) next.delete(label);
                else next.add(label);
                return next;
            })}>
            <ChevronDown size={15} aria-hidden="true" />
            <span className="task-group-label">{groupKey === 'priority' ? label.charAt(0).toUpperCase() + label.slice(1) : label}</span>
            <span className="task-group-count" title="Tasks on this page">{rows.length}</span>
            <span className="task-table-group-total" title="Duration on this page"><Clock3 size={13} />{Math.round(minutes / 60 * 100) / 100}h</span>
        </button>;
    };
    const emptyState = (
        <div className="task-table-message" role="status">
            <span className="task-table-empty-icon"><Icon name={fetching ? 'refresh' : 'inbox'} size={24} /></span>
            <strong>{fetching ? 'Loading tasks…' : noRecordsText}</strong>
            {!fetching && emptyAction}
        </div>
    );
    const columnCount = visibleColumns.length + (onMove ? 2 : 1);
    const tableMinWidth = Object.keys(layout.widths).length ? Math.max(780, visibleColumns.reduce((width, column) => width + (layout.widths[column.accessor] || 140), onMove ? 72 : 38)) : 780;
    const resizeControl = (column: Column<T>) => <button type="button" className="task-table-resize" aria-label={`Resize ${column.accessor} column`} title="Drag to resize · Arrow keys adjust width"
        onPointerDown={event => { event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId); resizing.current = { accessor: column.accessor, startX: event.clientX, startWidth: event.currentTarget.parentElement?.getBoundingClientRect().width || 140 }; }}
        onPointerMove={event => { const active = resizing.current; if (!active || active.accessor !== column.accessor) return; const width = Math.max(100, Math.min(520, Math.round(active.startWidth + event.clientX - active.startX))); updateLayout({ ...layout, widths: { ...layout.widths, [column.accessor]: width } }); }}
        onPointerUp={event => { if (resizing.current) { resizing.current = undefined; event.currentTarget.releasePointerCapture(event.pointerId); } }} onPointerCancel={() => { resizing.current = undefined; }}
        onKeyDown={event => { if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return; event.preventDefault(); const width = Math.max(100, Math.min(520, (layout.widths[column.accessor] || event.currentTarget.parentElement?.getBoundingClientRect().width || 140) + (event.key === 'ArrowRight' ? 10 : -10))); updateLayout({ ...layout, widths: { ...layout.widths, [column.accessor]: Math.round(width) } }); }} />;
    const finishDrag = () => { setDragged(undefined); setDrop(undefined); pointerDrag.current = undefined; pointerDrop.current = undefined; };
    const move = (record: T, destination: T, position: MovePosition) => {
        animateMove.current = true;
        onMove?.(record.id, destination.id, position);
        setAnnouncement(`${record.task_name || 'Task ' + record.id} moved ${position} ${destination.task_name || 'task ' + destination.id}.`);
    };
    const moveBy = (record: T, offset: -1 | 1) => {
        const index = records.findIndex(item => item.id === record.id);
        const neighbor = records[index + offset];
        if (neighbor) move(record, neighbor, offset < 0 ? 'before' : 'after');
    };
    const dropPosition = (event: DragEvent): MovePosition => {
        const bounds = event.currentTarget.getBoundingClientRect();
        return event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after';
    };

    const endPointerDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
        const active = pointerDrag.current;
        if (!active) return;
        const destination = pointerDrop.current;
        if (active?.active && destination) {
            const source = records.find(record => record.id === active.source);
            const target = records.find(record => record.id === destination.id);
            if (source && target) move(source, target, destination.position);
        }
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
        finishDrag();
    };
    const reorderControl = (record: T) => (
        <button type="button" className="task-grip" draggable={records.length > 1} disabled={records.length < 2}
            title="Drag to reorder · Arrow keys to move" aria-label={`Reorder ${record.task_name || 'task'} #${record.id}`}
            aria-describedby={reorderHelp} aria-keyshortcuts="ArrowUp ArrowDown"
            onDragStart={event => {
                if (pointerDrag.current) { event.preventDefault(); return; }
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', String(record.id));
                const row = event.currentTarget.closest('[data-task-id]');
                if (row) event.dataTransfer.setDragImage(row, 25, 24);
                setDragged(record.id);
            }} onDragEnd={finishDrag}
            onPointerDown={event => {
                if (event.pointerType === 'mouse' || records.length < 2) return;
                pointerDrag.current = { pointerId: event.pointerId, source: record.id, startY: event.clientY, active: false };
                event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={event => {
                const active = pointerDrag.current;
                if (!active || active.pointerId !== event.pointerId) return;
                if (!active.active && Math.abs(event.clientY - active.startY) < 6) return;
                active.active = true;
                event.preventDefault();
                setDragged(active.source);
                const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-task-id]');
                const target = records.find(item => String(item.id) === element?.dataset.taskId);
                if (target && target.id !== active.source && element) {
                    const bounds = element.getBoundingClientRect();
                    const destination = { id: target.id, position: event.clientY < bounds.top + bounds.height / 2 ? 'before' as const : 'after' as const };
                    pointerDrop.current = destination;
                    setDrop(destination);
                } else { pointerDrop.current = undefined; setDrop(undefined); }
                if (event.clientY > window.innerHeight - 70) window.scrollBy(0, 14);
                else if (event.clientY < 90) window.scrollBy(0, -14);
            }} onPointerUp={endPointerDrag} onPointerCancel={() => { if (pointerDrag.current) finishDrag(); }}
            onKeyDown={event => {
                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                event.preventDefault();
                moveBy(record, event.key === 'ArrowUp' ? -1 : 1);
            }}>
            <svg width="15" height="18" viewBox="0 0 15 18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.3" /><circle cx="10" cy="4" r="1.3" /><circle cx="5" cy="9" r="1.3" /><circle cx="10" cy="9" r="1.3" /><circle cx="5" cy="14" r="1.3" /><circle cx="10" cy="14" r="1.3" /></svg>
        </button>
    );

    const columnSettings = <>
        <details className="task-column-names"><summary>Rename columns</summary>
            {Object.entries(labels).map(([accessor, title]) => <button type="button" key={accessor} onClick={() => setEditor(accessor)}><Pencil size={12} /> {title}</button>)}
        </details>
        <strong>Visible columns</strong>
        {optionalColumns.map((column, index) => <div className="task-table-layout-row" key={column.accessor}><label><input type="checkbox" checked={!layout.hidden.includes(column.accessor)} onChange={() => updateLayout({ ...layout, hidden: layout.hidden.includes(column.accessor) ? layout.hidden.filter(value => value !== column.accessor) : [...layout.hidden, column.accessor] })} />{column.title}</label><button type="button" aria-label={`Move ${column.accessor} up`} disabled={index === 0} onClick={() => { const order = optionalColumns.map(item => item.accessor); [order[index - 1], order[index]] = [order[index], order[index - 1]]; updateLayout({ ...layout, order }); }}><ArrowUp size={13} /></button><button type="button" aria-label={`Move ${column.accessor} down`} disabled={index === optionalColumns.length - 1} onClick={() => { const order = optionalColumns.map(item => item.accessor); [order[index + 1], order[index]] = [order[index], order[index + 1]]; updateLayout({ ...layout, order }); }}><ArrowDown size={13} /></button></div>)}
        <label className="task-table-layout-density"><input type="checkbox" checked={layout.compact} onChange={() => updateLayout({ ...layout, compact: !layout.compact })} />Compact rows</label>
        <label><input type="checkbox" checked={layout.pinned || layout.pinnedAssignee} disabled={layout.pinnedAssignee} onChange={() => updateLayout({ ...layout, pinned: !layout.pinned })} />Pin task column</label>
        {hasAssigneeColumn && <label><input type="checkbox" checked={layout.pinnedAssignee} onChange={() => updateLayout({ ...layout, pinned: !layout.pinnedAssignee, pinnedAssignee: !layout.pinnedAssignee })} />Pin assignee column</label>}
    </>;
    const addColumn = <>{(fieldScope || optionalColumns.some(column => layout.hidden.includes(column.accessor))) && <button className="task-columns-trigger task-column-add" type="button" onClick={() => setEditor('')}><Plus size={14} /> Add column</button>}</>;
    return (
        <div className="task-table" data-list-tools={!!tools} data-grouped={Boolean(group)} data-resized={Object.keys(layout.widths).length > 0} aria-busy={fetching} data-reorder={Boolean(onMove)} data-pin={layout.pinned || layout.pinnedAssignee} data-pin-assignee={layout.pinnedAssignee && hasAssigneeColumn} data-density={layout.compact ? 'compact' : 'comfortable'} style={{ '--task-assignee-left': `${(onMove ? 72 : 38) + identityWidth}px` } as CSSProperties}>
            <span className="sr-only" role="status">{announcement}</span>
            {onMove && <span className="sr-only" id={reorderHelp}>Drag the handle to move a task. With keyboard focus on the handle, use the Up and Down arrow keys. Order is saved on this browser.</span>}
                {editor !== null && <TaskColumnEditor key={labelsKey} scope={fieldScope} labels={labels} accessor={editor} original={String(sourceColumns.find(column => column.accessor === editor)?.title || '')}
                    hidden={optionalColumns.filter(column => layout.hidden.includes(column.accessor)).map(column => column.accessor)}
                    onClose={() => setEditor(null)} onShow={accessor => { updateLayout({ ...layout, hidden: layout.hidden.filter(key => key !== accessor) }); setEditor(null); }}
                    onRename={title => {
                        const next = { ...aliases };
                        if (title) next[editor] = title;
                        else delete next[editor];
                        localStorage.setItem(labelsKey, JSON.stringify(next));
                        setLabelRevision(value => value + 1);
                        setEditor(null);
                    }} />}
            {tools ? <TaskListToolbar tools={tools} hiddenCount={optionalColumns.filter(column => layout.hidden.includes(column.accessor)).length}
                columns={<div className="list-tools-columns">{addColumn}{columnSettings}</div>} /> : layoutKey && <div className="task-table-tools">
                <span className="task-table-scope"><Layers size={15} />{group && groupKey ? `Grouped by ${groupKey}` : group ? 'Grouped tasks' : 'Tasks'} <span>{totalRecords}</span></span>
                {addColumn}
                <Popover className="task-table-layout">
                    <PopoverButton className="task-columns-trigger"><Columns3 size={15} aria-hidden="true" /> Columns &amp; density <ChevronDown size={13} /></PopoverButton>
                    <PopoverPanel className="task-table-layout-menu" anchor={{ to: 'bottom end', gap: 6, padding: 12 }}>
                        {columnSettings}
                    </PopoverPanel>
                </Popover>
            </div>}
            {canSelectAllMatching && selectedRecords.length > 0 && <div className="task-table-selection-scope" role="status">
                <CheckSquare size={15} aria-hidden="true" />
                <span>{allMatchingSelected ? `All ${totalRecords} matching tasks selected` : offPageSelected ? `${selectedRecords.length} selected across pages` : `${selectedRecords.length} selected on this page`}</span>
                {!allMatchingSelected && <button type="button" onClick={selectAllMatching}>Select all {totalRecords} matching tasks</button>}
            </div>}
            <div className="task-table-scroll" role="region" aria-label="Task records" tabIndex={0}>
                <table style={{ minWidth: tableMinWidth, tableLayout: Object.keys(layout.widths).length ? 'fixed' : undefined }}>
                    <thead>
                        <tr>
                            {onMove && <th scope="col" className="task-grip-cell"><span className="sr-only">Manual order</span></th>}
                            <th scope="col" className="task-select-cell">
                                <input type="checkbox" aria-label="Select tasks on this page" checked={allSelected} disabled={fetching || !records.length}
                                    ref={input => { if (input) input.indeterminate = someSelected && !allSelected; }}
                                    onChange={togglePage} />
                            </th>
                            {visibleColumns.map(column => {
                                const sorted = sortStatus.columnAccessor === column.accessor;
                                return (
                                    <th scope="col" key={column.accessor} ref={column === identity ? identityHeader : undefined} className={column === identity ? 'task-name-cell' : column.accessor === 'assignee_id' ? 'task-assignee-cell' : undefined} style={layout.widths[column.accessor] ? { width: layout.widths[column.accessor] } : undefined} aria-sort={column.sortable && sorted ? (sortStatus.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                                        {column.sortable ? <button type="button" onClick={() => onSortStatusChange({
                                            columnAccessor: column.accessor, direction: sorted && sortStatus.direction === 'asc' ? 'desc' : 'asc',
                                        })}>{column.title}{sorted && <span aria-hidden="true">{sortStatus.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />}</span>}</button> : column.title}{layoutKey && labels[column.accessor] && <button type="button" className="task-column-rename" aria-label={`Rename ${column.title} column`} title="Rename column" onClick={() => setEditor(column.accessor)}><Pencil size={12} /></button>}{layoutKey && resizeControl(column)}
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    {(fetching || !records.length) && <tbody><tr><td colSpan={columnCount}>{emptyState}</td></tr></tbody>}
                    {!fetching && Array.from(rowsByGroup, ([label, rows]) => (
                        <tbody key={label}>
                            {label && <tr className="task-table-group"><th scope="rowgroup" colSpan={columnCount}>{groupHeading(label, rows)}</th></tr>}
                            {!collapsedGroups.has(label) && rows.map((record, index) => (
                                <tr key={record.id} {...rowContext(record)} data-task-id={record.id} data-selected={selected.has(record.id)} data-dragging={dragged === record.id || undefined}
                                    ref={node => { if (node) rowElements.current.set('table:' + record.id, node); else rowElements.current.delete('table:' + record.id); }}
                                    data-drop={drop?.id === record.id ? drop.position : undefined}
                                    onDragOver={event => {
                                        if (!onMove || dragged == null || dragged === record.id) return;
                                        event.preventDefault();
                                        event.dataTransfer.dropEffect = 'move';
                                        const position = dropPosition(event);
                                        if (drop?.id !== record.id || drop.position !== position) setDrop({ id: record.id, position });
                                    }}
                                    onDragLeave={event => {
                                        if (drop?.id === record.id && !event.currentTarget.contains(event.relatedTarget as Node | null)) setDrop(undefined);
                                    }}
                                    onDrop={event => {
                                        if (!onMove || dragged == null || dragged === record.id) return;
                                        event.preventDefault();
                                        const source = records.find(item => item.id === dragged);
                                        if (source) move(source, record, dropPosition(event));
                                        finishDrag();
                                    }}>
                                    {onMove && <td className="task-grip-cell">{reorderControl(record)}</td>}
                                    <td className="task-select-cell"><input type="checkbox" aria-label={`Select ${record.task_name || 'task'} #${record.id}`} checked={selected.has(record.id)}
                                        onChange={() => toggleRecord(record)} /></td>
                                    {visibleColumns.map(column => <td key={column.accessor} className={column === identity ? 'task-name-cell' : column.accessor === 'assignee_id' ? 'task-assignee-cell' : undefined}>{column === identity ? identityCell(record, index) : column.render(record, index)}</td>)}
                                </tr>
                            ))}
                            {onAddTask && !collapsedGroups.has(label) && <tr className="task-group-footer"><td colSpan={columnCount}>{addTaskRow(label, rows[0])}</td></tr>}
                        </tbody>
                    ))}
                </table>
            </div>
            <div className="task-table-cards">
                {!fetching && records.length > 0 && <label className="task-table-select-page">
                    <input type="checkbox" checked={allSelected} ref={input => { if (input) input.indeterminate = someSelected && !allSelected; }} onChange={togglePage} />
                    Select tasks on this page
                </label>}
                {(fetching || !records.length) && emptyState}
                {!fetching && Array.from(rowsByGroup, ([label, rows]) => (
                    <div key={label}>
                        {label && <h2 className="task-table-card-group">{groupHeading(label, rows)}</h2>}
                        {!collapsedGroups.has(label) && rows.map((record, index) => (
                            <article key={record.id} {...rowContext(record)} data-task-id={record.id} data-selected={selected.has(record.id)} data-dragging={dragged === record.id || undefined}
                                data-drop={drop?.id === record.id ? drop.position : undefined}
                                onDragOver={event => {
                                    if (!onMove || dragged == null || dragged === record.id) return;
                                    event.preventDefault();
                                    setDrop({ id: record.id, position: dropPosition(event) });
                                }}
                                onDrop={event => {
                                    if (!onMove || dragged == null || dragged === record.id) return;
                                    event.preventDefault();
                                    const source = records.find(item => item.id === dragged);
                                    if (source) move(source, record, dropPosition(event));
                                    finishDrag();
                                }}
                                ref={node => { if (node) rowElements.current.set('card:' + record.id, node); else rowElements.current.delete('card:' + record.id); }}>
                                <header>
                                    {onMove && reorderControl(record)}
                                    <input type="checkbox" aria-label={`Select ${record.task_name || 'task'} #${record.id}`}
                                        checked={selected.has(record.id)} onChange={() => toggleRecord(record)} />
                                    {identityCell(record, index)}
                                    {actions?.render(record, index)}
                                </header>
                                {onMove && <div className="task-card-reorder">
                                    <button type="button" aria-label={`Move ${record.task_name || 'task'} #${record.id} up`} disabled={index === 0} onClick={() => moveBy(record, -1)}>↑ Move up</button>
                                    <button type="button" aria-label={`Move ${record.task_name || 'task'} #${record.id} down`} disabled={index === rows.length - 1} onClick={() => moveBy(record, 1)}>↓ Move down</button>
                                </div>}
                                <dl className="task-card-fields">{details.map(column => <div key={column.accessor}><dt>{column.title}</dt><dd>{column.render(record, index)}</dd></div>)}</dl>
                            </article>
                        ))}
                        {onAddTask && !collapsedGroups.has(label) && addTaskRow(label, rows[0])}
                    </div>
                ))}
            </div>
            {/* {totalRecords > 0 && <nav className="task-table-pagination" aria-label="Task pages">
                <label>Rows per page <SelectField value={recordsPerPage} onChange={event => onRecordsPerPageChange(Number(event.target.value))}>
                    {recordsPerPageOptions.map(size => <option key={size} value={size}>{size}</option>)}
                </SelectField></label>
                <span>{totalRecords ? (page - 1) * recordsPerPage + 1 : 0}–{Math.min(page * recordsPerPage, totalRecords)} of {totalRecords}</span>
                <div>
                    <button className="btn" type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
                    <button className="btn" type="button" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
                </div>
            </nav>} */}
            <Dialog transition open={Boolean(currentPreview)} onClose={() => setPreview(null)} className="task-table-preview-dialog">
                <div className="task-table-preview-backdrop" aria-hidden="true" />
                <DialogPanel className="task-table-preview-panel">
                    <header><span className="task-table-preview-icon"><Eye size={19} /></span><div><small>QUICK PREVIEW</small><DialogTitle>{currentPreview?.task_name || 'Task'}</DialogTitle></div><button type="button" className="orbit-icon-button" aria-label="Close task preview" onClick={() => setPreview(null)}><X size={19} /></button></header>
                    {currentPreview && <><dl>{optionalColumns.filter(column => column.accessor !== 'action').map(column => <div key={column.accessor}><dt>{column.title}</dt><dd>{column.render(currentPreview, records.findIndex(record => record.id === currentPreview.id))}</dd></div>)}</dl><footer><button type="button" className="btn btn-outline-secondary" onClick={() => setPreview(null)}>Close</button>{taskHref && <Link className="btn btn-primary" to={taskHref(currentPreview)} onClick={() => setPreview(null)}><Maximize2 size={15} /> Open full task</Link>}</footer></>}
                </DialogPanel>
            </Dialog>
        {context.view}
        </div>
    );
}
