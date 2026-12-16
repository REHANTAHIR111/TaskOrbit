import { useEffect } from 'react';
import type { RouterProviderProps } from 'react-router-dom';
import { Building2, CalendarDays, Clock3, Copy, ExternalLink, ListTodo, LogIn, Pencil, Plus, RefreshCw, Scissors, ClipboardPaste, TextSelect, UserPlus, KeyRound } from 'lucide-react';
import { useContextMenu, handledContextEvents, type ContextAction } from './ContextMenu';
import { workspaceDestination } from './WorkspaceLink';

// Mounted beside the router: includes auth screens, loading states and portal content.
export default function SiteInteractions({ router }: { router: RouterProviderProps['router'] }) {
    const { openAt, close, view } = useContextMenu();
    useEffect(() => {
        const fine = matchMedia('(pointer: fine)');
        const root = document.documentElement;
        let frame = 0;
        let point: { x: number; y: number } | null = null;
        let current = '';
        const setText = (text: boolean) => {
            const next = text ? 'var(--orbit-cursor-text)' : '';
            if (current === next) return;
            current = next;
            if (next) root.style.setProperty('--orbit-cursor-auto', next);
            else root.style.removeProperty('--orbit-cursor-auto');
        };
        // Native caret hit-testing distinguishes text glyphs from a paragraph's
        // empty padding. Cursor movement itself remains hardware-rendered.
        const inspect = () => {
            frame = 0;
            if (!fine.matches || !point) { setText(false); return; }
            const { x, y } = point;
            const target = document.elementFromPoint(x, y);
            if (!target || getComputedStyle(target).userSelect === 'none') { setText(false); return; }
            const caretDocument = document as Document & {
                caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
                caretRangeFromPoint?: (x: number, y: number) => Range | null;
            };
            const position = caretDocument.caretPositionFromPoint?.(x, y);
            const caret = position ? null : caretDocument.caretRangeFromPoint?.(x, y);
            const node = position?.offsetNode ?? caret?.startContainer;
            const offset = position?.offset ?? caret?.startOffset ?? 0;
            if (!node || node.nodeType !== Node.TEXT_NODE || !node.textContent || !target.contains(node)) { setText(false); return; }
            const range = document.createRange();
            for (const index of [offset, offset - 1]) {
                if (index < 0 || index >= node.textContent.length) continue;
                range.setStart(node, index); range.setEnd(node, index + 1);
                if (Array.from(range.getClientRects()).some(rect => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)) { setText(true); return; }
            }
            setText(false);
        };
        const schedule = () => { if (!frame) frame = requestAnimationFrame(inspect); };
        const move = (event: PointerEvent) => { if (event.pointerType === 'touch') return; point = { x: event.clientX, y: event.clientY }; schedule(); };
        const reset = () => { point = null; setText(false); };
        document.addEventListener('pointermove', move, { passive: true });
        document.addEventListener('pointerover', move, { passive: true });
        document.addEventListener('mouseleave', reset);
        window.addEventListener('scroll', schedule, true);
        window.addEventListener('blur', reset);
        fine.addEventListener('change', schedule);
        return () => {
            cancelAnimationFrame(frame); root.style.removeProperty('--orbit-cursor-auto');
            document.removeEventListener('pointermove', move); document.removeEventListener('pointerover', move); document.removeEventListener('mouseleave', reset);
            window.removeEventListener('scroll', schedule, true); window.removeEventListener('blur', reset); fine.removeEventListener('change', schedule);
        };
    }, []);

    useEffect(() => {
        const show = (event: MouseEvent | KeyboardEvent) => {
            if (handledContextEvents.has(event)) return;
            let element = event.target instanceof Element ? event.target : document.body;
            while (!(element instanceof HTMLElement) && element.parentElement) element = element.parentElement;
            const target = element instanceof HTMLElement ? element : document.body;
            if (target.closest('.orbit-context-menu')) { handledContextEvents.add(event); return; }
            handledContextEvents.add(event);
            const rect = target.getBoundingClientRect();
            const point = { x: 'clientX' in event ? event.clientX : rect.left, y: 'clientY' in event ? event.clientY : rect.bottom, trigger: target };
            const location = router.state.location;
            const auth = location.pathname.startsWith('/auth/');
            const navigate = (path: string) => router.navigate(path);
            const copy = (text: string) => navigator.clipboard.writeText(text);
            const field = target.closest<HTMLInputElement | HTMLTextAreaElement>('input, textarea');
            const editable = target.closest<HTMLElement>('[contenteditable="true"]');
            const selected = window.getSelection()?.toString() || '';
            let actions: ContextAction[];
            if (field && (field instanceof HTMLTextAreaElement || /^(text|search|email|url|tel|password|number)$/.test(field.type))) {
                const start = field.selectionStart ?? 0;
                const end = field.selectionEnd ?? field.value.length;
                const writable = !field.disabled && !field.readOnly;
                const selection = field.value.slice(start, end);
                const replace = (value: string) => {
                    field.focus();
                    const next = field.value.slice(0, start) + value + field.value.slice(end);
                    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
                    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(field, next);
                    field.dispatchEvent(new Event('input', { bubbles: true }));
                    field.dispatchEvent(new Event('change', { bubbles: true }));
                    try { field.setSelectionRange(start + value.length, start + value.length); } catch { /* Number/email inputs do not expose a selection range. */ }
                };
                actions = [
                    { label: 'Copy', icon: Copy, disabled: field.type === 'password' || !selection, run: () => copy(selection) },
                    { label: 'Cut', icon: Scissors, disabled: field.type === 'password' || !writable || !selection, run: async () => { await copy(selection); replace(''); } },
                    { label: 'Paste', icon: ClipboardPaste, disabled: !writable || !navigator.clipboard?.readText, run: async () => replace(await navigator.clipboard.readText()) },
                    { label: 'Select all', icon: TextSelect, disabled: field.disabled || !field.value, run: () => { field.focus(); field.select(); } },
                ];
            } else if (editable) {
                const range = window.getSelection()?.rangeCount ? window.getSelection()!.getRangeAt(0).cloneRange() : null;
                const restoreSelection = () => { editable.focus(); const selection = window.getSelection(); if (range && selection) { selection.removeAllRanges(); selection.addRange(range); } };
                actions = [
                    { label: 'Copy', icon: Copy, disabled: !selected, run: () => copy(selected) },
                    { label: 'Cut', icon: Scissors, disabled: !selected || !range, run: async () => { await copy(selected); restoreSelection(); document.execCommand('delete'); } },
                    { label: 'Paste', icon: ClipboardPaste, disabled: !navigator.clipboard?.readText, run: async () => { const text = await navigator.clipboard.readText(); restoreSelection(); if (!document.execCommand('insertText', false, text)) throw new Error('Paste is unavailable'); } },
                    { label: 'Select all', icon: TextSelect, run: () => { editable.focus(); const range = document.createRange(); range.selectNodeContents(editable); const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range); } },
                ];
            } else {
                const link = target.closest<HTMLAnchorElement>('a[href]');
                const url = link ? new URL(link.href, window.location.href) : null;
                const id = target.closest<HTMLElement>('[data-context-task-id]')?.dataset.contextTaskId;
                const taskPath = id && /^[1-9]\d*$/.test(id) ? `/tasks/edit/${id}` : url?.origin === window.location.origin && /^\/(?:tasks\/edit\/[1-9]\d*|workspaces\/[1-9]\d*\/teams\/[1-9]\d*\/tasks\/[1-9]\d*\/edit)$/.test(url.pathname) ? url.pathname : null;
                actions = taskPath ? [
                    { label: 'Edit task', icon: Pencil, run: () => navigate(taskPath) },
                    { label: 'Open in new tab', icon: ExternalLink, run: () => window.open(taskPath, '_blank', 'noopener,noreferrer') },
                    { label: 'Copy task link', icon: Copy, run: () => copy(new URL(taskPath, window.location.origin).href) },
                ] : auth ? [
                    { label: 'Sign in', icon: LogIn, run: () => navigate('/auth/login') },
                    { label: 'Create account', icon: UserPlus, run: () => navigate('/auth/register') },
                    { label: 'Reset password', icon: KeyRound, run: () => navigate('/auth/forgot-password') },
                ] : [
                    { label: 'New task', icon: Plus, run: () => router.navigate(workspaceDestination('/tasks/create', location)) },
                    { label: 'All tasks', icon: ListTodo, run: () => navigate('/tasklist') },
                    { label: 'Calendar', icon: CalendarDays, run: () => navigate('/calendar') },
                    { label: 'Workspaces', icon: Building2, run: () => navigate('/workspaces') },
                    { label: 'Working hours', icon: Clock3, run: () => router.navigate(workspaceDestination('/slotsetting', location)) },
                ];
                if (selected) actions.push({ label: 'Copy selected text', icon: Copy, separator: true, run: () => copy(selected) });
                if (link && !taskPath && url && /^(https?:)$/.test(url.protocol)) actions.push({ label: 'Copy link', icon: Copy, run: () => copy(url.href) }, { label: 'Open link in new tab', icon: ExternalLink, run: () => window.open(url.href, '_blank', 'noopener,noreferrer') });
                actions.push({ label: 'Copy page link', icon: Copy, separator: true, run: () => copy(window.location.href) }, { label: 'Reload page', icon: RefreshCw, run: () => window.location.reload() });
            }
            event.preventDefault();
            openAt(point, field || editable ? 'Text actions' : auth ? 'TaskOrbit account' : 'TaskOrbit', actions);
        };
        // Capture prevents native menus even when a widget stops propagation; the bubble
        // fallback leaves specific task/selection menus in control of their own actions.
        const preventNative = (event: MouseEvent) => {
            event.preventDefault();
            queueMicrotask(() => { if (!handledContextEvents.has(event)) show(event); });
        };
        const keyboard = (event: KeyboardEvent) => { if (!event.defaultPrevented && (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey)) show(event); };
        document.addEventListener('contextmenu', preventNative, true);
        document.addEventListener('contextmenu', show);
        document.addEventListener('keydown', keyboard);
        const unsubscribe = router.subscribe(close);
        return () => { document.removeEventListener('contextmenu', preventNative, true); document.removeEventListener('contextmenu', show); document.removeEventListener('keydown', keyboard); unsubscribe(); };
    }, [router, openAt, close]);
    return view;
}
