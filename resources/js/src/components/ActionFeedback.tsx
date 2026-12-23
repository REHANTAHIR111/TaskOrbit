import { useEffect, useState } from 'react';
import { FileText, Trash2 } from 'lucide-react';
import Alerts from './Alerts';
import './action-feedback.css';

export default function ActionFeedback() {
    const [flight, setFlight] = useState<{ id: number; x: number; y: number; restore: boolean } | null>(null);
    useEffect(() => {
        let origin = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
        let timer: ReturnType<typeof setTimeout>;
        const seen = new WeakMap<Element, string>();
        const downloads = new Set<AbortController>();
        const click = (event: MouseEvent) => {
            origin = { x: event.clientX, y: event.clientY };
            const link = (event.target as Element)?.closest<HTMLAnchorElement>('a[href]');
            if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const url = new URL(link.href, location.href);
            if (url.origin !== location.origin || url.searchParams.get('format') !== 'csv') return;
            event.preventDefault();
            if (link.dataset.orbitLoading === 'true') return;
            link.dataset.orbitLoading = 'true'; link.setAttribute('aria-busy', 'true'); link.setAttribute('aria-disabled', 'true');
            const controller = new AbortController(); downloads.add(controller);
            void (async () => {
                try {
                    const response = await fetch(url, { credentials: 'same-origin', headers: { Accept: 'text/csv' }, signal: controller.signal });
                    if (!response.ok || !response.headers.get('Content-Type')?.includes('text/csv')) throw new Error('Export could not be downloaded. Check your access and try again.');
                    const blob = await response.blob();
                    const objectURL = URL.createObjectURL(blob); const download = document.createElement('a');
                    download.href = objectURL; download.download = response.headers.get('Content-Disposition')?.match(/filename="?([^";]+)"?/)?.[1]?.replace(/[\\/]/g, '-') || 'taskorbit-report.csv';
                    document.body.appendChild(download); download.click(); download.remove();
                    setTimeout(() => URL.revokeObjectURL(objectURL), 1000);
                    Alerts().coloredToast('success', 'Export downloaded.');
                } catch (error) { if (!controller.signal.aborted) Alerts().coloredToast('error', (error as Error).message); }
                finally { downloads.delete(controller); delete link.dataset.orbitLoading; link.removeAttribute('aria-busy'); link.removeAttribute('aria-disabled'); }
            })();
        };
        const action = (event: Event) => {
            if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const detail = (event as CustomEvent).detail;
            setFlight({ id: Date.now(), ...origin, restore: Boolean(detail.restore) });
            clearTimeout(timer); timer = setTimeout(() => setFlight(null), 950);
        };
        const scan = () => {
            document.querySelectorAll<HTMLButtonElement>('button').forEach(button => {
                if (button.dataset.exportLoading === 'true') return;
                const busy = button.disabled && /^(saving|loading|creating|updating|restoring|deleting|archiving|exporting|uploading|submitting|sending|processing)\b/i.test(button.textContent?.trim() || '');
                if (busy) { button.dataset.orbitLoading = 'true'; button.setAttribute('aria-busy', 'true'); }
                else if (button.dataset.orbitLoading) { delete button.dataset.orbitLoading; button.removeAttribute('aria-busy'); }
            });
            document.querySelectorAll('.orbit-notice, .qa-message.is-success, [role="status"].alert-success').forEach(element => {
            const message = element.textContent?.trim() || '';
            if (element.querySelector('button, a, input') || !/\b(saved|copied|updated successfully|restored successfully|archived successfully)\b/i.test(message)) return;
            if (seen.get(element) === message) return;
            seen.set(element, message);
            (element as HTMLElement).style.display = 'none';
            Alerts().coloredToast('success', message);
        });
        };
        const observer = new MutationObserver(scan);
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        scan();
        document.addEventListener('click', click, true);
        window.addEventListener('taskorbit:action-feedback', action);
        return () => { downloads.forEach(controller => controller.abort()); clearTimeout(timer); observer.disconnect(); document.removeEventListener('click', click, true); window.removeEventListener('taskorbit:action-feedback', action); };
    }, []);
    return flight ? <div className={`orbit-action-flight ${flight.restore ? 'is-restore' : ''}`} aria-hidden="true" key={flight.id} style={{ '--flight-x': `${flight.x}px`, '--flight-y': `${flight.y}px` } as React.CSSProperties}><span className="orbit-flying-card"><FileText size={22} /></span><span className="orbit-flight-bin"><Trash2 size={27} /></span></div> : null;
}
