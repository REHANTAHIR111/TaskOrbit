const numbers: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
    fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60, half: 0.5,
    aik: 1, ek: 1, do: 2, teen: 3, char: 4, chaar: 4, panch: 5, paanch: 5, che: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, gyara: 11, giarah: 11, barah: 12, bara: 12,
    ایک: 1, دو: 2, تین: 3, چار: 4, پانچ: 5, چھ: 6, سات: 7, آٹھ: 8, نو: 9, دس: 10, گیارہ: 11, بارہ: 12,
    एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10, ग्यारह: 11, बारह: 12,
};
const pad = (n: number) => String(n).padStart(2, '0');
const clock = (minutes: number) => pad(Math.floor(minutes / 60) % 24) + ':' + pad(minutes % 60);
function dateOffset(day: string, offset: number) {
    const date = new Date(day + 'T12:00:00Z');
    if (!Number.isFinite(date.getTime()) || !date.toISOString().startsWith(day)) return '';
    date.setUTCDate(date.getUTCDate() + offset);
    return date.toISOString().slice(0, 10);
}

// Labels can occur after the schedule. Keep the original words and script for field values.
function spokenFields(text: string) {
    const fields = { name: '', description: '' };
    const labels = [...text.matchAll(/(?:^|[\s,،:;.!?۔।])(?:(task\s+(?:name|ka\s+naam)|title|टास्क\s+(?:नेम|का\s+नाम)|ٹاسک\s+(?:نیم|کا\s+نام))|(?:description|डिस्क्रिप्शन|डिस्क्रिपशन|ڈسکرپشن|ڈسکریپشن|تفصیل|विवरण))(?=$|[\s,،:;.!?۔।])/giu)];
    for (const [index, label] of labels.entries()) {
        const key = label[1] ? 'name' : 'description';
        const value = text.slice(label.index! + label[0].length, labels[index + 1]?.index)
            .replace(/^[\s,،:;.!?۔।-]+/u, '')
            .replace(/^(?:is|hai|hoga|hogi|है|होगा|होगी|ہے|ہوگا|ہوگی)[\s,،:]+/iu, '')
            .split(/(?:[,،;]\s*|\s+)(?=(?:high|medium|low|urgent)\s+priority|priority\b|assign(?:ed)? to\b|due\b|tomorrow\b|kal\b|کل\s|कल\s|(?:from|at)\s+\d)/iu)[0]
            .replace(/\s+(?:ho\s*g[ai]|होग[ाी]|ہو\s*گ[ای])(?:[,،]\s*(?:aur|और|اور)\s+.*)?[\s,،.!?۔।]*$/iu, '')
            .replace(/[\s,،:;.!?۔।-]+$/u, '');
        if (value) fields[key] = value;
    }
    return fields;
}

