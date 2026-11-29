import type { ReactNode } from 'react';
import './TaskTable.css';

export type TaskSort = { columnAccessor: string; direction: 'asc' | 'desc' };

type Column<T> = { accessor: string; title: ReactNode; sortable?: boolean; render: (record: T, index: number) => ReactNode };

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
    group?: (record: T) => string;
};

export default function TaskTable<T extends { id: number | string; task_name?: string }>({
    columns, records, selectedRecords, onSelectedRecordsChange, sortStatus, onSortStatusChange, page, recordsPerPage, totalRecords,
    onPageChange, recordsPerPageOptions, onRecordsPerPageChange, fetching, noRecordsText, group,
}: TaskTableProps<T>) {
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

    return (
        <div className="task-table" aria-busy={fetching}>
            <div className="task-table-scroll" role="region" aria-label="Task records" tabIndex={0}>
                <table>
                    <thead>
                        <tr>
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
                    {(fetching || !records.length) && <tbody><tr><td colSpan={columns.length + 1}><p className="task-table-message" role="status">{fetching ? 'Loading tasks…' : noRecordsText}</p></td></tr></tbody>}
                    {!fetching && Array.from(rowsByGroup, ([label, rows]) => (
                        <tbody key={label}>
                            {label && <tr className="task-table-group"><th scope="rowgroup" colSpan={columns.length + 1}>{label}</th></tr>}
                            {rows.map((record, index) => (
                                <tr key={record.id} data-selected={selected.has(record.id)}>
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
                {(fetching || !records.length) && <p className="task-table-message" role="status">{fetching ? 'Loading tasks…' : noRecordsText}</p>}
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
                                <details>
                                    <summary>Task details</summary>
                                    <dl>{details.map(column => <div key={column.accessor}><dt>{column.title}</dt><dd>{column.render(record, index)}</dd></div>)}</dl>
                                </details>
                            </article>
                        ))}
                    </div>
                ))}
            </div>
            <nav className="task-table-pagination" aria-label="Task pages">
                <label>Rows per page <select value={recordsPerPage} onChange={event => onRecordsPerPageChange(Number(event.target.value))}>
                    {recordsPerPageOptions.map(size => <option key={size} value={size}>{size}</option>)}
                </select></label>
                <span>{totalRecords ? (page - 1) * recordsPerPage + 1 : 0}–{Math.min(page * recordsPerPage, totalRecords)} of {totalRecords}</span>
                <div>
                    <button className="btn" type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
                    <button className="btn" type="button" disabled={page >= pages} onClick={() => onPageChange(page + 1)}>Next</button>
                </div>
            </nav>
        </div>
    );
}
