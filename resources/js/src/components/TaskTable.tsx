import SelectField from './SelectField';
import { useState, type DragEvent, type ReactNode } from 'react';
import { Icon } from '../pages/dashboard/DashboardIcons';
import './TaskTable.css';

export type TaskSort = { columnAccessor: string; direction: 'asc' | 'desc' };

type Column<T> = { accessor: string; title: ReactNode; sortable?: boolean; render: (record: T, index: number) => ReactNode };
type RowId = number | string;
type MovePosition = 'before' | 'after';

type TaskTableProps<T> = {
    columns: Column<T>[];
    records: T[];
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
    onMove?: (source: RowId, target: RowId, position: MovePosition) => void;
};

export default function TaskTable<T extends { id: number | string; task_name?: string }>({
    columns, records, selectedRecords, onSelectedRecordsChange, sortStatus, onSortStatusChange, page, recordsPerPage, totalRecords,
    onPageChange, recordsPerPageOptions, onRecordsPerPageChange, fetching, noRecordsText, emptyAction, group, onMove,
}: TaskTableProps<T>) {
    const [dragged, setDragged] = useState<RowId>();
    const [drop, setDrop] = useState<{ id: RowId; position: MovePosition }>();
    const [announcement, setAnnouncement] = useState('');
    const selected = new Set(selectedRecords.map(record => record.id));
    const pageIds = new Set(records.map(record => record.id));
    const allSelected = records.length > 0 && records.every(record => selected.has(record.id));
    const someSelected = records.some(record => selected.has(record.id));
    const pages = Math.max(1, Math.ceil(totalRecords / recordsPerPage));
    const identity = columns.find(column => column.accessor === 'task_name');
    const actions = columns.find(column => column.accessor === 'action');
    const details = columns.filter(column => column !== identity && column !== actions);
    const toggleRecord = (record: T) => onSelectedRecordsChange(selected.has(record.id)
        ? selectedRecords.filter(item => item.id !== record.id)
        : [...selectedRecords, record]);
    const togglePage = () => onSelectedRecordsChange(allSelected
        ? selectedRecords.filter(record => !pageIds.has(record.id))
        : [...selectedRecords, ...records.filter(record => !selected.has(record.id))]);
    const rowsByGroup = new Map<string, T[]>();
    for (const record of records) {
        const key = group?.(record) ?? '';
        const rows = rowsByGroup.get(key) ?? [];
        rows.push(record);
        rowsByGroup.set(key, rows);
    }
    const emptyState = (
        <div className="task-table-message" role="status">
            <span className="task-table-empty-icon"><Icon name={fetching ? 'refresh' : 'inbox'} size={24} /></span>
            <strong>{fetching ? 'Loading tasks…' : noRecordsText}</strong>
            {!fetching && emptyAction}
        </div>
    );
    const columnCount = columns.length + (onMove ? 2 : 1);
    const finishDrag = () => { setDragged(undefined); setDrop(undefined); };
    const move = (record: T, destination: T, position: MovePosition) => {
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

    return (
        <div className="task-table" aria-busy={fetching}>
            <span className="sr-only" role="status">{announcement}</span>
            <div className="task-table-scroll" role="region" aria-label="Task records" tabIndex={0}>
                <table>
                    <thead>
                        <tr>
                            {onMove && <th scope="col" className="task-grip-cell"><span className="sr-only">Manual order</span></th>}
                            <th scope="col">
                                <input type="checkbox" aria-label="Select tasks on this page" checked={allSelected} disabled={fetching || !records.length}
                                    ref={input => { if (input) input.indeterminate = someSelected && !allSelected; }}
                                    onChange={togglePage} />
                            </th>
                            {columns.map(column => {
                                const sorted = sortStatus.columnAccessor === column.accessor;
                                return (
                                    <th scope="col" key={column.accessor} aria-sort={column.sortable && sorted ? (sortStatus.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                                        {column.sortable ? <button type="button" onClick={() => onSortStatusChange({
                                            columnAccessor: column.accessor, direction: sorted && sortStatus.direction === 'asc' ? 'desc' : 'asc',
                                        })}>{column.title}{sorted && <span aria-hidden="true">{sortStatus.direction === 'asc' ? ' ↑' : ' ↓'}</span>}</button> : column.title}
                                    </th>
                                );
                            })}
                        </tr>
                    </thead>
                    {(fetching || !records.length) && <tbody><tr><td colSpan={columnCount}>{emptyState}</td></tr></tbody>}
                    {!fetching && Array.from(rowsByGroup, ([label, rows]) => (
                        <tbody key={label}>
                            {label && <tr className="task-table-group"><th scope="rowgroup" colSpan={columnCount}>{label}</th></tr>}
                            {rows.map((record, index) => (
                                <tr key={record.id} data-selected={selected.has(record.id)} data-dragging={dragged === record.id || undefined}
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
                                    {onMove && <td className="task-grip-cell">
                                        <button type="button" className="task-grip" draggable={records.length > 1}
                                            title="Drag or use the Up and Down arrow keys" aria-label={`Reorder ${record.task_name || 'task'} #${record.id}`}
                                            disabled={records.length < 2}
                                            onDragStart={event => {
                                                event.dataTransfer.effectAllowed = 'move';
                                                event.dataTransfer.setData('text/plain', String(record.id));
                                                const row = event.currentTarget.closest('tr');
                                                if (row) event.dataTransfer.setDragImage(row, 25, 24);
                                                setDragged(record.id);
                                            }}
                                            onDragEnd={finishDrag}
                                            onKeyDown={event => {
                                                if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                                                event.preventDefault();
                                                moveBy(record, event.key === 'ArrowUp' ? -1 : 1);
                                            }}>
                                            <svg width="15" height="16" viewBox="0 0 15 16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.3" /><circle cx="10" cy="4" r="1.3" /><circle cx="5" cy="8" r="1.3" /><circle cx="10" cy="8" r="1.3" /><circle cx="5" cy="12" r="1.3" /><circle cx="10" cy="12" r="1.3" /></svg>
                                        </button>
                                    </td>}
                                    <td><input type="checkbox" aria-label={`Select ${record.task_name || 'task'} #${record.id}`} checked={selected.has(record.id)}
                                        onChange={() => toggleRecord(record)} /></td>
                                    {columns.map(column => <td key={column.accessor}>{column.render(record, index)}</td>)}
                                </tr>
                            ))}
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
                        {label && <h2>{label}</h2>}
                        {rows.map((record, index) => (
                            <article key={record.id} data-selected={selected.has(record.id)}>
                                <header>
                                    <input type="checkbox" aria-label={`Select ${record.task_name || 'task'} #${record.id}`}
                                        checked={selected.has(record.id)} onChange={() => toggleRecord(record)} />
                                    <div>{identity?.render(record, index) ?? record.task_name}</div>
                                    {actions?.render(record, index)}
                                </header>
                                {onMove && <div className="task-card-reorder">
                                    <button type="button" aria-label={`Move ${record.task_name || 'task'} #${record.id} up`} disabled={index === 0} onClick={() => moveBy(record, -1)}>↑ Move up</button>
                                    <button type="button" aria-label={`Move ${record.task_name || 'task'} #${record.id} down`} disabled={index === rows.length - 1} onClick={() => moveBy(record, 1)}>↓ Move down</button>
                                </div>}
                                <details>
                                    <summary>Task details</summary>
                                    <dl>{details.map(column => <div key={column.accessor}><dt>{column.title}</dt><dd>{column.render(record, index)}</dd></div>)}</dl>
                                </details>
                            </article>
                        ))}
                    </div>
                ))}
            </div>
            {totalRecords > 0 && <nav className="task-table-pagination" aria-label="Task pages">
                <label>Rows per page <SelectField value={recordsPerPage} onChange={event => onRecordsPerPageChange(Number(event.target.value))}>
                    {recordsPerPageOptions.map(size => <option key={size} value={size}>{size}</option>)}
                </SelectField></label>
                <span>{totalRecords ? (page - 1) * recordsPerPage + 1 : 0}–{Math.min(page * recordsPerPage, totalRecords)} of {totalRecords}</span>
                <div>
                    <button className="btn" type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
                    <button className="btn" type="button" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
                </div>
            </nav>}
        </div>
    );
}
