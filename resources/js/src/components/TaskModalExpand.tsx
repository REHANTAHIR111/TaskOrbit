import { useState } from 'react';
import { Maximize2, Minimize2 } from 'lucide-react';

export default function TaskModalExpand() {
    const [expanded, setExpanded] = useState(false);
    return <button type="button" className="orbit-icon-button" aria-label={expanded ? 'Restore task modal' : 'Maximize task modal'} title={expanded ? 'Restore size' : 'Full screen'} aria-pressed={expanded} onClick={event => { const panel = event.currentTarget.closest('.workspace-drawer-panel'); if (!panel) return; panel.classList.toggle('is-maximized', !expanded); setExpanded(!expanded); }}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</button>;
}
