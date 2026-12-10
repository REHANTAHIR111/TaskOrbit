// Real Chromium CSS/caret regression; isolated temporary profile, no server or database.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { buildSync } = require('esbuild');
const project = path.resolve(__dirname, '../..');
const browser = [process.env.CHROME_BINARY, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(file => file && fs.existsSync(file));
if (!browser) throw new Error('Chromium not found. Set CHROME_BINARY to an installed Chrome/Edge binary.');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'taskorbit-cursor-'));
try {
    const entry = String.raw`
import React from 'react';
import { createRoot } from 'react-dom/client';
import SiteInteractions from ${JSON.stringify(path.join(project, 'resources/js/src/components/SiteInteractions.tsx'))};
const router = { state: { location: { pathname: '/auth/login', search: '', hash: '' } }, subscribe: () => () => {}, navigate: async () => {} };
createRoot(document.getElementById('app')).render(React.createElement(SiteInteractions, { router }));
// Virtual-time dump-dom does not reliably tick compositor frames. Only frame
// scheduling is timer-backed here; DOM hit-testing and CSS remain native Chromium.
window.requestAnimationFrame = callback => setTimeout(() => callback(performance.now()), 0);
window.cancelAnimationFrame = clearTimeout;
const pause = () => new Promise(resolve => setTimeout(resolve, 20));
const checks = [];
function check(value, label) { if (!value) throw new Error(label); checks.push(label); }
async function hover(selector, state, glyph = false) {
    const element = document.querySelector(selector);
    let box = element.getBoundingClientRect();
    if (glyph) { const range = document.createRange(); range.setStart(element.firstChild, 0); range.setEnd(element.firstChild, 1); box = range.getBoundingClientRect(); }
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    const target = document.elementFromPoint(x, y);
    target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: x, clientY: y }));
    await pause();
    const expected = getComputedStyle(document.documentElement).getPropertyValue('--orbit-cursor-' + state).match(/url\("?([^"\)]+)/)[1];
    const actual = getComputedStyle(target).cursor;
    check(actual.includes(expected), selector + ': expected ' + state);
}
async function run() {
    try {
        await pause();
        check(matchMedia('(pointer: fine)').matches, 'Desktop fine pointer enabled');
        for (const theme of ['', 'dark']) {
            document.documentElement.className = theme;
            await hover('#prose', 'text', true);
            await hover('#nested', 'text', true);
            await hover('#blank', 'default');
            await hover('#link', 'pointer', true);
            await hover('#button span', 'pointer', true);
            await hover('#disabled span', 'blocked', true);
            await hover('#aria-disabled span', 'blocked', true);
            await hover('#disabled-checkbox', 'blocked');
            await hover('#disabled-select span', 'blocked', true);
            await hover('#checkbox', 'pointer');
            await hover('#field', 'text');
            await hover('#textarea', 'text');
            await hover('#combobox', 'pointer');
            await hover('#editable', 'text', true);
            await hover('#unselectable', 'default', true);
            await hover('#drag span', 'grab', true);
            await hover('#grabbing span', 'grabbing', true);
            await hover('#move span', 'move', true);
            await hover('#horizontal span', 'ew', true);
            await hover('#vertical span', 'ns', true);
            await hover('#diagonal span', 'diagonal', true);
            await hover('#crosshair span', 'crosshair', true);
            await hover('#delete span', 'delete', true);
            await hover('#busy span', 'busy', true);
            await hover('#busy-disabled span', 'blocked', true);
            await hover('#enabled span', 'pointer', true);
            await hover('#blank', 'default');
        }
        document.getElementById('result').textContent = JSON.stringify({ success: true, checks: checks.length });
    } catch (error) { document.getElementById('result').textContent = JSON.stringify({ success: false, checks: checks.length, error: error.message }); }
}
setTimeout(run, 100);
`;
    buildSync({ stdin: { contents: entry, resolveDir: project, loader: 'tsx' }, bundle: true, platform: 'browser', outfile: path.join(folder, 'fixture.js'), loader: { '.css': 'empty' }, nodePaths: [path.join(project, 'node_modules')], logLevel: 'silent' });
    const css = fs.readFileSync(path.join(project, 'resources/js/src/site-cursors.css'), 'utf8');
    fs.writeFileSync(path.join(folder, 'fixture.html'), `<!doctype html><html><head><style>${css}
body { font: 18px Arial; padding: 16px; } #fixtures { display:grid; grid-template-columns:repeat(4,210px); gap:12px; } #fixtures > * { margin:0; padding:5px; height:34px; box-sizing:border-box; } #blank { background:#ddd; height:60px; } .dark { background:#182d40; color:white; }</style></head><body>
<div id="app"></div><div id="fixtures">
<p id="prose">Selectable text</p><div><span id="nested">Nested text</span></div><div id="blank"></div><a id="link" href="#">Link</a>
<button id="button"><span>Button</span></button><button id="disabled" disabled><span>Disabled button</span></button>
<div id="aria-disabled" role="button" aria-disabled="true"><span>Disabled custom</span></div><input id="disabled-checkbox" type="checkbox" disabled>
<div id="disabled-select" class="workspace-select__control--is-disabled"><span>Disabled select</span></div><input id="checkbox" type="checkbox">
<input id="field" value="Text input"><textarea id="textarea">Text area</textarea><input id="combobox" role="combobox" readonly value="Select option">
<div id="editable" contenteditable="true">Editable text</div><p id="unselectable" style="user-select:none">Nonselectable</p>
<button id="drag" draggable="true"><span>Drag</span></button><div id="grabbing" class="fc-event-draggable" data-dragging="true"><span>Dragging</span></div>
<div id="move" style="cursor:move"><span>Move</span></div><div id="horizontal" style="cursor:col-resize"><span>Resize columns</span></div>
<div id="vertical" style="cursor:row-resize"><span>Resize rows</span></div><div id="diagonal" style="cursor:nwse-resize"><span>Resize corner</span></div>
<div id="crosshair" class="cursor-crosshair"><span>Crosshair</span></div><button id="delete" class="is-delete"><span>Delete</span></button>
<button id="busy" aria-busy="true"><span>Saving</span></button><button id="busy-disabled" class="is-delete" aria-busy="true" disabled><span>Disabled saving</span></button>
<div id="enabled" role="button" aria-disabled="false"><span>Enabled custom</span></div></div><pre id="result">PENDING</pre><script>window.onerror=(message)=>{document.getElementById("result").textContent=JSON.stringify({success:false,error:String(message)});};</script><script src="fixture.js"></script></body></html>`);
    const result = spawnSync(browser, ['--headless=new', '--disable-gpu', '--disable-extensions', '--disable-background-networking', '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', '--blink-settings=primaryPointerType=4,availablePointerTypes=4', '--window-size=1100,1100', '--virtual-time-budget=10000', '--dump-dom', '--user-data-dir=' + path.join(folder, 'profile'), 'file:///' + path.join(folder, 'fixture.html').replace(/\\/g, '/')], { encoding: 'utf8', timeout: 60000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 });
    if (result.error) throw result.error;
    const match = result.stdout?.match(/<pre id="result">([^<]*)<\/pre>/);
    if (!match || match[1] === 'PENDING') throw new Error('Browser checks did not finish. Exit=' + result.status + ', stdout=' + (result.stdout || '').slice(-300) + ', stderr=' + (result.stderr || '').slice(-600));
    const report = JSON.parse(match[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    if (!report.success) throw new Error(JSON.stringify(report));
    console.log('PASS: ' + report.checks + ' real Chromium cursor checks across light and dark themes.');
} finally {
    const resolved = path.resolve(folder);
    if (resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('taskorbit-cursor-')) fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
