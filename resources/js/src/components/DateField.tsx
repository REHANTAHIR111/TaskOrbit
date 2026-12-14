import { useEffect, useRef, useState, type InputHTMLAttributes, type ChangeEvent } from 'react';
import flatpickr from 'flatpickr';
import type { Instance } from 'flatpickr/dist/types/instance';
import { CalendarDays, X } from 'lucide-react';
import 'flatpickr/dist/flatpickr.css';
import './date-field.css';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { isDateDisabled?: (date: Date) => boolean };
export function nonWorkingDate(settings: any, date: Date): boolean {
    if (!settings) return false;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const day = date.getDay() || 7;
    if (settings.weekly_hours != null) {
        const hours = settings.weekly_hours.find((row: any) => Number(row.day) === day);
        if (!hours?.start || !hours?.end) return true;
    } else if (settings.working_days != null && !String(settings.working_days).split(',').map(Number).includes(day)) return true;
    if ((settings.holidays || []).some((item: any) => String(typeof item === 'string' ? item : item.holiday_date).slice(0, 10) === key)) return true;
    return (settings.unavailable_periods || []).some((item: any) => item.date === key && !item.start && !item.end);
}
function calendarHost(input: HTMLInputElement): HTMLElement {
    // Keep calendar clicks inside DialogPanel so Headless UI does not dismiss the drawer.
    return input.closest<HTMLElement>('.workspace-drawer-panel, .orbit-drawer-panel, .swal2-popup') || document.body;
}
function positionCalendar(instance: Instance) {
    const calendar = instance.calendarContainer;
    const input = instance.input;
    const host = calendar.parentElement || document.body;
    const bounds = host.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const insidePanel = host !== document.body;
    const leftEdge = insidePanel ? Math.max(8, bounds.left + 8) : 8;
    const rightEdge = insidePanel ? Math.min(window.innerWidth - 8, bounds.right - 8) : window.innerWidth - 8;
    const topEdge = insidePanel ? Math.max(8, bounds.top + 8) : 8;
    const footer = insidePanel ? host.querySelector<HTMLElement>('.drawer-form-footer') : null;
    const bottomEdge = Math.min(window.innerHeight - 8, insidePanel ? bounds.bottom - 8 : window.innerHeight - 8, footer ? footer.getBoundingClientRect().top - 8 : Infinity);
    calendar.style.maxHeight = Math.max(100, bottomEdge - topEdge) + 'px';
    calendar.style.width = Math.min(324, rightEdge - leftEdge) + 'px';
    const height = calendar.offsetHeight;
    const width = calendar.offsetWidth;
    const below = bottomEdge - field.bottom - 8;
    const above = field.top - topEdge - 8;
    const preferredTop = below < height && above > below ? field.top - height - 8 : field.bottom + 8;
    const top = Math.max(topEdge, Math.min(preferredTop, bottomEdge - height));
    const left = Math.max(leftEdge, Math.min(field.left, rightEdge - width));
    calendar.style.position = 'absolute';
    calendar.style.top = (top - (insidePanel ? bounds.top + host.clientTop : -window.scrollY)) + 'px';
    calendar.style.left = (left - (insidePanel ? bounds.left + host.clientLeft : -window.scrollX)) + 'px';
    calendar.style.right = 'auto';
}
function mountCalendar(instance: Instance) {
    instance.calendarContainer.classList.add('orbit-datepicker');
    const reposition = () => { if (instance.isOpen) positionCalendar(instance); };
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    instance.config.onDestroy.push(() => { window.removeEventListener('scroll', reposition, true); window.removeEventListener('resize', reposition); });
}
export function enhanceDateInputs(root: ParentNode) {
    const instances: Instance[] = [];
    root.querySelectorAll<HTMLInputElement>('input[type="date"]').forEach(input => {
        input.type = 'text';
        const instance = flatpickr(input, { dateFormat: 'Y-m-d', disableMobile: true, allowInput: false, monthSelectorType: 'static', appendTo: calendarHost(input), position: positionCalendar,
            onReady: (_, __, picker) => mountCalendar(picker),
            onOpen: (_, __, picker) => positionCalendar(picker),
            onChange: () => input.dispatchEvent(new Event('change', { bubbles: true })),
        });
        instances.push(instance);
    });
    const cleanup = () => { instances.forEach(instance => instance.destroy()); observer.disconnect(); };
    const observer = new MutationObserver(() => { if (root instanceof Element && !root.isConnected) cleanup(); });
    observer.observe(document.body, { childList: true, subtree: true });
    return cleanup;
}
export default function DateField({ value, defaultValue, onChange, min, max, isDateDisabled, className = 'form-input', ...props }: Props) {
    const input = useRef<HTMLInputElement>(null);
    const [hasValue, setHasValue] = useState(Boolean(value ?? defaultValue));
    const picker = useRef<Instance>();
    const change = useRef(onChange); change.current = onChange;
    useEffect(() => {
        if (!input.current) return;
        const instance = flatpickr(input.current, {
            dateFormat: 'Y-m-d', disableMobile: true, allowInput: false, monthSelectorType: 'static',
            appendTo: calendarHost(input.current), position: positionCalendar,
            onReady: (_, __, calendar) => mountCalendar(calendar),
            onOpen: (_, __, calendar) => positionCalendar(calendar),
            onChange: dates => { setHasValue(dates.length > 0); if (input.current) change.current?.({ target: input.current, currentTarget: input.current } as ChangeEvent<HTMLInputElement>); },
        });
        picker.current = instance;
        return () => { instance.destroy(); picker.current = undefined; };
    }, []);
    useEffect(() => {
        const instance = picker.current; if (!instance || !input.current) return;
        const previous = input.current.value;
        instance.set('minDate', min ? String(min) : undefined);
        instance.set('maxDate', max ? String(max) : undefined);
        instance.set('disable', isDateDisabled ? [isDateDisabled] : []);
        if (previous && !input.current.value) { setHasValue(false); change.current?.({ target: input.current, currentTarget: input.current } as ChangeEvent<HTMLInputElement>); }
    }, [min, max, isDateDisabled]);
    useEffect(() => { if (value !== undefined) { setHasValue(Boolean(value)); if (picker.current && input.current?.value !== String(value || '')) picker.current.setDate(String(value || ''), false); } }, [value]);
    return <span className={'orbit-date-field' + (hasValue && !props.required ? ' has-clear' : '')}><input {...props} onChange={onChange} ref={input} type="text" defaultValue={String(value ?? defaultValue ?? '')} className={className} placeholder={props.placeholder || 'Choose date'} autoComplete="off" /><CalendarDays size={16} aria-hidden="true" />{hasValue && !props.required && <button type="button" className="orbit-date-clear" aria-label={`Clear ${props['aria-label'] || props.name || props.id || 'date'}`} disabled={props.disabled} onClick={() => picker.current?.clear()}><X size={13} /></button>}</span>;
}
