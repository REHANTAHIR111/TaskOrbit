import { useState } from 'react';
import SelectField from './SelectField';

export default function RepeatedHourFields({ start = '', end = '', onStart, onEnd, disabled = false }: { start?: string; end?: string; onStart?: (value: string) => void; onEnd?: (value: string) => void; disabled?: boolean }) {
    const [localStart, setLocalStart] = useState('');
    const [localEnd, setLocalEnd] = useState('');
    const startValue = onStart ? start : localStart;
    const endValue = onEnd ? end : localEnd;
    return <details className="editor-muted"><summary>Daylight-saving repeated hours</summary><p>Only used when the clock repeats a time. First means the earlier occurrence; second means the later occurrence. Ordinary times are unchanged.</p><div className="orbit-field-grid">{(['start', 'end'] as const).map(endpoint => <label key={endpoint}>{endpoint === 'start' ? 'Start' : 'End'} occurrence<SelectField id={`dst-${endpoint}-occurrence`} name={`${endpoint}_occurrence`} aria-label={`${endpoint} repeated-hour occurrence`} value={endpoint === 'start' ? startValue : endValue} onChange={event => (endpoint === 'start' ? onStart || setLocalStart : onEnd || setLocalEnd)(event.target.value)} disabled={disabled}><option value="">Require a unique time</option><option value="first">First occurrence (earlier)</option><option value="second">Second occurrence (later)</option></SelectField><input type="hidden" name={`${endpoint}_occurrence`} value={endpoint === 'start' ? startValue : endValue} /></label>)}</div></details>;
}
