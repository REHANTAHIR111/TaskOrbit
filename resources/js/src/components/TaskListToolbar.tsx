import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowRight, Bookmark, CalendarDays, Check, ChevronRight, ChevronDown, Clock3, Columns3, Flag, Layers, ListTodo, Search, SlidersHorizontal, UserRound, X } from './Icons';
import './TaskListToolbar.css';

const viewIcons = { List: ListTodo, Columns: Columns3, Layers, Flag, Calendar: CalendarDays, Bookmark };
type ViewIcon = keyof typeof viewIcons;
type ListedTask = { id: number; task_name: string; subtask_ids?: number[] };

const sections = {
    columns: ['Show/hide columns', Columns3],
    filter: ['Filters', SlidersHorizontal],
    sort: ['Sorts', ArrowDown],
    group: ['Groups', Layers],
    views: ['Saved views', Bookmark],
    search: ['Search', Search],
} as const;
type Section = keyof typeof sections;
const groupLabels = { progress: 'Progress', schedule: 'Schedule', due_date: 'Due date', priority: 'Priority', assignee: 'Assignee', stage: 'Workflow stage', deleted: 'Deletion date' };
const groupIcons = { progress: ListTodo, schedule: Clock3, due_date: CalendarDays, priority: Flag, assignee: UserRound, stage: Layers, deleted: CalendarDays };

export type ListTools = {
    add?: ReactNode;
    search: ReactNode;
    searching: boolean;
    filters?: ReactNode;
    filterCount?: number;
    reset?: () => void;
    sorts: ReactNode;
    views?: ReactNode;
    groups?: (keyof typeof groupLabels)[];
    group?: string;
    onGroup?: (key: string) => void;
    title?: string;
    rename?: (value: string) => void;
    icon?: ViewIcon;
    setIcon?: (value: ViewIcon) => void;
    expanded?: boolean;
    setExpanded?: (value: boolean) => void;
};

export function useListName(scope: string) {
    const key = 'taskorbit:list-name:' + localStorage.getItem('user_id') + ':' + scope;
    const [name, setName] = useState(() => localStorage.getItem(key) || 'List');
    const [expanded, setExpanded] = useState(false);
    const [icon, setIcon] = useState<ViewIcon>('List');
    useEffect(() => {
        setName(localStorage.getItem(key) || 'List');
        setExpanded(localStorage.getItem(key + ':expanded') === 'yes');
        const saved = localStorage.getItem(key + ':icon');
        setIcon(saved && Object.hasOwn(viewIcons, saved) ? saved as ViewIcon : 'List');
    }, [key]);
    const Glyph = viewIcons[icon];
    return {
        title: name, icon, expanded, Glyph,
        setIcon(value: ViewIcon) { setIcon(value); localStorage.setItem(key + ':icon', value); },
        setExpanded(value: boolean) { setExpanded(value); localStorage.setItem(key + ':expanded', value ? 'yes' : 'no'); },
        rename(value: string) {
            setName(value);
            localStorage.setItem(key, value.trim() || 'List');
        },
    };
}

export function SubtaskLinks({ ids, tasks, expanded, path }: { ids?: number[]; tasks: Map<number, ListedTask>; expanded: boolean; path: string }) {
    const [custom, setCustom] = useState<boolean>();
    const children = ids?.map(id => tasks.get(Number(id))).filter((child): child is ListedTask => !!child);
    if (!children?.length) return null;
    const open = custom ?? expanded;
    return <div className="list-children">
        <button type="button" aria-expanded={open} onClick={() => setCustom(!open)}><ChevronDown size={12} />{children.length} {children.length === 1 ? 'subtask' : 'subtasks'}</button>
        {open && children.map(child => <Link to={path.replace(':id', String(child.id))} key={child.id}>{child.task_name}</Link>)}
    </div>;
}

