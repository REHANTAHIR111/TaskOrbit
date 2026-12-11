// Real browser rendering of Phase 3 components, with local API fixtures only.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const { spawn } = require('node:child_process'); const WebSocket = require('ws'); const { build } = require('esbuild');
const project = path.resolve(__dirname, '../..');
const browser = [process.env.CHROME_BINARY, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(value => value && fs.existsSync(value));
if (!browser) throw new Error('Set CHROME_BINARY to an installed Chromium browser.');
const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'taskorbit-phase3-browser-'));
const artifacts = path.resolve(process.env.TASKORBIT_UI_ARTIFACTS || path.join(folder, 'screenshots'));
fs.mkdirSync(artifacts, { recursive: true });
const states = { backlog: 'Backlog', assigned: 'Assigned', in_progress: 'In progress', blocked: 'Blocked', ready: 'Ready for QA', in_review: 'In review', rejected: 'Changes requested', approved: 'Approved', completed: 'Completed' };
const workflow = { enabled: true, task_id: 42, task_name: 'Improve workspace onboarding', description: 'Review the new invitation flow and confirm that access stays scoped to the selected workspace.', assignee_id: 2, assignee: { id: 2, first_name: 'Alex', last_name: 'Medy' }, state: 'in_review', version: 7, definition: { states }, definition_version: 1, can_edit: false, can_assign_review: false, reviewers: [], reviewer: { id: 4, first_name: 'Sam', last_name: 'Lee' }, review: { id: 9, round: 2, status: 'in_progress', feedback: 'The permission checks are ready for a final review.' }, allowed_transitions: ['approved', 'rejected'], history: [{ id: 1, action: 'workflow_transitioned', details: JSON.stringify({ before: 'ready', after: 'in_review', feedback: 'Updated the empty states and validation.' }), created_at: '2030-01-07T09:00:00+05:00', first_name: 'Alex', last_name: 'Medy' }] };
(async () => {
try {
    const fixture = `const workflow=${JSON.stringify(workflow)}; export async function get(url) { if(url.startsWith('notifications')) return {success:true,data:{items:[{id:19,title:'Review assigned: Improve workspace onboarding',created_at:'2030-01-07T09:00:00+05:00',read_at:null,data:{action:'review_assigned',link:'/workspaces?section=qa&workspace=9&task=42'}}],unread_count:1,last_page:1}}; if(url.includes('/tasks/')) return {success:true,data:workflow}; if(url.includes('/qa?')) return {success:true,data:{data:[{id:42,team_id:3,task_name:workflow.task_name,state:'in_review',first_name:'Alex',last_name:'Medy',workflow}],last_page:1,total:1}}; return {success:true,data:{current:{version:1,name:'Development to QA',qa_team_id:5,completion_rule:'manual',definition:JSON.stringify(workflow.definition)},can_manage:true,qa_teams:[{id:5,name:'Quality assurance'}]}}; } export async function post(){return {success:true,data:workflow}};`;
    const entry = String.raw`
import React from 'react'; import { createRoot } from 'react-dom/client'; import { MemoryRouter } from 'react-router-dom';
import { FormSection } from ${JSON.stringify(path.join(project, 'resources/js/src/components/Workspace.tsx'))};
import { WorkflowPanel, WorkflowSettings, QAQueue } from ${JSON.stringify(path.join(project, 'resources/js/src/components/TaskWorkflow.tsx'))};
import Notifications from ${JSON.stringify(path.join(project, 'resources/js/src/pages/Notifications.tsx'))};
import ${JSON.stringify(path.join(project, 'resources/js/src/pages/workspaces.css'))};
const view=new URLSearchParams(location.search).get('view'); const dark=new URLSearchParams(location.search).get('dark')==='1';document.documentElement.classList.toggle('dark',dark);
const content=view==='review'?React.createElement(WorkflowPanel,{workspace:9,team:3,task:42}):view==='settings'?React.createElement(WorkflowSettings,{workspace:9,team:3}):view==='queue'?React.createElement(FormSection,{title:'QA queue',description:'Review authorized team work and QA handovers.'},React.createElement(QAQueue,{workspace:9})):React.createElement(Notifications);
createRoot(document.getElementById('app')).render(React.createElement(MemoryRouter,null,content));
setTimeout(()=>{try{if(document.documentElement.scrollWidth>innerWidth+1)throw new Error('Horizontal overflow');const required=view==='review'?'.qa-stage':view==='settings'?'.qa-settings form':view==='queue'?'.qa-queue-row':'.notification-item';if(!document.querySelector(required))throw new Error('Content did not render');if(view==='review'){const reject=[...document.querySelectorAll('button')].find(node=>node.textContent.includes('Request changes'));if(!reject?.disabled)throw new Error('Missing feedback guard');}if(view==='inbox' && innerWidth<500 && document.querySelector('.notification-copy').getBoundingClientRect().width<140)throw new Error('Notification text column is too narrow');if(view==='queue' && getComputedStyle(document.querySelector('.team-list-search')).display!=='flex')throw new Error('Search control is missing workspace layout');const field=document.querySelector('.form-input,.form-textarea');if(field && parseFloat(getComputedStyle(field).borderRadius)<8)throw new Error('Form control is missing workspace styling');const styles=getComputedStyle(document.body);if(!styles.getPropertyValue('--to-brand').trim())throw new Error('Theme tokens missing');document.getElementById('result').textContent=JSON.stringify({success:true,view,dark,width:innerWidth,checks:4});}catch(error){document.getElementById('result').textContent=JSON.stringify({success:false,error:error.message});}},1000);
`;
    await build({ stdin: { contents: entry, loader: 'tsx', resolveDir: project }, bundle: true, platform: 'browser', outfile: path.join(folder, 'fixture.js'), nodePaths: [path.join(project, 'node_modules')], plugins: [{ name: 'local-api-fixtures', setup(build) { build.onResolve({ filter: /ApiCalls$/ }, () => ({ path: 'phase3-api', namespace: 'fixture' })); build.onLoad({ filter: /.*/, namespace: 'fixture' }, () => ({ contents: fixture, loader: 'js' })); } }], logLevel: 'silent' });
    const manifest = JSON.parse(fs.readFileSync(path.join(project, 'public/build/manifest.json'), 'utf8'));
    const main = Object.values(manifest).find(entry => entry.isEntry && entry.css?.length);
    if (!main) throw new Error('Build the frontend before running rendering checks.');
    const themeUrl = 'file:///' + path.join(project, 'public/build', main.css[0]).replace(/\\/g, '/');
    fs.writeFileSync(path.join(folder, 'fixture.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="${themeUrl}"><link rel="stylesheet" href="fixture.css"><style>body{margin:0;padding:24px}#app{max-width:1160px;margin:auto;background:var(--to-glass);border:1px solid var(--to-glass-edge);border-radius:18px;box-shadow:var(--to-shadow)}#result{font-size:10px;color:var(--to-muted);padding:10px;max-width:100%;white-space:pre-wrap}@media(max-width:480px){body{padding:10px}}</style></head><body><div id="app" class="orbit-content"></div><pre id="result">PENDING</pre><script>window.onerror=message=>{document.getElementById('result').textContent=JSON.stringify({success:false,error:String(message)});};</script><script src="fixture.js"></script></body></html>`);
    const cases = [{ view: 'review', dark: 1, width: 1200, height: 1000 }, { view: 'review', dark: 0, width: 390, height: 1000 }, { view: 'settings', dark: 1, width: 1200, height: 1000 }, { view: 'inbox', dark: 0, width: 390, height: 1000 }, { view: 'queue', dark: 1, width: 1200, height: 1000 }];
    let checks = 0;
    for (const [index, entry] of cases.filter(entry => !process.env.TASKORBIT_UI_CASE || entry.view === process.env.TASKORBIT_UI_CASE).entries()) {
        const file = path.join(artifacts, `${entry.view}-${entry.dark ? 'dark' : 'light'}-${entry.width}.png`);
        const url = 'file:///' + path.join(folder, 'fixture.html').replace(/\\/g, '/') + `?view=${entry.view}&dark=${entry.dark}`;
        const profile = path.join(folder, 'profile-' + index);
        const child = spawn(browser, ['--headless=new', '--disable-gpu', '--disable-extensions', '--disable-background-networking', '--no-first-run', '--allow-file-access-from-files', '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true, stdio: ['ignore', 'ignore', 'ignore'] });
        let socket;
        try {
            const activePort = path.join(profile, 'DevToolsActivePort');
            const deadline = Date.now() + 45000;
            while (!fs.existsSync(activePort) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
            if (!fs.existsSync(activePort)) throw new Error('Browser debugging endpoint did not start.');
            const port = Number(fs.readFileSync(activePort, 'utf8').split('\n')[0]);
            const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list', { signal: AbortSignal.timeout(5000) })).json();
            const page = targets.find(target => target.type === 'page');
            socket = new WebSocket(page.webSocketDebuggerUrl);
            await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
            let id = 0; const pending = new Map();
            socket.on('message', raw => { const response = JSON.parse(raw); const request = pending.get(response.id); if (request) { pending.delete(response.id); response.error ? request.reject(new Error(response.error.message)) : request.resolve(response.result); } });
            const command = (method, params = {}) => new Promise((resolve, reject) => {
                const key = ++id;
                const timer = setTimeout(() => { pending.delete(key); reject(new Error('Browser command timed out: ' + method)); }, 15000);
                pending.set(key, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
                socket.send(JSON.stringify({ id: key, method, params }));
            });
            socket.on('close', () => { for (const request of pending.values()) request.reject(new Error('Isolated browser disconnected')); pending.clear(); });
            await command('Page.enable');
            await command('Runtime.enable');
            await command('Emulation.setDeviceMetricsOverride', { width: entry.width, height: entry.height, deviceScaleFactor: 1, mobile: entry.width < 500 });
            await command('Page.navigate', { url });
            let report;
            for (let attempt = 0; attempt < 200; attempt++) {
                await new Promise(resolve => setTimeout(resolve, 100));
                const evaluated = await command('Runtime.evaluate', { expression: "document.getElementById('result')?.textContent || 'PENDING'", returnByValue: true });
                const value = evaluated.result?.value;
                if (value && value !== 'PENDING') { report = JSON.parse(value); break; }
            }
            if (!report?.success) throw new Error(entry.view + ': ' + (report?.error || 'Browser checks did not finish'));
            if (report.width !== entry.width) throw new Error('Viewport mismatch: ' + report.width + ' instead of ' + entry.width);
            const capture = await command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
            fs.writeFileSync(file, Buffer.from(capture.data, 'base64'));
            if (!fs.existsSync(file)) throw new Error('Screenshot was not written.');
            checks += report.checks;
        } finally {
            if (socket) { if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id: 999999, method: 'Browser.close' })); socket.terminate(); }
            child.kill();
            await new Promise(resolve => { if (child.exitCode !== null) resolve(); else { child.once('exit', resolve); setTimeout(resolve, 5000); } });
        }
        console.log('PASS: ' + path.basename(file));
    }
    console.log('PASS: ' + checks + ' real-browser rendering/layout checks. Screenshots: ' + artifacts);
} finally {
    const resolved = path.resolve(folder);
    if (resolved.startsWith(path.resolve(os.tmpdir()) + path.sep) && path.basename(resolved).startsWith('taskorbit-phase3-browser-')) fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

})().catch(error => { console.error(error); process.exitCode = 1; });
