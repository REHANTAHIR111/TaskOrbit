import { useState, type ReactNode } from 'react';
import { Popover, PopoverButton, PopoverPanel } from '@headlessui/react';
import { CalendarDays, FileText, LayoutDashboard, ListTodo, Plus } from './Icons';

export type TaskView = 'list' | 'board' | 'calendar' | 'knowledge';

const extras = [
    { id: 'calendar' as const, label: 'Calendar', description: 'See scheduled tasks by day, week, or month.', Icon: CalendarDays },
    { id: 'knowledge' as const, label: 'Knowledge', description: 'Keep pages, tables, and files with your work.', Icon: FileText },
];

export default function TaskViewTabs({ view, select, scope, list }: {
    view: TaskView; select: (view: TaskView) => void; scope: string; list: ReactNode;
}) {
    const key = 'taskorbit:view-tabs:' + localStorage.getItem('user_id') + ':' + scope;
    const [hidden, setHidden] = useState<TaskView[]>(() => {
        try {
            const stored: unknown = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(stored) ? stored.filter(item => item === 'calendar' || item === 'knowledge') : [];
        } catch { return []; }
    });
    return <div className="task-view-switch" role="group" aria-label="Task view">
        <button type="button" aria-pressed={view === 'list'} onClick={() => select('list')}>{list}</button>
        <button type="button" aria-pressed={view === 'board'} onClick={() => select('board')}>Board</button>
        {extras.filter(item => !hidden.includes(item.id)).map(item => <button key={item.id} type="button" aria-pressed={view === item.id} onClick={() => select(item.id)}>{item.label}</button>)}
        <Popover>
            <PopoverButton className="task-add-view" aria-label="Add tab"><Plus size={16} /></PopoverButton>
            <PopoverPanel portal anchor="bottom start" className="task-view-picker" aria-label="Manage view tabs">{({ close }) => <>
                <h3>Task views</h3><div className="task-view-picker-grid">
                <div className="task-view-picker-shortcuts">
                    <button type="button" onClick={() => { select('list'); close(); }}><ListTodo size={24} /><span><strong>List</strong><small>Organize tasks in rows and columns.</small></span></button>
                    <button type="button" onClick={() => { select('board'); close(); }}><LayoutDashboard size={24} /><span><strong>Board</strong><small>Track progress by workflow stage.</small></span></button>
                </div>
                {extras.map(({ id, label, description, Icon }) => <label key={id}>
                    <Icon size={24} /><span><strong>{label}</strong><small>{description}</small></span>
                    <input type="checkbox" checked={!hidden.includes(id)} onChange={event => {
                        const next = event.target.checked ? hidden.filter(item => item !== id) : [...hidden, id];
                        setHidden(next); localStorage.setItem(key, JSON.stringify(next));
                        if (event.target.checked) select(id);
                        else if (view === id) select('list');
                    }} aria-label={'Show ' + label + ' tab'} />
                </label>)}
            </div></>}</PopoverPanel>
        </Popover>
    </div>;
}
