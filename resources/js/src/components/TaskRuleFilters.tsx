import { Plus, SlidersHorizontal, X } from './Icons';
import DateField from './DateField';
import SelectField from './SelectField';
import './TaskRuleFilters.css';

export type TaskRule = { field: 'name' | 'priority' | 'assignee' | 'due_date' | 'progress'; operator: 'contains' | 'equals' | 'before' | 'after'; value: string };
export type TaskRuleMode = 'all' | 'any';

const fields: { id: TaskRule['field']; label: string }[] = [
    { id: 'name', label: 'Task name' }, { id: 'priority', label: 'Priority' }, { id: 'assignee', label: 'Assignee' },
    { id: 'due_date', label: 'Due date' }, { id: 'progress', label: 'Progress' },
];

export function matchesTaskRules(task: { task_name?: string; priority?: string | null; assignee?: string; due_date?: string | null; completed_at?: string | null }, rules: TaskRule[], mode: TaskRuleMode): boolean {
    const active = rules.filter(rule => rule.value.trim());
    if (!active.length) return true;
    const matches = (rule: TaskRule) => {
        const actual = rule.field === 'name' ? task.task_name : rule.field === 'assignee' ? task.assignee : rule.field === 'progress' ? (task.completed_at ? 'completed' : 'pending') : task[rule.field];
        const value = String(actual ?? '').toLocaleLowerCase().trim();
        const target = rule.value.toLocaleLowerCase().trim();
        if (rule.field === 'due_date') {
            if (!value) return false;
            return rule.operator === 'before' ? value.slice(0, 10) < target : rule.operator === 'after' ? value.slice(0, 10) > target : value.slice(0, 10) === target;
        }
        return rule.operator === 'contains' ? value.includes(target) : value === target;
    };
    return mode === 'any' ? active.some(matches) : active.every(matches);
}

export default function TaskRuleFilters({ rules, mode, onChange, onModeChange, showAssignee = true }: { rules: TaskRule[]; mode: TaskRuleMode; onChange: (rules: TaskRule[]) => void; onModeChange: (mode: TaskRuleMode) => void; showAssignee?: boolean }) {
    const change = (index: number, update: Partial<TaskRule>) => onChange(rules.map((rule, position) => position === index ? { ...rule, ...update } : rule));
    const availableFields = showAssignee ? fields : fields.filter(field => field.id !== 'assignee');
    return <div className="task-rule-filters">
        <div className="task-rule-header"><div className="task-rule-title">
            <SlidersHorizontal size={18} />
            <div><strong>Advanced filters</strong><small>{rules.length ? 'Choose a field, a condition and a value.' : 'Add a condition to narrow the task list.'}</small></div>
        </div>{rules.length > 1 && <SelectField aria-label="Match filter rules" value={mode} onChange={event => onModeChange(event.target.value as TaskRuleMode)}><option value="all">Match all (AND)</option><option value="any">Match any (OR)</option></SelectField>}<button type="button" className="btn btn-outline-secondary" disabled={rules.length >= 8} onClick={() => onChange([...rules, { field: 'name', operator: 'contains', value: '' }])}><Plus size={14} /> Add filter</button></div>
        {rules.length > 0 && <div className="task-rule-list">{rules.map((rule, index) => <div className="task-rule-row" key={index}>
            <span className="task-rule-index" aria-hidden="true">{index + 1}</span>
            <SelectField aria-label={`Filter ${index + 1} field`} value={rule.field} onChange={event => { const field = event.target.value as TaskRule['field']; change(index, { field, operator: field === 'due_date' ? 'equals' : field === 'progress' ? 'equals' : 'contains', value: '' }); }}>{availableFields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}</SelectField>
            <SelectField aria-label={`Filter ${index + 1} operator`} value={rule.operator} onChange={event => change(index, { operator: event.target.value as TaskRule['operator'] })}>
                {rule.field !== 'due_date' && rule.field !== 'progress' && <option value="contains">Contains</option>}
                <option value="equals">{rule.field === 'due_date' ? 'On' : 'Is'}</option>
                {rule.field === 'due_date' && <option value="before">Before</option>}
                {rule.field === 'due_date' && <option value="after">After</option>}
            </SelectField>
            {rule.field === 'progress' ? <SelectField aria-label={`Filter ${index + 1} value`} value={rule.value} onChange={event => change(index, { value: event.target.value })}><option value="">Choose progress</option><option value="pending">Pending</option><option value="completed">Completed</option></SelectField> : rule.field === 'due_date' ? <DateField className="form-input" aria-label={`Filter ${index + 1} value`} value={rule.value} onChange={event => change(index, { value: event.target.value })} /> : <input className="form-input" aria-label={`Filter ${index + 1} value`} type="text" maxLength={120} value={rule.value} onChange={event => change(index, { value: event.target.value })} placeholder={rule.field === 'assignee' ? 'Name' : rule.field === 'priority' ? 'e.g. high' : 'Enter a value'} />}
            <button type="button" className="orbit-icon-button" aria-label={`Remove filter ${index + 1}`} onClick={() => onChange(rules.filter((_, position) => position !== index))}><X size={16} /></button>
        </div>)}</div>}
        {rules.some(rule => rule.value) && <div className="task-rule-chips" aria-label="Active filters">{rules.map((rule, index) => rule.value ? <button type="button" key={`${rule.field}-${index}`} aria-label={`Remove ${fields.find(field => field.id === rule.field)?.label} filter: ${rule.value}`} onClick={() => onChange(rules.filter((_, position) => position !== index))}>{fields.find(field => field.id === rule.field)?.label} {rule.operator === 'contains' ? 'contains' : rule.operator === 'before' ? 'before' : rule.operator === 'after' ? 'after' : 'is'} {rule.value}<X size={12} aria-hidden="true" /></button> : null)}</div>}
    </div>;
}
