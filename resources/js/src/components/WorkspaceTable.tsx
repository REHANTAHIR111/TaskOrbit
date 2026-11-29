import { DataTable, type DataTableProps } from 'mantine-datatable';

type Record = { id: number | string; task_name?: string };

export default function WorkspaceTable<T extends Record>(props: DataTableProps<T>) {
    const { columns, fetching, noRecordsText, records, selectedRecords, onSelectedRecordsChange, page, recordsPerPage, totalRecords, onPageChange } = props;
    const pages = Math.max(1, Math.ceil((totalRecords ?? 0) / (recordsPerPage ?? 10)));
    const fields = columns ?? [];
    const identity = fields.find(column => column.accessor === 'task_name');
    const actions = fields.find(column => column.accessor === 'action');
    const details = fields.filter(column => column !== identity && column !== actions);

    return (
        <>
            <div className="orbit-table-region"><DataTable {...props} /></div>
            <div className="orbit-mobile-records" aria-busy={fetching}>
                {fetching && <p className="orbit-record-message" role="status">Loading tasks…</p>}
                {!fetching && !records?.length && <p className="orbit-record-message">{noRecordsText}</p>}
                {records?.map((record, index) => {
                    const checked = Boolean(selectedRecords?.some(selected => selected.id === record.id));
                    return (
                        <article key={record.id} className="orbit-record" data-selected={checked}>
                            <div className="orbit-record-summary">
                                {onSelectedRecordsChange && <input type="checkbox" aria-label={`Select ${record.task_name || 'task ' + record.id}`} checked={checked} onChange={() => onSelectedRecordsChange(checked ? (selectedRecords ?? []).filter(selected => selected.id !== record.id) : [...(selectedRecords ?? []), record])} />}
                                <div>{identity?.render?.(record, index) ?? record.task_name ?? 'Untitled task'}</div>
                                {actions?.render?.(record, index)}
                            </div>
                            <details><summary>Task details</summary><dl>
                                {details.map(column => <div key={String(column.accessor)}>
                                    <dt>{column.title}</dt><dd>{column.render?.(record, index) ?? '—'}</dd>
                                </div>)}
                            </dl></details>
                        </article>
                    );
                })}
                {onPageChange && pages > 1 && <nav className="orbit-record-pagination" aria-label="Task pages">
                    <button className="btn btn-outline-secondary" type="button" disabled={(page ?? 1) <= 1} onClick={() => onPageChange((page ?? 1) - 1)}>Previous</button>
                    <span>{page} of {pages}</span>
                    <button className="btn btn-outline-secondary" type="button" disabled={(page ?? 1) >= pages} onClick={() => onPageChange((page ?? 1) + 1)}>Next</button>
                </nav>}
            </div>
        </>
    );
}
