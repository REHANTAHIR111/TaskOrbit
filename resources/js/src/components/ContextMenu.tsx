import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { OutlineIcons, type OrbitIcon } from './Icons';
import './ContextMenu.css';

export const handledContextEvents = new WeakSet<Event>();
const menuOpenedEvent = 'taskorbit:context-menu-opened';

export type ContextAction = { label: string; icon?: OrbitIcon; run: () => unknown; disabled?: boolean; danger?: boolean; separator?: boolean };
type MenuState = { x: number; y: number; title: string; actions: ContextAction[]; trigger: HTMLElement; error?: string };

export function useContextMenu() {
    const [menu, setMenu] = useState<MenuState>();
    const owner = useRef(Symbol('context-menu'));
    const currentOpening = useRef(0);
    useEffect(() => {
        const dismissOther = (event: Event) => { if ((event as CustomEvent).detail !== owner.current) { currentOpening.current++; setMenu(undefined); } };
        window.addEventListener(menuOpenedEvent, dismissOther);
        return () => window.removeEventListener(menuOpenedEvent, dismissOther);
    }, []);
    const ref = useRef<HTMLDivElement>(null);
    const close = useCallback(() => setMenu(undefined), []);
    const openAt = useCallback((point: { x: number; y: number; trigger: HTMLElement }, title: string, actions: ContextAction[]) => {
        currentOpening.current++;
        window.dispatchEvent(new CustomEvent(menuOpenedEvent, { detail: owner.current }));
        setMenu({ ...point, title, actions: [...actions.filter(action => !action.danger), ...actions.filter(action => action.danger)] });
    }, []);
    const open = (event: MouseEvent<HTMLElement> | KeyboardEvent<HTMLElement>, title: string, actions: ContextAction[]) => {
        if (event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]')) return;
        event.preventDefault(); event.stopPropagation();
        handledContextEvents.add(event.nativeEvent);
        const rect = event.currentTarget.getBoundingClientRect();
        openAt({ x: 'clientX' in event ? event.clientX : rect.left, y: 'clientY' in event ? event.clientY : rect.bottom, trigger: event.currentTarget }, title, actions);
    };
    useLayoutEffect(() => {
        if (!menu || !ref.current) return;
        const box = ref.current.getBoundingClientRect();
        ref.current.style.left = `${Math.max(8, Math.min(menu.x, window.innerWidth - box.width - 8))}px`;
        ref.current.style.top = `${Math.max(8, Math.min(menu.y, window.innerHeight - box.height - 8))}px`;
        ref.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    }, [menu]);
    useEffect(() => {
        if (!menu) return;
        const close = (event: Event) => { if (!ref.current?.contains(event.target as Node)) setMenu(undefined); };
        const dismiss = () => setMenu(undefined);
        document.addEventListener('pointerdown', close, true);
        document.addEventListener('contextmenu', close, true);
        window.addEventListener('resize', dismiss);
        window.addEventListener('scroll', close, true);
        return () => {
            document.removeEventListener('pointerdown', close, true);
            document.removeEventListener('contextmenu', close, true);
            window.removeEventListener('resize', dismiss);
            window.removeEventListener('scroll', close, true);
        };
    }, [menu]);
    const keyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || []);
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'Escape' || event.key === 'Tab') {
            if (event.key === 'Escape') { event.preventDefault(); menu?.trigger.focus(); }
            setMenu(undefined); return;
        }
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : event.key === 'ArrowDown' ? (current + 1) % buttons.length : event.key === 'ArrowUp' ? (current - 1 + buttons.length) % buttons.length : -1;
        if (index >= 0) { event.preventDefault(); buttons[index]?.focus(); }
    };
    const view = menu ? createPortal(<div ref={ref} role="menu" aria-label={menu.title} className="orbit-context-menu" style={{ left: menu.x, top: menu.y }} onKeyDown={keyDown} onContextMenu={event => { event.preventDefault(); event.stopPropagation(); handledContextEvents.add(event.nativeEvent); }}>
        {menu.error && <p role="alert" className="orbit-context-error">{menu.error}</p>}
        <OutlineIcons.Provider value={true}>
            {menu.actions.map((action, index) => <Fragment key={`${index}-${action.label}`}>
                {index > 0 && (action.separator || (action.danger && !menu.actions[index - 1].danger)) && <div role="separator" className="orbit-context-divider" />}
                <button type="button" role="menuitem" disabled={action.disabled} className={action.danger ? 'is-danger' : undefined} onClick={() => {
                    const snapshot = menu; const opening = currentOpening.current; setMenu(undefined); menu.trigger.focus();
                    void Promise.resolve().then(() => action.run()).catch(() => { if (opening === currentOpening.current) setMenu({ ...snapshot, error: 'Unable to complete this action. Please try again.' }); });
                }}><span className="orbit-context-icon">{action.icon && <action.icon size={17} aria-hidden="true" />}</span><span>{action.label}</span></button>
            </Fragment>)}
        </OutlineIcons.Provider>
    </div>, menu.trigger.closest('[role="dialog"], [role="alertdialog"]') || document.body) : null;
    return { open, openAt, close, view };
}
