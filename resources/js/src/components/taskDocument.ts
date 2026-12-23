import type { AdvancedValues } from './TaskAdvanced';
export type ExtractedTask = { task_name: string; description: string; duration_hours?: number; advanced: AdvancedValues };
function draft(row: Record<string, any>): ExtractedTask {
    const name = String(row.task_name || row.title || row.name || '').trim().slice(0, 255);
    if (!name) throw new Error('Each task needs a title or task_name.');
    const duration = Number(row.duration_hours || row.hours || 0);
    const rawChecklist = row.checklist || [];
    const checklist = (Array.isArray(rawChecklist) ? rawChecklist : String(rawChecklist).split('|')).slice(0, 100).map((item: any, index: number) => ({ id: `import-${index}-${Date.now()}`, text: String(item?.text ?? item).trim().slice(0, 500), done: false })).filter((item: any) => item.text);
    const tags = (Array.isArray(row.tags) ? row.tags : String(row.tags || '').split('|')).map((tag: any) => String(tag).trim().slice(0, 40)).filter(Boolean).slice(0, 20);
    return { task_name: name, description: String(row.description || '').slice(0, 10000), ...(Number.isFinite(duration) && duration > 0 && duration <= 168 ? { duration_hours: duration } : {}), advanced: { checklist, tags } };
}
function csv(text: string): string[][] {
    const rows: string[][] = []; let row: string[] = [], cell = '', quoted = false;
    for (let index = 0; index < text.length; index++) { const char = text[index]; if (char === '"') { if (quoted && text[index + 1] === '"') { cell += '"'; index++; } else quoted = !quoted; } else if (char === ',' && !quoted) { row.push(cell); cell = ''; } else if ((char === '\n' || char === '\r') && !quoted) { if (char === '\r' && text[index + 1] === '\n') index++; row.push(cell); if (row.some(value => value.trim())) rows.push(row); row = []; cell = ''; } else cell += char; }
    if (quoted) throw new Error('CSV has an unclosed quoted value.'); row.push(cell); if (row.some(value => value.trim())) rows.push(row); return rows;
}
export function parseTaskDocument(input: string, filename: string): ExtractedTask[] {
    const text = input.replace(/^\uFEFF/, '').trim(); if (!text) throw new Error('The document is empty.'); if (text.includes('\0')) throw new Error('Choose a text document, not a binary file.');
    const extension = filename.split('.').pop()?.toLowerCase();
    if (extension === 'json') { let data: any; try { data = JSON.parse(text); } catch { throw new Error('The JSON document is invalid.'); } const rows = Array.isArray(data) ? data : Array.isArray(data?.tasks) ? data.tasks : [data]; if (!rows.length || rows.length > 100) throw new Error('Choose between 1 and 100 tasks.'); return rows.map((row: any) => { if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('JSON tasks must be objects.'); return draft(row); }); }
    if (extension === 'csv') { const rows = csv(text); if (rows.length < 2 || rows.length > 101) throw new Error('CSV needs a header and 1–100 task rows.'); const headers = rows.shift()!.map(value => value.trim().toLowerCase().replace(/\s+/g, '_')); if (!headers.some(value => ['task_name', 'title', 'name'].includes(value))) throw new Error('CSV needs a title or task_name column.'); return rows.map(row => draft(Object.fromEntries(headers.map((header, index) => [header, row[index] || ''])))); }
    if (!['txt', 'md', 'markdown'].includes(extension || '')) throw new Error('Supported formats: TXT, Markdown, CSV and JSON.');
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean); const title = lines[0].replace(/^#{1,6}\s*/, '');
    const checklist = lines.slice(1).filter(line => /^[-*]\s+|^\d+[.)]\s+/.test(line)).map(line => line.replace(/^[-*]\s+(?:\[[ xX]\]\s*)?|^\d+[.)]\s+/, ''));
    const duration = text.match(/(?:duration|estimate|hours)\s*:\s*(\d+(?:\.\d+)?)\s*(h|hours?|m|minutes?)?\b/i);
    const hours = duration ? Number(duration[1]) / (/^m/i.test(duration[2] || '') ? 60 : 1) : undefined;
    return [draft({ title, description: lines.slice(1).join('\n'), checklist, hours, tags: [...text.matchAll(/(?:^|\s)#([\w-]+)/g)].map(match => match[1]) })];
}