export default function TaskListToolbar({ tools, columns, hiddenCount = 0 }: { tools: ListTools; columns?: ReactNode; hiddenCount?: number }) {
    const { group, groups, onGroup, filterCount = 0 } = tools;
    const [iconsOpen, setIconsOpen] = useState(false);
    const ViewGlyph = viewIcons[tools.icon || 'List'];
    const grouped = Boolean(group && group !== 'none' && groups);
    const [section, setSection] = useState<Section | 'options' | null>(null);
    const [drawer, setDrawer] = useState(false);
    const bar = useRef<HTMLDivElement>(null);
    const panel = useRef<HTMLDivElement>(null);
    const origin = useRef<HTMLButtonElement | null>(null);
    const id = useId();
    const close = (restore = true) => {
        setSection(null);
        if (restore) origin.current?.focus({ preventScroll: true });
    };
    useEffect(() => {
        if (!section) return;
        const dismiss = (event: PointerEvent) => {
            const target = event.target as HTMLElement;
            if (!bar.current?.contains(target) && !target.closest('[role="dialog"], .workspace-select__menu, .flatpickr-calendar, [data-headlessui-portal]')) close(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[role="dialog"], .workspace-select__menu')) close();
        };
        const size = () => {
            if (!bar.current || !panel.current) return;
            const top = bar.current.getBoundingClientRect().top;
            panel.current.style.setProperty('--list-space', Math.max(180, window.innerHeight - Math.max(0, top) - 12) + 'px');
        };
        size();
        const active = panel.current?.querySelector<HTMLElement>(section === 'search' ? 'input[type="search"]' : 'header button');
        active?.focus({ preventScroll: true });
        document.addEventListener('pointerdown', dismiss);
        document.addEventListener('keydown', escape);
        window.addEventListener('resize', size);
        window.addEventListener('scroll', size, true);
        return () => {
            document.removeEventListener('pointerdown', dismiss);
            document.removeEventListener('keydown', escape);
            window.removeEventListener('resize', size);
            window.removeEventListener('scroll', size, true);
        };
    }, [section]);
    const trigger = (key: Section | 'options', label: string, active = false) => {
        const Glyph = key === 'options' ? SlidersHorizontal : sections[key][1];
        return <button type="button" aria-label={label} aria-controls={id} aria-expanded={section === key && (!drawer || key === 'options')} data-active={active}
            onClick={event => {
                if (section === key) return close();
                origin.current = event.currentTarget;
                setDrawer(key === 'options');
                setSection(key);
            }}><Glyph size={15} />{key !== 'search' && <span>{label}</span>}</button>;
    };
    const available: Partial<Record<Section, ReactNode>> = {
        columns, filter: tools.filters, sort: tools.sorts, views: tools.views, search: tools.search,
        group: groups && <div className="list-group-options">
            {groups.map(key => {
                const Glyph = groupIcons[key];
                return <button type="button" key={key} aria-pressed={key === group} onClick={() => { onGroup?.(key); close(); }}>
                    <Glyph size={16} />{groupLabels[key]}{group === key && <Check size={15} />}
                </button>;
            })}
            {grouped && <button type="button" onClick={() => { onGroup?.('none'); close(); }}><X size={15} />Clear grouping</button>}
        </div>,
    };
    return <div className="list-tools" ref={bar}>
        <div className="list-tools-add">{tools.add}</div>
        <div className="list-tools-links">
            {tools.filters && trigger('filter', filterCount ? 'Filter: ' + filterCount : 'Filter', !!filterCount)}
            {trigger('sort', 'Sort')}
            {groups && <div className="list-group-chip">{trigger('group', grouped ? 'Groups: 1' : 'Group', grouped)}
                {grouped && <button type="button" data-active="true" aria-label="Clear grouping" onClick={() => { onGroup?.('none'); close(false); }}><X size={12} /></button>}
            </div>}
            {trigger('options', 'Options', drawer && !!section)}
            {trigger('search', 'Search', tools.searching)}
        </div>
        <div id={id} ref={panel} className="list-tools-panel" hidden={!section} data-section={section} data-drawer={drawer} role="region" aria-label="List controls">
            <header>
                {drawer && section !== 'options' && <button type="button" aria-label="Back to options" onClick={() => setSection('options')}><ArrowRight size={15} style={{ transform: 'rotate(180deg)' }} /></button>}
                <strong>{section && section !== 'options' ? sections[section][0] : tools.title || 'List'}</strong>
                {section === 'filter' && tools.reset && <button type="button" onClick={tools.reset}>Clear filters</button>}
                <button type="button" aria-label="Close list controls" onClick={() => close()}>{drawer ? <ArrowRight size={18} /> : <X size={15} />}</button>
            </header>
            {section === 'options' && <div className="list-tools-index">
                {tools.rename && <div className="list-tools-title">
                    <div>Icon<button type="button" aria-label="Choose view icon" aria-expanded={iconsOpen} onClick={() => setIconsOpen(!iconsOpen)}><ViewGlyph size={18} /></button></div>
                    <label>View name<input className="form-input" maxLength={40} value={tools.title} onChange={event => tools.rename?.(event.target.value)} onBlur={() => tools.rename?.(tools.title?.trim() || 'List')} /></label>
                    {iconsOpen && <div className="list-tools-icons">{(Object.keys(viewIcons) as ViewIcon[]).map(key => {
                        const Icon = viewIcons[key];
                        return <button type="button" key={key} aria-label={key + ' icon'} aria-pressed={key === tools.icon} onClick={() => { tools.setIcon?.(key); setIconsOpen(false); }}><Icon size={17} /></button>;
                    })}</div>}
                </div>}
                {(Object.keys(available) as Section[]).map(key => {
                    if (!available[key] || key === 'search') return null;
                    const [label, Glyph] = sections[key];
                    return <button type="button" key={key} onClick={() => setSection(key)}><Glyph size={16} />{label}
                        <small>{key === 'columns' ? hiddenCount + ' hidden' : key === 'group' && grouped ? '1 applied' : key === 'filter' && filterCount ? filterCount + ' applied' : ''}</small>
                        <ChevronRight size={14} /></button>;
                })}
                {tools.rename && tools.setExpanded && <button type="button" onClick={() => tools.setExpanded?.(!tools.expanded)}>
                    <ListTodo size={16} /> Subtasks <small>{tools.expanded ? 'Expanded' : 'Collapsed'}</small><ChevronDown size={14} />
                </button>}
            </div>}
            {(Object.keys(available) as Section[]).map(key => available[key] && <div className="list-tools-content" hidden={section !== key} key={key}>{available[key]}</div>)}
        </div>
    </div>;
}
