import { useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, GripVertical, Plus } from './Icons';
import './TaskBoard.css';

export type BoardStage = { id: string; label: string };
export type BoardTask = { id: number; task_name: string; description?: string; stage: string; workflow?: boolean; assignee?: string; priority?: string | null; due_date?: string | null; href: string };

export default function TaskBoard({ tasks, stages, onMove, onOpenStage, onAddTask, busy = false }: {
    tasks: BoardTask[];
    stages: BoardStage[];
    onMove: (task: BoardTask, target: string) => Promise<void> | void;
    onAddTask?: (stage: BoardStage) => void;
    onOpenStage?: (task: BoardTask) => void;
    busy?: boolean;
}) {
    const [dragged, setDragged] = useState<number | null>(null);
    const [over, setOver] = useState<string | null>(null);
    const drop = (event: DragEvent<HTMLElement>, stage: string) => {
        event.preventDefault();
        const id = Number(event.dataTransfer.getData('text/taskorbit-task'));
        const task = tasks.find(item => item.id === id);
        setDragged(null); setOver(null);
        if (task && task.stage !== stage && !busy) void onMove(task, stage);
    };

    return <div className="task-board" aria-label="Task board" role="region">
        {stages.map(stage => {
            const cards = tasks.filter(task => task.stage === stage.id);
            return <section key={stage.id} className={`task-board-column${over === stage.id ? ' is-drop-target' : ''}`}
                aria-label={`${stage.label}, ${cards.length} tasks`}
                onDragOver={event => { if (!busy && dragged !== null) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setOver(stage.id); } }}
                onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOver(null); }}
                onDrop={event => drop(event, stage.id)}>
                <header className="task-board-column-heading"><span>{stage.label}</span><strong>{cards.length}</strong></header>
                <div className="task-board-cards">{cards.length ? cards.map(task => <article key={task.id} className="task-board-card" draggable={!busy}
                    onClick={event => {
                        if (!(event.target as Element).closest('a, button, input, select, textarea, label') && !window.getSelection()?.toString()) event.currentTarget.querySelector('a')?.click();
                    }}
                    onDragStart={event => { event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/taskorbit-task', String(task.id)); setDragged(task.id); }}
                    onDragEnd={() => { setDragged(null); setOver(null); }}>
                    <div className="task-board-card-meta">
                        {task.priority && <span className="task-board-priority" data-priority={task.priority.toLowerCase()}>{task.priority}</span>}
                        {task.due_date && <span><CalendarDays size={13} />{String(task.due_date).slice(0, 10)}</span>}
                        <GripVertical size={15} aria-hidden="true" />
                    </div>
                    <div className="task-board-card-top"><Link to={task.href}>{task.task_name}</Link></div>
                    {task.description && <p className="task-board-description">{task.description}</p>}
                    <div className="task-board-card-foot">
                        {task.assignee && <span><span className="orbit-avatar" aria-hidden="true">{task.assignee[0]}</span>{task.assignee}</span>}
                        <small>#{task.id}</small>
                    </div>
                    {task.workflow ? onOpenStage && <button type="button" className="task-board-stage-action" disabled={busy} onClick={() => onOpenStage(task)}>Open workflow</button>
                        : stages.some(item => item.id === (task.stage === 'completed' ? 'pending' : 'completed')) && <button type="button" className="task-board-stage-action" disabled={busy} onClick={() => void onMove(task, task.stage === 'completed' ? 'pending' : 'completed')}>{task.stage === 'completed' ? 'Reopen task' : 'Complete task'}</button>}
                </article>) : !onAddTask && <p className="task-board-empty">Drop a task here</p>}
                    {onAddTask && <button type="button" className="task-group-add" disabled={busy} aria-label={`Add task to ${stage.label}`} onClick={() => onAddTask(stage)}><Plus size={15} />Add task</button>}
                </div>
            </section>;
        })}
    </div>;
}