export function taskVoiceDraft(transcript: string, timeZone?: string) {
    const text = transcript.trim();
    const fields = spokenFields(text);
    const now = new Date();
    let today = [now.getFullYear(), pad(now.getMonth() + 1), pad(now.getDate())].join('-');
    if (timeZone) {
        try { today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now); }
        catch { /* Keep the device date if the schedule has no valid timezone. */ }
    }
    const normalized = text.toLowerCase().replace(/[۰-۹٠-٩०-९]/g, digit => String(digit.charCodeAt(0) - (digit < '۰' ? 0x660 : digit < '०' ? 0x6f0 : 0x966)))
        .replace(/(?:ہائی|हाई)\s*(?:پریارٹی|پرائرٹی|प्रायोरिटी)/gu, ' high priority ')
        .replace(/(?:ارجنٹ|अर्जेंट)/gu, ' urgent ')
        .replace(/\b(?:an?|one) hour and (?:a )?half\b/g, '90 minutes')
        .replace(/\b(?:an? hour)\b/g, '1 hour')
        .replace(/\bhalf (?:1 )?hour\b/g, '30 minutes')
        .replace(/\bnoon\b/g, '12 pm').replace(/\bmidnight\b/g, '12 am')
        .replace(/(\d)\s*[-–]\s*(?=\d{1,2}(?:\s*(?:am|pm)\b|:))/g, '$1 to ')
        .replace(/([ap])\.? ?m\.?(?=\s|$|,|\.)/g, '$1m')
        .replace(/[\p{L}\p{M}]+/gu, word => Object.hasOwn(numbers, word) ? String(numbers[word]) : word)
        .replace(/(?:baj[ae]y?|bjy|بجے|बजे)/gu, ' oclock ').replace(/(?:\bse\b|سے|से)/gu, ' to ')
        .replace(/(?:صبح|सुबह|\b(?:subah|subha|suba)\b)/gu, ' morning ').replace(/(?:شام|رات|शाम|रात|\b(?:shaam|sham|raat)\b)/gu, ' evening ')
        .replace(/(?:دوپہر|दोपहर|\bdopahar\b)/gu, ' afternoon ')
        .replace(/(?:\bkal\b|(?<![\p{L}\p{M}])(?:کل|कल)(?![\p{L}\p{M}]))/gu, ' tomorrow ').replace(/(?:\baaj\b|آج|आज)/gu, ' today ')
        .replace(/\b(\d+) (15|30|45)\b/g, '$1:$2').replace(/\s+/g, ' ');
    let minutes = 0;
    for (const [, value, unit] of normalized.matchAll(/(?:^|[\s,])(\d+(?:\.\d+)?)\s*(?:an?\s+)?(hours?\b|hrs?\b|ghant[aeiy]+|گھنٹ[ہے]|घंट[ेा]|minutes?\b|mins?\b|منٹ|मिनट)/gu)) {
        minutes += Math.round(Number(value) * (/^(min|منٹ|मिनट)/u.test(unit) ? 1 : 60));
    }
    const priority = normalized.match(/\b(low|medium|high|urgent)\s+priority\b|\bpriority\s*[:,-]?\s*(?:is\s+)?(low|medium|high|urgent)\b/);
    const explicit = normalized.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
    const relative = normalized.match(/\b(today|tomorrow)\b/)?.[1];
    const weekday = normalized.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/)?.[1];
    const dayIndex = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].indexOf(weekday || '');
    const upcoming = dayIndex < 0 ? '' : dateOffset(today, (dayIndex - new Date(today).getUTCDay() + 7) % 7 || 7);
    const day = explicit ? dateOffset(explicit, 0) : relative ? dateOffset(today, Number(relative === 'tomorrow')) : upcoming;
    const due = normalized.match(/\b(?:due|by|deadline)\s*[:,-]?\s*(?:is |on )?(today|tomorrow|\d{4}-\d{2}-\d{2})\b/);
    const dueWeekday = weekday && new RegExp('\\b(?:due|by|deadline)\\s+(?:on )?' + weekday + '\\b').test(normalized);
    const dueDate = dueWeekday ? upcoming : due ? dateOffset(due[1].length === 10 ? due[1] : today, Number(due[1] === 'tomorrow')) : explicit && !/start|from/.test(normalized) ? day : '';
    const tokens = [...normalized.matchAll(/(?:^|\s)(?:(from|at|start(?:ing)?(?: at)?|to|until|end(?:ing)?(?: at)?)\s+)?(?:(morning|evening|afternoon|night)\s+)?(\d{1,2})(?::([0-5]\d))?(?![\d:]|[.-]\d)(?:\s*(am|pm|oclock|o'clock)\b)?/g)];
    const times = tokens.filter(m => {
        const next = normalized.slice(m.index! + m[0].length);
        return !/^\s*(?:hour|min|hr|ghant|گھنٹ|घंट|منٹ|मिनट)/.test(next) && (m[1] || m[2] || m[4] || m[5] || /^\s+to\s+\d/.test(next)) && Number(m[3]) <= 23;
    });
    function readTime(m: RegExpMatchArray, inherit?: string) {
        let h = Number(m[3]);
        const marker = m[5] === 'pm' || m[5] === 'am' ? m[5] : m[2] ? (m[2] === 'morning' ? 'am' : 'pm') : inherit;
        if (marker === 'pm' && h < 12) h += 12;
        if (marker === 'am' && h === 12) h = 0;
        return h * 60 + Number(m[4] || 0);
    }
    const [first, second] = times;
    const from = first ? readTime(first, second?.[5] === 'pm' && Number(first[3]) < Number(second[3]) ? 'pm' : undefined) : undefined;
    let to = second ? readTime(second, from !== undefined && from >= 720 ? 'pm' : undefined) : undefined;
    if (from !== undefined && to !== undefined && to < from && !second[5] && from < 720 && to < 720) to += 720;
    if (from !== undefined && to !== undefined && to < from) to += 1440;
    if (from !== undefined && to !== undefined && !minutes) minutes = to - from;
    if (from !== undefined && to === undefined && minutes > 0 && minutes <= 10080) to = from + minutes;
    const startDate = day || (first ? today : '');
    const title = text.replace(/^(?:(?:please )?(?:create|add|make) (?:a )?(?:new )?task(?: called| named| to)?|task name|title)\s*[:,-]?\s*/i, '')
        .split(/(?:[.!?۔।](?:\s|$)|\n|[,;]\s+|\s+(?=description\b|(?:due|by|on) (?:today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day)|(?:low|medium|high|urgent) priority|priority\b|duration\b|(?:from|at|for)\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b|(?:today|tomorrow|kal|aaj)\b|(?:کل|آج|कल|आज)\s|assign(?:ed)? to\b))/i)[0].trim();
    return {
        name: (fields.name || title || text).slice(0, 255), description: fields.description || text,
        hasTaskDetails: Boolean(fields.name || fields.description || day || first || minutes || priority || /\b(?:urgent|assign(?:ed)? to|create (?:a )?task)\b/i.test(normalized)),
        priority: priority?.[1] || priority?.[2] || (/\burgent\b/.test(normalized) ? 'urgent' : ''),
        hours: minutes > 0 && minutes <= 10080 ? String(Number((minutes / 60).toFixed(6))) : '',
        dueDate, startDate, endDate: startDate ? dateOffset(startDate, Math.floor((to || 0) / 1440)) : '',
        startTime: from === undefined ? '' : clock(from), endTime: to === undefined ? '' : clock(to),
        assignee: text.match(/(?:assign(?:ed)? (?:it )?to|assignee(?: is)?)\s*:?\s*([\p{L}\p{M}]+(?: (?!tomorrow\b|today\b|from\b|at\b|for\b|due\b|and\b|kal\b|aaj\b|with\b)[\p{L}\p{M}]+)?)/iu)?.[1] || '',
    };
}
