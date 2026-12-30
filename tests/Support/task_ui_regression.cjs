// Real React components in jsdom, with in-memory API fixtures. No network/database access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body><div id="test-root"></div></body></html>', { url: 'http://127.0.0.1:8108', pretendToBeVisual: true });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'HTMLButtonElement', 'HTMLTextAreaElement', 'Element', 'Node', 'Event', 'CustomEvent', 'MouseEvent', 'KeyboardEvent', 'FormData', 'localStorage', 'sessionStorage', 'MutationObserver']) global[key] = dom.window[key];
Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.requestAnimationFrame = window.requestAnimationFrame.bind(window);
global.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
const nativeComputedStyle = dom.window.getComputedStyle.bind(dom.window);
window.getComputedStyle = element => nativeComputedStyle(element);
global.getComputedStyle = window.getComputedStyle;
global.matchMedia = window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollBy = () => {};
HTMLElement.prototype.setPointerCapture = function () {};
HTMLElement.prototype.hasPointerCapture = () => false;
HTMLElement.prototype.releasePointerCapture = function () {};
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => {
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
    } }).outputText;
    // Phosphor 2.1 exposes a .cjs.js entry inside an ESM package. Use the same per-icon ESM files as Vite on Node 20.
    const browserIcons = compiled.replace(/"@phosphor-icons\/react\/dist\/csr\/(\w+)"/g, (_, icon) =>
        JSON.stringify(path.join(path.dirname(require.resolve('@phosphor-icons/react')), 'csr', icon + '.es.js')));
    module._compile(browserIcons, filename);
};
require.extensions['.css'] = () => {};
const renderedCharts = [];
require.cache[require.resolve('react-apexcharts')] = { exports: { __esModule: true, default: props => { renderedCharts.push(props); return null; } } };
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const { MemoryRouter, Routes, Route, useNavigate } = require('react-router-dom');
const { Provider } = require('react-redux');
const { createStore } = require('redux');
const { I18nextProvider } = require('react-i18next');
const i18n = require('i18next').createInstance();
i18n.init({ lng: 'en', resources: { en: { translation: {} } }, initImmediate: false });
const project = path.resolve(__dirname, '../..');
const source = relative => path.join(project, 'resources/js/src', relative);
const posts = [], popups = [], toasts = [];
let getHandler = async () => ({});
let activityHandler = async () => ({ success: true, data: [] });
let postHandler = async () => ({ success: true });
require.cache[source('pages/api/ApiCalls.ts')] = { exports: { get: (...args) => String(args[0]).includes('/activity') ? activityHandler(...args) : getHandler(...args), post: async (...args) => { posts.push(args); return postHandler(...args); } } };
require.cache[source('components/Alerts.tsx')] = { exports: { __esModule: true, default: () => ({ coloredToast: (...args) => toasts.push(args) }) } };
require.cache[source('components/TaskAttachments.tsx')] = { exports: { __esModule: true, default: () => null } };
require.cache[require.resolve('sweetalert2')] = { exports: { __esModule: true, default: { fire: async options => { popups.push(options); return { isConfirmed: false }; } } } };
const TaskTable = require(source('components/TaskTable.tsx')).default;
const TaskBoard = require(source('components/TaskBoard.tsx')).default;
const { default: TaskRuleFilters, matchesTaskRules } = require(source('components/TaskRuleFilters.tsx'));
const TaskSavedViews = require(source('components/TaskSavedViews.tsx')).default;
const SelectField = require(source('components/SelectField.tsx')).default;
const Sidebar = require(source('components/Layouts/Sidebar.tsx')).default;
const CreateTask = require(source('pages/Task/createTask.tsx')).default;
const EditTask = require(source('pages/Task/editTask.tsx')).default;
const Calendar = require(source('pages/Calendar.tsx')).default;
const { taskVoiceDraft } = require(source('components/taskVoiceDraft.ts'));
const spoken = taskVoiceDraft('Create a task called Review changes tomorrow from 10 am to 12 pm. High priority. Assign to Ali Khan.');
assert.deepEqual([spoken.name, spoken.startTime, spoken.endTime, spoken.hours, spoken.priority, spoken.assignee], ['Review changes', '10:00', '12:00', '2', 'high', 'Ali Khan']);
const evening = taskVoiceDraft('Meeting kal shaam 5 baje se 7 baje tak');
assert.deepEqual([evening.startTime, evening.endTime, evening.hours], ['17:00', '19:00', '2']);
assert.equal(taskVoiceDraft('Review notes for 30 minutes').startTime, '');
const tomorrow = taskVoiceDraft('Tomorrow', 'Asia/Karachi').startDate;
const voiceExamples = [
    ['Recording का एक टास्क है, वो कल सुबह दस बजे से सुबह ग्यारह बजे तक है, टास्क नेम, टास्क होगा, डिस्क्रिप्शन, सेक्शन होगी, और टास्क का बना हुआ होगा.', 'टास्क', 'सेक्शन'],
    ['کل صبح دس بجے سے صبح گیارہ بجے تک، ٹاسک کا نام ڈیزائن، ڈسکرپشن نئی سکرین', 'ڈیزائن', 'نئی سکرین'],
    ['Kal subha 10 bajay se 11 bajay tak. Task name, Review. Description, Check the new layout.', 'Review', 'Check the new layout'],
];
for (const [transcript, title, details] of voiceExamples) {
    const parsed = taskVoiceDraft(transcript, 'Asia/Karachi');
    assert.deepEqual([parsed.name, parsed.description, parsed.startDate, parsed.endDate, parsed.startTime, parsed.endTime, parsed.hours, parsed.hasTaskDetails],
        [title, details, tomorrow, tomorrow, '10:00', '11:00', '1', true]);
}
assert.equal(taskVoiceDraft("I think that's the reason why I'm not doing anything.").hasTaskDetails, false);
const Workspaces = require(source('pages/Workspaces.tsx')).default;
const WeeklyHours = require(source('pages/WeeklyHours.tsx')).default;
const TeamTasks = require(source('pages/TeamTasks.tsx')).default;
const TeamOverview = require(source('pages/TeamOverview.tsx')).default;
const WorkspaceRoles = require(source('pages/WorkspaceRoles.tsx')).default;
const RepeatedHourFields = require(source('components/RepeatedHourFields.tsx')).default;
const { toYmd } = require(source('pages/dashboard/dashboardData.ts'));
const container = document.getElementById('test-root');
let root;
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }
async function render(element) {
    if (root) await act(async () => root.unmount());
    root = createRoot(container);
    await act(async () => root.render(element));
}
async function event(node, type, properties = {}) {
    assert.ok(node, `Missing event target: ${type}`);
    const EventClass = type === 'click' ? MouseEvent : Event;
    const native = new EventClass(type, { bubbles: true, cancelable: true });
    for (const [key, value] of Object.entries(properties)) Object.defineProperty(native, key, { value });
    await act(async () => node.dispatchEvent(native));
    return native;
}
async function applyTranscript(value) {
    const field = document.querySelector('.task-voice textarea');
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, value);
        field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await event([...document.querySelectorAll('.task-voice button')].find(button => button.textContent.includes('Fill task fields')), 'click');
}
async function input(id, value) {
    const node = document.getElementById(id);
    assert.ok(node, `Missing input ${id}`);
    await act(async () => {

        if (node._flatpickr) { node._flatpickr.setDate(value, true); return; }
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, value);
        node.dispatchEvent(new Event('input', { bubbles: true }));
        node.dispatchEvent(new Event('change', { bubbles: true }));
    });
}
async function select(id, label) {
    await event(document.getElementById(id), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    const option = [...document.querySelectorAll('[role="option"]')].find(node => node.textContent === label || node.querySelector('.assignee-name')?.textContent === label);
    assert.ok(option, `Missing option ${label}`);
    await event(option, 'click');
}

async function verifyDashboardCharts() {
    const Chart = require(source('components/DashboardChart.tsx')).default;
    const series = [{ name: 'Scheduled hours', data: [0, .25, 2] }];
    await render(React.createElement(Chart, { type: 'area', labels: ['Mon', 'Tue', 'Wed'], series, label: 'Real scheduled hours', unit: 'h' }));
    check(renderedCharts.at(-1).series === series && renderedCharts.at(-1).options.tooltip.y.formatter(.25) === '0.25h', 'Charts preserve source values and quarter-hour tooltip precision');
    await act(async () => { document.documentElement.classList.add('dark'); });
    check(renderedCharts.at(-1).options.theme.mode === 'dark', 'Charts follow a theme change without page navigation');
    await render(React.createElement(Chart, { type: 'bar', labels: ['Today'], series: [{ name: 'Tasks', data: [1] }], label: 'One scheduled task' }));
    check(renderedCharts.at(-1).options.yaxis.tickAmount === 1 && renderedCharts.at(-1).options.yaxis.decimalsInFloat === 0, 'Task-count charts use integer ticks for small counts');
    const beforeEmpty = renderedCharts.length;
    await render(React.createElement(Chart, { type: 'donut', labels: ['Completed', 'Pending'], series: [0, 0], label: 'No tasks' }));
    check(renderedCharts.length === beforeEmpty && container.textContent.includes('No task data yet'), 'Empty donut does not invent segments or percentages');
    await act(async () => { document.documentElement.classList.remove('dark'); });
}

async function verifyCollaboration() {
    const { useRealtimeForm } = require(source('components/Workspace.tsx'));
    let reloads = 0;
    function LiveForm() {
        const live = useRealtimeForm(() => { reloads++; }, 'fixture');
        return React.createElement('form', { onChangeCapture: live.markDirty }, live.notice, React.createElement('input', { id: 'live-field', defaultValue: '' }));
    }
    await render(React.createElement(LiveForm));
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(reloads === 1, 'Clean settings reload on socket invalidation');
    await input('live-field', 'Unsaved draft');
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(reloads === 1 && container.textContent.includes('unsaved input is preserved') && document.getElementById('live-field').value === 'Unsaved draft', 'Dirty settings retain input and show a newer-data notice');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Reload latest'), 'click');
    check(reloads === 2 && !container.querySelector('[role=status]'), 'Explicit reload reconciles settings');
    await act(async () => { window.dispatchEvent(new Event('focus')); window.dispatchEvent(new Event('taskorbit:notifications-changed')); });
    check(reloads === 2, 'Focus and unrelated notification events do not refetch settings');
    await render(React.createElement('div'));
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(reloads === 2, 'Settings listener is removed on unmount');

    const { useContextMenu } = require(source('components/ContextMenu.tsx'));
    const SiteInteractions = require(source('components/SiteInteractions.tsx')).default;
    const { createMemoryRouter, RouterProvider } = require('react-router-dom');
    function MenuFixture() {
        const first = useContextMenu(); const second = useContextMenu();
        return React.createElement('section', { id: 'generic-background' }, first.view, second.view,
            React.createElement('button', { id: 'first-context', onContextMenu: event => first.open(event, 'First specific menu', [{ label: 'First action', run() {} }]) }, 'First'),
            React.createElement('button', { id: 'second-context', onContextMenu: event => second.open(event, 'Second specific menu', [{ label: 'Second action', run() {} }]) }, 'Second'));
    }
    const router = createMemoryRouter([{ path: '*', element: React.createElement(MenuFixture) }], { initialEntries: ['/tasklist'] });
    await render(React.createElement(React.Fragment, null, React.createElement(SiteInteractions, { router }), React.createElement(RouterProvider, { router })));
    await event(document.getElementById('generic-background'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(document.querySelectorAll('[role=menu]').length === 1, 'Page context opens exactly one menu');
    await event(document.getElementById('first-context'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(document.querySelectorAll('[role=menu]').length === 1 && document.querySelector('[role=menu]').textContent.includes('First specific menu'), 'Specific menu replaces page menu without overlap');
    await event(document.getElementById('second-context'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(document.querySelectorAll('[role=menu]').length === 1 && document.querySelector('[role=menu]').textContent.includes('Second specific menu'), 'Second screen menu closes the previous menu');
    await event(document.querySelector('[role=menu]'), 'keydown', { key: 'Escape' });
    check(!document.querySelector('[role=menu]'), 'Escape dismisses the only menu');
    router.dispose();

    const team = { id: 3, name: 'Bulk team', can_manage: true, self_member_id: 7, members: [{ id: 7, first_name: 'Alex', last_name: 'Lead' }] };
    const tasks = [1, 2].map(id => ({ id, task_name: 'Bulk '+id, assignee_id: 7, estimated_minutes: 60, completed_at: null, segments: [] }));
    Object.assign(tasks[1], { workflow_enabled: true, workflow_state: 'in_review' });
    getHandler = async () => ({ success: true, data: tasks });
    const saves = []; let allowSave = false;
    require('sweetalert2').default.fire = async () => ({ isConfirmed: true });
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team, busy: false, save: async (path, payload) => { saves.push([path, payload]); return allowSave; }, create: async () => 1, onManageMembers() {} })));
    const sections = [...container.querySelectorAll('.task-table-scroll .task-group-heading')];
    check(sections.map(node => node.dataset.group).join(',') === 'pending,in review', 'Team list opens in progress sections using actual workflow labels');
    await event(sections[0], 'click');
    check(sections[0].getAttribute('aria-expanded') === 'false' && container.querySelectorAll('.task-table-scroll tr[data-task-id]').length === 1, 'Collapsing a section keeps other groups visible');
    await event(sections[0], 'click');
    await event(container.querySelector('input[aria-label="Select tasks on this page"]'), 'click');
    const bulkButton = () => [...container.querySelectorAll('button')].find(button => button.textContent.includes('Review delete'));
    check(Boolean(bulkButton()), 'Team selection exposes a themed bulk recycle-bin action');
    await event(bulkButton(), 'click');
    check(document.querySelector('.task-bulk-review-panel')?.textContent.includes('Bulk 1') && document.querySelector('.task-bulk-review-panel')?.textContent.includes('Bulk 2'), 'Bulk review previews selected tasks before mutation');
    const confirmBulk = () => [...document.querySelectorAll('.task-bulk-review-panel footer button')].find(button => button.textContent.includes('Move to recycle bin'));
    await event(confirmBulk(), 'click');
    check(saves.length === 1 && saves[0][0] === 'workspaces/9/teams/3/tasks/bulk-delete' && saves[0][1].ids.join(',') === '1,2' && Boolean(bulkButton()), 'Bulk deletion uses one atomic endpoint and retains selection on failure');
    allowSave = true;
    await event(confirmBulk(), 'click');
    check(!bulkButton() && saves.length === 2, 'Successful bulk deletion clears selection');
}

async function verifyTeamSettings() {
    await render(React.createElement(MemoryRouter, { initialEntries: ['/workspaces?section=hours'] }, React.createElement(Sidebar)));
    check(container.querySelector('a[href="/workspaces?section=members"]').getAttribute('aria-current') === 'page', 'Team Settings stays selected throughout workspace policy pages');
    check(container.querySelector('a[href="/workspaces"]').getAttribute('aria-current') !== 'page', 'Workspace overview is not also marked active on a settings page');
    await render(React.createElement(MemoryRouter, { initialEntries: ['/tasklist'] }, React.createElement(Sidebar)));
    check(Boolean(container.querySelector('a[href="/workspaces?section=members"]')), 'Existing Settings exposes Team settings');
    check(Boolean(container.querySelector('a[href="/tasklist"]')) && !container.querySelector('.orbit-workspace-toggle'), 'Task navigation remains direct without a second workspace submenu');
    const organizations = [{ id: 8, name: 'Review workspace', role: 'member', status: 'pending' }];
    getHandler = async url => url === 'workspaces' ? { success: true, data: organizations } : url.includes('/schedule/') ? { success: true, data: { settings: {}, sources: {} } } : { success: true, data: { workspace: organizations.find(item => item.id === 9), role: 'owner', members: [], departments: [], activity: [] } };
    postHandler = async url => {
        if (url === 'workspaces') {
            organizations.push({ id: 9, name: 'TaskOrbit QA', role: 'owner', status: 'active' });
            return { success: true, data: { id: 9 } };
        }
        if (url === 'workspaces/9/invitations') return { success: true, data: { code: 'sample-invitation-code' } };
        return { success: false, message: 'Unexpected request.' };
    };
    let navigateWorkspace;
    function WorkspaceTestNavigation() { navigateWorkspace = useNavigate(); return React.createElement(Workspaces); }
    await render(React.createElement(MemoryRouter, { initialEntries: ['/workspaces'] }, React.createElement(WorkspaceTestNavigation)));
    check(container.textContent.includes('Awaiting approval') && ![...container.querySelectorAll('button')].some(button => button.textContent === 'Open'), 'Pending workspace cannot be opened');
    const workspaceName = container.querySelector('input[name="name"]');
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(workspaceName, 'TaskOrbit QA');
        workspaceName.dispatchEvent(new Event('input', { bubbles: true }));
    });
    posts.length = 0;
    await event(workspaceName.form, 'submit');
    check(posts.length === 1 && posts[0][0] === 'workspaces' && posts[0][1].name === 'TaskOrbit QA', 'Workspace form sends its name');
    check(container.textContent.includes('Members and roles') && Boolean(container.querySelector('a[href="/"]')), 'Created workspace opens with Personal navigation');
    check(container.textContent.includes('How people join') && container.textContent.includes('Approve their request'), 'Invitation and approval flow is explained');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Create invitation code'), 'click');
    check(container.querySelector('input[readonly]')?.value === 'sample-invitation-code', 'Created invitation code is shown for sharing');
    check(!container.textContent.includes('New department name'), 'Only the current setup step is shown');
    await act(async () => navigateWorkspace('/workspaces?section=structure&workspace=9'));
    check(container.textContent.includes('New department name') && !container.textContent.includes('How people join'), 'Department setup opens as a separate step');
    await act(async () => navigateWorkspace('/workspaces?section=tasks&workspace=9'));
    check(container.textContent.includes('No team selected'), 'Task step explains why a team is required');
    const people = [{ id: 7, first_name: 'Alex', last_name: 'Lead' }, { id: 8, first_name: 'Sam', last_name: 'Member' }];
    const overviewDepartments = [{ id: 1, name: 'Engineering', teams: [{ id: 3, name: 'Platform', can_manage: true, self_member_id: 7, members: people }] }];
    let openedOverviewTeam;
    const overviewTasks = [{ id: 31, task_name: 'My assigned work', assignee_id: 7, estimated_minutes: 90, completed_at: null, segments: [{ segment_date: toYmd(new Date()), allocated_minutes: 30 }] }, { id: 32, task_name: 'Other member work', assignee_id: 8, estimated_minutes: 120, completed_at: null, due_date: '2000-01-01', workflow_state: 'in_review' }, { id: 33, task_name: 'Finished work', assignee_id: 7, estimated_minutes: 60, completed_at: '2030-01-01' }];
    getHandler = async () => ({ success: true, data: overviewTasks });
    activityHandler = async () => ({ success: true, data: [{ id: 91, task_id: 31, team_id: 3, task_name: 'Scoped report task', action: 'task_created', created_at: '2030-01-01T09:00:00Z', first_name: 'Alex', last_name: 'Lead' }] });
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overviewDepartments, onOpenTeam: (...ids) => { openedOverviewTeam = ids; } })));
    check(container.textContent.includes('Scoped report task') && container.textContent.includes('task created') && container.textContent.includes('Alex Lead'), 'Dashboard renders authorized task activity with actor');
    let reportBlob;
    const originalCreateURL = URL.createObjectURL;
    const originalRevokeURL = URL.revokeObjectURL;
    const originalAnchorClick = window.HTMLAnchorElement.prototype.click;
    URL.createObjectURL = blob => { reportBlob = blob; return 'blob:scoped-report'; };
    URL.revokeObjectURL = () => {};
    window.HTMLAnchorElement.prototype.click = function () {};
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Export report CSV'), 'click');
    for (let attempt = 0; !reportBlob && attempt < 20; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(reportBlob, 'Scoped report export completes after its loading animation');
    const reportCSV = await reportBlob.text();
    check(reportCSV.includes('"department","team","task_id"') && reportCSV.includes('"Engineering","Platform","31"') && reportCSV.includes('"scheduled_minutes","completed_scheduled_minutes"'), 'Aggregate export contains the authorized scoped tasks and explicit time units');


    activityHandler = async () => ({ success: false });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(container.textContent.includes('Task activity could not be loaded') && !container.textContent.includes('task created'), 'Activity invalidation removes stale events when access or loading fails');
    activityHandler = async () => ({ success: true, data: [] });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(container.textContent.includes('No task activity in this scope yet.'), 'Activity recovers to a real empty state');

    check(container.querySelectorAll('button.workspace-assignment').length === 1 && container.querySelector('button.workspace-assignment').textContent.includes('My assigned work'), 'Overview separates my open assignments from completed and other members tasks');
    check(container.querySelectorAll('.workspace-workload-row').length === 2 && container.textContent.includes('1.5h estimated') && container.textContent.includes('2h estimated'), 'Manager workload reconciles open estimates per member');
    check([...container.querySelectorAll('.team-dashboard-kpi > strong')].map(node => node.textContent).join(',') === '3,2,1,1,1', 'Scoped dashboard KPIs reconcile task completion, deadlines and QA states');
    check(container.querySelector('.team-dashboard-ring').getAttribute('aria-label').includes('33%') && container.querySelector('.team-dashboard-chart').getAttribute('aria-label').includes('1 scheduled tasks'), 'Completion and daily schedule charts use real task fixtures');
    getHandler = async url => url.includes('/capacity?') ? { success: true, data: { available_minutes: 480, occupied_minutes: 120, scheduled_minutes: 60, remaining_minutes: 360, utilization_percent: 25, timezone: 'UTC', start_date: '2030-01-01', end_date: '2030-01-07', schedule_configured: true } } : { success: true, data: overviewTasks };
    await event(container.querySelector('[aria-label="Dashboard team scope"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'Platform'), 'click');
    await act(async () => {});
    check(container.querySelector('.team-capacity-metrics')?.textContent.includes('16h') && container.querySelector('.team-capacity-metrics')?.textContent.includes('4h'), 'Team capacity sums authorized member reports');
    reportBlob = undefined;
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Export capacity CSV'), 'click');
    for (let attempt = 0; !reportBlob && attempt < 20; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
    assert.ok(reportBlob, 'Capacity export completes after its loading animation');
    const capacityCSV = await reportBlob.text();
    check(capacityCSV.includes('"960","120","240","720","25"'), 'Aggregate capacity CSV reconciles the displayed distinct-member totals');
    URL.createObjectURL = originalCreateURL;
    URL.revokeObjectURL = originalRevokeURL;
    window.HTMLAnchorElement.prototype.click = originalAnchorClick;


    getHandler = async url => url.includes('/members/8/capacity?') ? { success: false } : url.includes('/capacity?') ? { success: true, data: { available_minutes: 480, occupied_minutes: 120, scheduled_minutes: 60, remaining_minutes: 360, utilization_percent: 25, timezone: 'UTC', start_date: '2030-01-01', end_date: '2030-01-07', schedule_configured: true } } : { success: true, data: overviewTasks };
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(container.textContent.includes('Capacity could not be loaded') && !container.querySelector('.team-capacity-metrics'), 'Incomplete member responses never show partial team capacity as complete');

    await event(container.querySelector('[aria-label="Dashboard team scope"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'All permitted teams'), 'click');
    getHandler = async url => url.includes('/capacity?') ? { success: true, data: { available_minutes: 480, occupied_minutes: 120, scheduled_minutes: 60, remaining_minutes: 360, utilization_percent: 25, timezone: 'UTC', start_date: '2030-01-01', end_date: '2030-01-07', schedule_configured: true } } : { success: true, data: overviewTasks };
    await event(container.querySelector('[aria-label="Dashboard department"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'Engineering'), 'click');
    await act(async () => {});
    check(container.querySelector('.team-capacity-metrics')?.textContent.includes('16h'), 'Department capacity totals unique members');
    const originalCapacityHandler = getHandler;
    getHandler = async url => url.includes('/teams/4/tasks') ? { success: true, data: [] } : originalCapacityHandler(url);
    const overlappingDepartments = [{ ...overviewDepartments[0], teams: [...overviewDepartments[0].teams, { id: 4, name: 'Other team', can_manage: true, self_member_id: 7, members: [people[0]] }] }];
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overlappingDepartments, onOpenTeam() {} })));
    await event(container.querySelector('[aria-label="Dashboard department"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'Engineering'), 'click');
    await act(async () => {});
    check(container.querySelector('.team-capacity-metrics')?.textContent.includes('16h'), 'Department capacity reconciles a person across teams once');
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overviewDepartments, onOpenTeam: (...ids) => { openedOverviewTeam = ids; } })));
    getHandler = async () => ({ success: true, data: overviewTasks.map(task => task.id === 31 ? { ...task, completed_at: '2030-01-01' } : task) });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check([...container.querySelectorAll('.team-dashboard-kpi > strong')].map(node => node.textContent).join(',') === '3,1,2,1,1' && !container.querySelector('button.workspace-assignment'), 'Socket changes reconcile dashboard KPIs and my assignments without remounting');

    getHandler = async () => ({ success: false });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(!container.textContent.includes('Other member work') && !container.textContent.includes('My assigned work'), 'Realtime access loss clears previously visible task details');

    getHandler = async () => ({ success: true, data: overviewTasks });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    await event(container.querySelector('.workspace-assignment'), 'click');
    check(openedOverviewTeam.join(',') === '1,3', 'Assignment navigation opens the correct department and team');
    await event(container.querySelector('[aria-label="Dashboard person"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'Sam Member'), 'click');
    check([...container.querySelectorAll('.team-dashboard-kpi > strong')].map(node => node.textContent).join(',') === '1,1,0,1,1', 'Person filter scopes every KPI to the selected assignee');
    check(container.querySelectorAll('.workspace-workload-row').length === 1 && !container.querySelector('.workspace-workload-list').textContent.includes('Alex'), 'Selected person limits workload rows');
    await event(container.querySelector('[aria-label="Dashboard person"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === 'All permitted people'), 'click');
    overviewDepartments[0].teams[0].can_manage = false;
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overviewDepartments, onOpenTeam() {} })));
    check(container.querySelectorAll('.workspace-workload-row').length === 1 && !container.querySelector('.workspace-workload-list').textContent.includes('Sam'), 'Member workload does not expose other members totals');
    check([...container.querySelectorAll('.team-dashboard-kpi > strong')].map(node => node.textContent).join(',') === '2,1,1,0,0', 'Member KPI rollups exclude another member even if an API fixture contains them');
    overviewDepartments[0].teams[0].can_report = true;
    overviewDepartments[0].teams[0].can_view_all = false;
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overviewDepartments, onOpenTeam() {} })));
    check([...container.querySelectorAll('.team-dashboard-kpi > strong')].map(node => node.textContent).join(',') === '2,1,1,0,0' && !container.querySelector('.workspace-workload-list').textContent.includes('Sam'), 'Report-only permission does not present unauthorized team tasks as visible totals');
    getHandler = async () => ({ success: false });
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamOverview, { workspace: 9, departments: overviewDepartments, onOpenTeam() {} })));
    check(Boolean(container.querySelector('[role="alert"]')) && container.textContent.includes('Workload unavailable'), 'Failed team loads are unavailable rather than zero workload');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Retry'), 'click');
    check(Boolean(container.querySelector('[role="alert"]')), 'Retry preserves an actionable error when access remains unavailable');
}

async function verifyCustomRoles() {
    let version = 1;
    const roleData = { roles: [{ id: 1, name: 'Observer', scope_type: 'team', permissions: ['tasks.view'], version, archived_at: null }], grants: [{ id: 1, role_id: 1, user_id: 7, scope_id: 3, first_name: 'Alex', last_name: 'Lead' }], permissions: { 'tasks.view': 'View all tasks in scope', 'tasks.edit': 'Edit tasks in scope', 'reports.view': 'View workload reports' } };
    getHandler = async () => ({ success: true, data: roleData });
    postHandler = async () => ({ success: true });
    await render(React.createElement(MemoryRouter, null, React.createElement(WorkspaceRoles, { workspace: 9, members: [{ id: 7, first_name: 'Alex', last_name: 'Lead', status: 'active' }], departments: [{ id: 1, name: 'Engineering', teams: [{ id: 3, name: 'Platform' }] }] })));
    check(container.textContent.includes('Observer') && container.textContent.includes('Platform'), 'Role definitions and scoped grants render together');
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Edit permissions'), 'click');
    check(document.body.textContent.includes('1 existing grants will receive'), 'Permission edits show affected grants before saving');
    await input('custom-role-name', 'Senior Observer');
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(document.body.textContent.includes('Your unsaved input is preserved') && document.getElementById('custom-role-name').value === 'Senior Observer', 'Socket changes preserve dirty role drafts with reload notice');
    await event([...document.querySelectorAll('.role-permission')].find(node => node.textContent === 'Edit tasks in scope'), 'click');
    check([...document.querySelectorAll('.role-permission')].find(node => node.textContent === 'Edit tasks in scope').getAttribute('aria-pressed') === 'true', 'Permission cards support accessible toggling');
    await event(document.getElementById('custom-role-name').closest('form'), 'submit');
    const saved = posts.findLast(([url]) => url === 'workspaces/9/roles');
    check(saved?.[1].expected_version === 1 && saved?.[1].permissions.includes('tasks.edit'), 'Role saves send explicit permissions and optimistic version');
    // Allow the drawer's exit transition to finish before asserting unmount.
    for (let i = 0; i < 15 && document.querySelector('[role="dialog"]'); i++) await act(async () => new Promise(resolve => setTimeout(resolve, 30)));
    check(!document.querySelector('[role="dialog"]'), 'Successful save closes the role drawer');

    await event([...container.querySelectorAll('button')].find(node => node.textContent.includes('Create role')), 'click');
    await input('custom-role-name', 'Capacity reporter');
    await event([...document.querySelectorAll('.role-permission')].find(node => node.textContent === 'View workload reports'), 'click');
    await event([...document.querySelectorAll('.role-permission')].find(node => node.textContent === 'View all tasks in scope'), 'click');
    await event(document.getElementById('custom-role-name').closest('form'), 'submit');
    const reportRole = posts.findLast(([url]) => url === 'workspaces/9/roles');
    check(reportRole?.[1].permissions.join(',') === 'reports.view', 'Role editor can save report access without task visibility');

    for (const [label, option] of [['Role grant person', 'Alex Lead'], ['Custom role', 'Observer'], ['Role grant scope', 'Engineering / Platform']]) {
        await event(container.querySelector(`[aria-label="${label}"]`), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
        await event([...document.querySelectorAll('[role="option"]')].find(node => node.textContent === option), 'click');
    }
    await event(container.querySelector('.role-grant-form'), 'submit');
    const grant = posts.findLast(([url]) => url.includes('/grants'));
    check(grant?.[1].user_id === 7 && grant?.[1].scope_id === 3 && grant?.[1].expected_version === 1, 'Grant form submits the selected person, role scope and reviewed version');
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Revoke'), 'click');
    check(posts.findLast(([url]) => url.includes('/grants'))?.[1].revoke === true, 'Grant revocation calls its secured API');
    getHandler = async () => ({ success: false, message: 'Only the workspace Owner can manage custom roles.' });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(container.textContent.includes('Only the workspace Owner') && !container.querySelector('.role-card'), 'Revoked access clears role information');
    const scheduleTeam = { id: 3, name: 'Platform', can_manage: false, can_schedule: true, members: [{ id: 7, first_name: 'Alex', last_name: 'Lead' }] };
    getHandler = async url => url === 'workspaces' ? { success: true, data: [{ id: 9, name: 'Engineering', role: 'member', status: 'active' }] } : url === 'workspaces/9' ? { success: true, data: { workspace: { id: 9, name: 'Engineering' }, role: 'member', members: [], departments: [{ id: 1, name: 'Engineering', can_manage: false, members: [], teams: [scheduleTeam] }] } } : { success: true, data: { settings: {}, effective: { settings: {} } } };
    await render(React.createElement(MemoryRouter, { initialEntries: ['/workspaces?section=hours&workspace=9'] }, React.createElement(Workspaces)));
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Individual hours'), 'click');
    check(Boolean(container.querySelector('[aria-label="Select member for individual hours"]')), 'Custom scheduling grant exposes individual hours without built-in manager privileges');

}

async function verifyAdvancedTasks() {
    require.cache[source('App.tsx')] = { exports: { __esModule: true, default: ({children}) => children } };
    for (const module of ['components/RealtimeConnection.tsx', 'components/Portals.tsx', 'components/Layouts/Header.tsx', 'components/Layouts/WorkspaceDrawer.tsx']) require.cache[source(module)] = { exports: { __esModule: true, default: () => null } };
    const DefaultLayout = require(source('components/Layouts/DefaultLayout.tsx')).default;
    const { createMemoryRouter, RouterProvider, Link: RouterLink, useLocation: locationHook, useParams: paramsHook } = require('react-router-dom');
    window.scrollTo = () => {};
    getHandler = async () => ({ success: true, user_data: { id: 7, name: 'QA' } });
    function ListingFixture() { const location = locationHook(); return React.createElement('div', { 'data-list-location': location.search }, 'Task listing', React.createElement(RouterLink, { to: '/tasks/edit/42' }, 'Open task')); }
    function EditorFixture() { return React.createElement('div', { 'data-editor-task': paramsHook().id }, 'Actual task editor'); }
    const drawerRouter = createMemoryRouter([{ element: React.createElement(DefaultLayout), children: [{ path: '/tasklist', element: React.createElement(ListingFixture) }, { path: '/tasks/edit/:id', element: React.createElement(EditorFixture) }, { path: '/workspaces', element: React.createElement(ListingFixture) }, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditorFixture) }] }], { initialEntries: ['/tasklist?filter=pending'] });
    await render(React.createElement(RouterProvider, { router: drawerRouter }));
    await act(async () => new Promise(resolve => setTimeout(resolve, 700)));
    await event(container.querySelector('a[href="/tasks/edit/42"]'), 'click', { button: 0 });
    check(Boolean(document.querySelector('.task-edit-drawer [data-editor-task="42"]')), 'Edit route renders its task inside the themed drawer');
    await event(document.querySelector('[aria-label="Maximize task modal"]'), 'click');
    check(document.querySelector('.task-edit-panel').classList.contains('is-maximized'), 'Personal Edit maximizes without changing its route');
    await event(document.querySelector('[aria-label="Restore task modal"]'), 'click');
    check(!document.querySelector('.task-edit-panel').classList.contains('is-maximized'), 'Personal Edit restores its drawer size');

    check(container.querySelector('[data-list-location]').dataset.listLocation === '?filter=pending', 'Listing and its filters stay in place behind the editor');
    await event(document.querySelector('[aria-label="Close task details"]'), 'click');
    check(drawerRouter.state.location.pathname === '/tasklist' && drawerRouter.state.location.search === '?filter=pending', 'Closing the drawer restores the exact listing location');
    await act(async () => drawerRouter.navigate('/workspaces?section=tasks&workspace=1&team=2'));
    await act(async () => drawerRouter.navigate('/workspaces/1/teams/2/tasks/9/edit'));
    check(Boolean(document.querySelector('.task-edit-drawer [data-editor-task="9"]')), 'Team edit uses the same task drawer');
    await event(document.querySelector('[aria-label="Maximize task modal"]'), 'click');
    check(document.querySelector('.task-edit-panel').classList.contains('is-maximized'), 'Team Edit uses the same maximize control');
    await event(document.querySelector('[aria-label="Restore task modal"]'), 'click');

    await event(document.querySelector('[aria-label="Close task details"]'), 'click');
    check(drawerRouter.state.location.search === '?section=tasks&workspace=1&team=2', 'Team drawer closes back to the selected workspace and team');
    drawerRouter.dispose();
    getHandler = async url => url === 'account/session' ? { success: true, user_data: { id: 7, name: 'QA' } } : url === 'task/42/edit' ? { editdata: { id: 42, user_id: 7, task_name: 'Footer verification', hour: 1, start_date: '2030-01-08', end_date: '2030-01-08', start_time: '09:00:00', end_time: '10:00:00', status: 1 }, segments: [], total_allocated_minutes: 0 } : url.endsWith('/details') ? { success: true, data: { attributes: {}, version: 0, can_edit: true, fields: [], links: [], comments: [] } } : { success: true, data: { fields: [], templates: [], tasks: [], can_manage: false } };
    const footerRouter = createMemoryRouter([{ element: React.createElement(DefaultLayout), children: [{ path: '/tasklist', element: React.createElement(ListingFixture) }, { path: '/tasks/edit/:id', element: React.createElement(EditTask) }] }], { initialEntries: ['/tasklist'] });
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(RouterProvider, { router: footerRouter }))));
    await act(async () => new Promise(resolve => setTimeout(resolve, 700)));
    await act(async () => footerRouter.navigate('/tasks/edit/42'));
    check(Boolean(document.querySelector('#task-edit-actions > .task-editor-footer')), 'Actual Edit Save/Cancel actions attach to the modal footer host');
    check(!document.querySelector('.task-edit-panel > .workspace-drawer-body .task-editor-footer'), 'Edit actions are outside the scrolling task content');
    footerRouter.dispose();

    getHandler = async url => url.startsWith('task-resources') ? { success: true, data: { fields: [], templates: [], tasks: [], can_manage: true } } : url.includes('/members/') ? { success: true, data: { resolved_timezone: 'Asia/Karachi' } } : url.startsWith('task/create') ? { setting_filled: false } : { success: true, data: [] };
    await render(React.createElement(CreateTask, { onClose: () => {} }));
    await applyTranscript('Review the brief. High priority, 90 minutes, due 2030-01-09.');
    check(document.getElementById('create-name').value === 'Review the brief' && document.getElementById('create-hours').value === '1.5' && document.getElementById('create-description').value.includes('High priority'), 'Personal transcript fills title, duration and description');
    await applyTranscript('Another note. Two hours.');
    check(document.getElementById('create-name').value === 'Review the brief' && document.getElementById('create-hours').value === '1.5', 'A new transcript preserves filled values');
    check(Boolean(container.querySelector('.task-create-advanced .task-inline-tools')) && !container.querySelector('.task-create-advanced').closest('details'), 'Personal Create exposes advanced tools directly');
    const createTeam = { id: 3, name: 'Design', can_manage: true, members: [{ id: 7, first_name: 'QA', last_name: 'Tester', email: 'qa@example.test' }] };
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: createTeam, busy: false, save: async () => true, create: async () => 22, onManageMembers: () => {} })));
    await event(container.querySelector('.list-tools-add button'), 'click');
    await applyTranscript('QA review. Two hours, high priority.');
    check(document.querySelector('.team-create-form [name="task_name"]').value === 'QA review' && document.querySelector('.team-create-form [name="duration_hours"]').value === '2', 'Team transcript fills task fields');
    check(Boolean(document.querySelector('.team-create-panel .task-create-advanced .task-inline-tools')) && !document.querySelector('.team-create-panel .task-create-advanced').closest('details'), 'Team Create exposes the same advanced controls directly');
    const teamName = document.querySelector('.team-create-panel input[name="task_name"]'); teamName.value = 'Keep draft';
    await event(document.querySelector('.team-create-panel [aria-label="Maximize task modal"]'), 'click');
    check(document.querySelector('.team-create-panel').classList.contains('is-maximized') && teamName.value === 'Keep draft', 'Team Create maximizes without losing its task draft');
    await event(document.querySelector('.team-create-panel [aria-label="Restore task modal"]'), 'click');
    delete require.cache[source('components/Layouts/WorkspaceDrawer.tsx')];
    const PersonalDrawer = require(source('components/Layouts/WorkspaceDrawer.tsx')).default;
    await render(React.createElement(MemoryRouter, { initialEntries: ['/tasklist?panel=create'] }, React.createElement(PersonalDrawer)));
    await event(document.querySelector('.task-create-panel [aria-label="Maximize task modal"]'), 'click');
    check(document.querySelector('.task-create-panel').classList.contains('is-maximized'), 'Personal Create maximizes through the shared modal control');
    await event(document.querySelector('.task-create-panel [aria-label="Restore task modal"]'), 'click');
    check(!document.querySelector('.task-create-panel').classList.contains('is-maximized'), 'Personal Create restores its size');

    const { parseTaskDocument } = require(source('components/taskDocument.ts'));
    const brief = parseTaskDocument('# Launch review\nDuration: 90 minutes\n- [x] Check screens\n- Verify alerts\n#release', 'brief.md')[0];
    check(brief.task_name === 'Launch review' && brief.duration_hours === 1.5, 'Document extraction preserves title and converts minutes into hours');
    check(brief.advanced.checklist.length === 2 && brief.advanced.checklist.every(item => !item.done), 'Imported checklist remains pending for user review');
    const csv = parseTaskDocument('title,description,hours\n"Fix, review","Two\nlines",2', 'tasks.csv');
    check(csv[0].task_name === 'Fix, review' && csv[0].description === 'Two\nlines', 'CSV extraction handles quoted commas and multiline descriptions');
    check(parseTaskDocument('{"tasks":[{"title":"One"},{"title":"Two"}]}', 'tasks.json').length === 2, 'JSON supports multiple task drafts');
    assert.throws(() => parseTaskDocument('x', 'file.pdf'), /Supported formats/); checks++;
    assert.throws(() => parseTaskDocument('{bad}', 'tasks.json'), /invalid/); checks++;

    const { TaskAdvancedEditor } = require(source('components/TaskAdvanced.tsx'));
    let version = 1;
    getHandler = async path => path.startsWith('task-resources') ? { success: true, data: { fields: [], templates: [], tasks: [], can_manage: true } } : { success: true, data: { attributes: { instructions: 'Original instructions' }, version, can_edit: true, fields: [], archived_fields: [], links: [], comments: [] } };
    postHandler = async () => { version++; return { success: true }; };
    await render(React.createElement(MemoryRouter, null, React.createElement(TaskAdvancedEditor, { taskId: 42 })));
    check(Boolean(container.querySelector('.task-detail-content')) && !container.textContent.includes('Advanced task details'), 'Task detail content uses a flat layout without a duplicate advanced heading');
    check(container.textContent.includes('Checklist') && container.textContent.includes('Custom fields'), 'Advanced sections keep optional controls grouped');
    check(container.querySelectorAll('form form').length === 0, 'Advanced metadata and discussion forms are separate');
    const instructions = container.querySelector('textarea');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(instructions, 'Local draft'); instructions.dispatchEvent(new Event('input', { bubbles: true })); });
    await act(async () => window.dispatchEvent(new Event('taskorbit:data-changed')));
    check(container.querySelector('textarea').value === 'Local draft', 'Realtime invalidation preserves an unsaved advanced draft');
    posts.length = 0;
    await event(container.querySelector('form'), 'submit');
    check(posts[0][0] === 'task/42/details' && posts[0][1].expected_version === 1, 'Metadata save sends the guarded server version');
    check(posts[0][1].attributes.instructions === 'Local draft', 'Metadata save sends the edited instructions');
    const { TaskAdvancedDraft } = require(source('components/TaskAdvanced.tsx'));
    let fields = []; let appliedDocument;
    getHandler = async () => ({ success: true, data: { fields, templates: [], tasks: [], can_manage: true } });
    postHandler = async (path, payload) => { if (path === 'task-resources/fields') fields = [{ id: 7, name: payload.name, type: payload.type, options: [], required: false }]; return { success: true }; };
    function InlineFixture() { const [value, setValue] = React.useState({}); return React.createElement(TaskAdvancedDraft, { value, onChange: setValue, onTemplate: template => { appliedDocument = template; } }); }
    await render(React.createElement(MemoryRouter, null, React.createElement(InlineFixture)));
    await event(container.querySelector('.task-customize-trigger'), 'click');
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Add field'), 'click');
    const fieldName = container.querySelector('.task-inline-editor input[maxlength]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(fieldName, 'Customer code'); fieldName.dispatchEvent(new Event('input', { bubbles: true })); });
    posts.length = 0;
    await event([...container.querySelectorAll('.task-inline-editor button')].find(node => node.textContent === 'Add field'), 'click');
    check(posts[0][0] === 'task-resources/fields' && posts[0][1].name === 'Customer code', 'Custom field is created directly in task form');
    check(container.textContent.includes('Customer code') && !container.querySelector('.task-inline-editor'), 'New field appears immediately without navigating away');
    await event(container.querySelector('.task-customize-trigger'), 'click');
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Save template'), 'click');
    const templateName = container.querySelector('.task-inline-editor input[maxlength="100"]');
    const templateDescription = container.querySelector('[aria-label="Template description"]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(templateName, 'Release template'); templateName.dispatchEvent(new Event('input', { bubbles: true })); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(templateDescription, 'Keep the release instructions'); templateDescription.dispatchEvent(new Event('input', { bubbles: true })); });
    posts.length = 0;
    await event(container.querySelector('.task-inline-editor .btn-primary'), 'click');
    check(posts[0][0] === 'task-resources/templates' && posts[0][1].definition.description === 'Keep the release instructions', 'Inline templates preserve their default description');
    require.cache[source('components/documentExtraction.ts')] = { exports: { extractDocument: async (file, options) => { options.onProgress({ percent: 100, message: 'Ready' }); return { text: 'Imported PDF task\n- Review output', warnings: ['Review recognized numbers.'], parserName: 'document.txt' }; } } };
    await event(container.querySelector('.task-customize-trigger'), 'click');
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Extract from document'), 'click');
    const upload = container.querySelector('.task-document-picker input');
    check(upload.accept.includes('.pdf') && upload.accept.includes('.docx') && upload.accept.includes('.png'), 'Document picker supports PDF, Word and images');
    Object.defineProperty(upload, 'files', { configurable: true, value: [new window.File(['sample'], 'brief.pdf', { type: 'application/pdf' })] });
    await event(upload, 'change');
    check(container.textContent.includes('Review recognized numbers.') && container.querySelector('[aria-label="Extracted task title"]').value === 'Imported PDF task', 'Extraction opens an editable preview with warnings before applying');
    const extractedTitle = container.querySelector('[aria-label="Extracted task title"]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(extractedTitle, 'Reviewed title'); extractedTitle.dispatchEvent(new Event('input', { bubbles: true })); });
    await event([...container.querySelectorAll('button')].find(node => node.textContent === 'Apply selected draft'), 'click');
    check(appliedDocument.definition.task_name === 'Reviewed title' && appliedDocument.definition.advanced.checklist.length === 1, 'Only the reviewed title and extracted checklist are applied to the unsaved task form');

    const TaskOptions = require(source('pages/TaskOptions.tsx')).default;
    getHandler = async () => ({ success: true, data: { fields: [], templates: [], tasks: [], can_manage: false } });
    await render(React.createElement(MemoryRouter, null, React.createElement(TaskOptions, { workspace: 1, team: 1 })));
    check(!container.textContent.includes('Create form') && !container.textContent.includes('Request forms'), 'Read-only members cannot open request management controls');
    check(container.textContent.includes('Ask a workspace manager'), 'Read-only configuration has a useful empty state');
}

(async () => {
    if (process.argv.includes('--rule-filters')) {
        const rules = [{ field: 'priority', operator: 'equals', value: 'high' }, { field: 'name', operator: 'contains', value: '' }];
        check(!matchesTaskRules({ task_name: 'Example', priority: 'low' }, rules, 'any'), 'An unfinished OR rule does not match every task');
        check(matchesTaskRules({ task_name: 'Example', priority: 'high' }, rules, 'any'), 'A completed OR rule still matches the correct task');
        await render(React.createElement(TaskRuleFilters, { rules: [{ field: 'due_date', operator: 'before', value: '2030-01-12' }], mode: 'all', onChange() {}, onModeChange() {} }));
        check(Boolean(container.querySelector('.orbit-date-field input')) && !container.querySelector('input[type="date"]'), 'Due-date filter uses the themed calendar');
        await act(async () => root.unmount());
        console.log(`PASS: ${checks} advanced-filter UI checks`);
        return;
    }
    if (process.argv.includes('--saved-views')) {
        getHandler = async () => ({ success: true, data: [] });
        postHandler = async () => ({ success: true, data: { id: 51 } });
        await render(React.createElement(MemoryRouter, null, React.createElement(TaskSavedViews, { workspace: 9, team: 4, canShare: true, definition: { search: 'release', filter: 'pending', sort: 'task_name', direction: 'asc' }, onApply() {} })));
        await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Save view')), 'click');
        check(Boolean(document.getElementById('task-view-name')), 'Save view opens a themed dialog');
        await input('task-view-name', 'Release queue');
        await event(document.querySelector('.task-saved-panel form'), 'submit');
        check(posts.some(([path, data]) => path === 'task-saved-views' && data.workspace === 9 && data.team === 4 && data.definition.search === 'release'), 'Saved view sends scoped filters and sorting');
        await act(async () => root.unmount());
        console.log(`PASS: ${checks} saved-view UI checks`);
        return;
    }
    if (process.argv.includes('--board')) {
        const moves = [];
        await render(React.createElement(MemoryRouter, null, React.createElement(TaskBoard, {
            tasks: [{ id: 12, task_name: 'Board test', stage: 'pending', href: '/tasks/edit/12', priority: 'high', due_date: '2030-01-02' }],
            stages: [{ id: 'pending', label: 'Pending' }, { id: 'completed', label: 'Completed' }],
            onMove: async (task, target) => moves.push([task.id, target]),
        })));
        check(container.querySelectorAll('.task-board-column').length === 2, 'Board displays each stage');
        check(container.querySelector('.task-board-card a')?.getAttribute('href') === '/tasks/edit/12', 'Board card opens the existing task editor');
        await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Complete task'), 'click');
        check(moves.length === 1 && moves[0][0] === 12 && moves[0][1] === 'completed', 'Keyboard-accessible board action requests a stage move');
        await act(async () => root.unmount());
        console.log(`PASS: ${checks} task board checks`);
        return;
    }
    if (process.argv.includes('--advanced')) { await verifyAdvancedTasks(); await act(async () => root.unmount()); console.log(`PASS: ${checks} advanced task UI and realtime checks`); return; }
    if (process.argv.includes('--roles')) { await verifyCustomRoles(); await act(async () => root.unmount()); console.log(`PASS: ${checks} custom role editor and realtime checks`); return; }

    if (process.argv.includes('--charts')) { await verifyDashboardCharts(); await act(async () => root.unmount()); console.log(`PASS: ${checks} chart data and theme checks`); return; }
    if (process.argv.includes('--collaboration')) { await verifyCollaboration(); await act(async () => root.unmount()); console.log(`PASS: ${checks} realtime form, exclusive menu and bulk UI checks`); return; }
    if (process.argv.includes('--team-settings')) {
        await verifyTeamSettings();
        await act(async () => root.unmount());
        console.log(`PASS: ${checks} team settings and scoped dashboard checks`);
        return;
    }
    await render(React.createElement('form', { id: 'dst-form' }, React.createElement(RepeatedHourFields)));
    check(new FormData(document.getElementById('dst-form')).get('start_occurrence') === '', 'Repeated-hour form requires unique times initially');
    await event(container.querySelector('summary'), 'click');
    container.querySelector('details').open = true;
    await select('dst-start-occurrence', 'First occurrence (earlier)');
    await select('dst-end-occurrence', 'Second occurrence (later)');
    check(new FormData(document.getElementById('dst-form')).get('start_occurrence') === 'first', 'Create form submits the selected start occurrence');
    check(new FormData(document.getElementById('dst-form')).get('end_occurrence') === 'second', 'Create form independently submits the selected end occurrence');
    function ControlledOccurrences() {
        const [start, setStart] = React.useState('first');
        return React.createElement(RepeatedHourFields, { start, onStart: setStart });
    }
    await render(React.createElement(ControlledOccurrences));
    await select('dst-start-occurrence', 'Second occurrence (later)');
    check(container.querySelector('input[name="start_occurrence"]').value === 'second', 'Edit form propagates controlled occurrence changes');
    localStorage.setItem('username', 'QA Workspace');
    localStorage.setItem('user_id', '7');
    const { default: TaskRuleFilters } = require(source('components/TaskRuleFilters.tsx'));
    let remainingRules;
    await render(React.createElement(TaskRuleFilters, { rules: [{ field: 'name', operator: 'contains', value: '' }, { field: 'priority', operator: 'equals', value: 'high' }], mode: 'all', onChange: rules => { remainingRules = rules; }, onModeChange() {} }));
    await event(container.querySelector('[aria-label="Remove Priority filter: high"]'), 'click');
    check(remainingRules?.length === 1 && remainingRules[0].field === 'name', 'Filter chips remove their actual rule even when an earlier rule is blank');
    function TableFixture() {
        const [records, setRecords] = React.useState([{ id: 1, task_name: 'Alpha' }, { id: 2, task_name: 'Bravo' }, { id: 3, task_name: 'Charlie' }]);
        const [selected, setSelected] = React.useState([]);
        return React.createElement(TaskTable, {
            records, selectedRecords: selected, onSelectedRecordsChange: setSelected,
            columns: [{ accessor: 'task_name', title: 'Task', render: record => record.task_name }],
            sortStatus: { columnAccessor: 'manual', direction: 'asc' }, onSortStatusChange() {},
            page: 1, recordsPerPage: 10, totalRecords: 3, onPageChange() {}, recordsPerPageOptions: [10, 20], onRecordsPerPageChange() {}, fetching: false, noRecordsText: 'Empty',
            onMove(from, target, position) {
                setRecords(current => { const next = current.filter(item => item.id !== from); next.splice(next.findIndex(item => item.id === target) + (position === 'after' ? 1 : 0), 0, current.find(item => item.id === from)); return next; });
            },
        });
    }
    await render(React.createElement(TableFixture));
    await event(container.querySelector('tr[data-task-id="1"]'), 'contextmenu', { clientX: 10000, clientY: 10000, shiftKey: false });
    check(document.querySelector('[role="menu"]')?.textContent.includes('Select task'), 'Right click opens a TaskOrbit task menu');
    check(parseFloat(document.querySelector('[role="menu"]').style.left) < window.innerWidth, 'Context menu stays inside the viewport');
    await event(document.querySelector('[role="menuitem"]'), 'click');
    check(container.querySelector('tr[data-task-id="1"]').dataset.selected === 'true', 'Menu selection acts on the clicked task');
    await event(container.querySelector('tr[data-task-id="1"]'), 'keydown', { key: 'F10', shiftKey: true });
    check(document.querySelector('[role="menu"]')?.textContent.includes('Deselect task'), 'Keyboard menu reflects current task selection');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    check(!document.querySelector('[role="menu"]') && document.activeElement.dataset.taskId === '1', 'Escape dismisses menu and restores row focus');
    await event(container.querySelector('tr[data-task-id="1"]'), 'contextmenu', { clientX: 20, clientY: 20, shiftKey: true });
    check(Boolean(document.querySelector('[role="menu"]')), 'Shift right click also opens the themed task menu');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    await event(container.querySelector('tr[data-task-id="1"]'), 'contextmenu', { clientX: 20, clientY: 20 });
    await event(document.querySelector('[role="menuitem"]'), 'click');
    check(container.querySelector('tr[data-task-id="1"]').dataset.selected === 'false', 'Task can be deselected through its menu');
    const order = () => [...container.querySelectorAll('tbody tr[data-task-id]')].map(node => node.dataset.taskId).join(',');
    await event(container.querySelector('.task-table-scroll input[aria-label="Select Bravo #2"]'), 'click');
    check(container.querySelector('thead input').indeterminate, 'Partial selection uses indeterminate state');
    await event(container.querySelector('.task-table-scroll button[aria-label="Reorder Bravo #2"]'), 'keydown', { key: 'ArrowUp' });
    check(order() === '2,1,3', 'Keyboard reordering moves the correct ID');
    check(container.querySelector('.task-table-scroll input[aria-label="Select Bravo #2"]').checked, 'Selection follows the reordered task');
    const transfer = { setData() {}, setDragImage() {} };
    const dragHandle = container.querySelector('.task-table-scroll button[aria-label="Reorder Charlie #3"]');
    await event(dragHandle, 'dragstart', { dataTransfer: transfer });
    await event(dragHandle, 'pointercancel', { pointerType: 'mouse', pointerId: 1 });
    const target = container.querySelector('tr[data-task-id="2"]');
    await event(target, 'dragover', { dataTransfer: transfer, clientY: -1 });
    check(target.dataset.drop === 'before', 'Native drag has a before/after drop indicator');
    await event(target, 'drop', { dataTransfer: transfer, clientY: -1 });
    check(order() === '3,2,1', 'Native drag remains functional after pointer cancellation');
    const touch = container.querySelector('.task-table-scroll button[aria-label="Reorder Alpha #1"]');
    document.elementFromPoint = () => container.querySelector('tr[data-task-id="3"]');
    await event(touch, 'pointerdown', { pointerType: 'touch', pointerId: 2, clientY: 80 });
    await event(touch, 'pointermove', { pointerType: 'touch', pointerId: 2, clientY: -1, clientX: 20 });
    await event(touch, 'pointerup', { pointerType: 'touch', pointerId: 2, clientY: -1 });
    check(order() === '1,3,2', 'Touch pointer reordering uses the same ordering callback');
    check(container.querySelector('[role="status"]').textContent.includes('Alpha moved before Charlie'), 'Reordering is announced');

    const layoutAccount = localStorage.getItem('user_id') || 'guest';
    localStorage.removeItem(`taskorbit:table-layout:${layoutAccount}:regression-list`);
    let inlineRename = null;
    await render(React.createElement(MemoryRouter, null, React.createElement(TaskTable, {
        layoutKey: 'regression-list', taskHref: record => `/tasks/edit/${record.id}`,
        onRename: async (record, name, expectedName) => { inlineRename = { id: record.id, name, expectedName }; return { success: true }; },
        records: [{ id: 8, task_name: 'Preview work', hour: 2 }], selectedRecords: [], onSelectedRecordsChange() {},
        columns: [{ accessor: 'task_name', title: 'Task', render: record => record.task_name }, { accessor: 'hour', title: 'Duration', render: record => `${record.hour} h` }],
        sortStatus: { columnAccessor: 'task_name', direction: 'asc' }, onSortStatusChange() {},
        page: 1, recordsPerPage: 10, totalRecords: 1, onPageChange() {}, recordsPerPageOptions: [10], onRecordsPerPageChange() {}, fetching: false, noRecordsText: 'Empty',
    })));
    const columnsTrigger = container.querySelector('.task-columns-trigger');
    await event(columnsTrigger, 'click');
    const columnsMenu = document.querySelector('.task-table-layout-menu');
    check(columnsMenu && !container.querySelector('.task-table').contains(columnsMenu), 'Column settings open outside the task listing');
    const pin = [...columnsMenu.querySelectorAll('label')].find(label => label.textContent.includes('Pin task column'))?.querySelector('input');
    await event(pin, 'click');
    await event(columnsTrigger, 'click');
    check(container.querySelector('.task-table').dataset.pin === 'true', 'Pinned task column setting applies to the shared table');
    await event(container.querySelector('button[aria-label="Resize hour column"]'), 'keydown', { key: 'ArrowRight' });
    check(JSON.parse(localStorage.getItem(`taskorbit:table-layout:${layoutAccount}:regression-list`)).widths.hour === 150 && !localStorage.getItem(`taskorbit:table-layout:other-account:regression-list`), 'Keyboard resize persists without sharing another account’s layout');
    await event(container.querySelector('button[aria-label="Quick preview Preview work"]'), 'click');
    check(document.querySelector('.task-table-preview-panel')?.textContent.includes('Preview work'), 'Quick preview opens for a task row');
    check(document.querySelector('.task-table-preview-panel a[href="/tasks/edit/8"]'), 'Quick preview links to the full editor');
    await event(document.querySelector('button[aria-label="Close task preview"]'), 'click');
    await event(container.querySelector('button[aria-label="Rename Preview work"]'), 'click');
    const renameInput = container.querySelector('input[aria-label="Rename Preview work"]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(renameInput, 'Reviewed work'); renameInput.dispatchEvent(new Event('input', { bubbles: true })); });
    await event(container.querySelector('.task-table-inline-rename'), 'submit');
    check(inlineRename?.id === 8 && inlineRename.name === 'Reviewed work' && inlineRename.expectedName === 'Preview work', 'Inline rename sends the expected name for conflict detection');
    localStorage.removeItem(`taskorbit:table-layout:${layoutAccount}:regression-assignee-pin`);
    await render(React.createElement(MemoryRouter, null, React.createElement(TaskTable, {
        layoutKey: 'regression-assignee-pin', records: [{ id: 8, task_name: 'Team work', assignee_id: 7 }], selectedRecords: [], onSelectedRecordsChange() {},
        columns: [{ accessor: 'task_name', title: 'Task', render: record => record.task_name }, { accessor: 'assignee_id', title: 'Assignee', render: () => 'Alex' }],
        sortStatus: { columnAccessor: 'task_name', direction: 'asc' }, onSortStatusChange() {},
        page: 1, recordsPerPage: 10, totalRecords: 1, onPageChange() {}, recordsPerPageOptions: [10], onRecordsPerPageChange() {}, fetching: false, noRecordsText: 'Empty',
    })));
    await event(container.querySelector('.task-columns-trigger'), 'click');
    const pinAssignee = [...document.querySelectorAll('.task-table-layout-menu label')].find(label => label.textContent.includes('Pin assignee column'))?.querySelector('input');
    await event(pinAssignee, 'click');
    await event(container.querySelector('.task-columns-trigger'), 'click');
    check(container.querySelector('.task-table').dataset.pinAssignee === 'true' && container.querySelector('td.task-assignee-cell'), 'Assignee pin follows the task column and persists in table layout');

    let crossPageSelection = [];
    const matching = [8, 9].map(id => ({ id, task_name: `Task ${id}` }));
    function CrossPageTable() {
        const [selected, setSelected] = React.useState([]);
        return React.createElement(TaskTable, {
            records: matching.slice(0, 1), allMatchingRecords: matching, selectedRecords: selected,
            onSelectedRecordsChange: value => { crossPageSelection = value; setSelected(value); },
            columns: [{ accessor: 'task_name', title: 'Task', render: record => record.task_name }],
            sortStatus: { columnAccessor: 'task_name', direction: 'asc' }, onSortStatusChange() {},
            page: 1, recordsPerPage: 1, totalRecords: 2, onPageChange() {}, recordsPerPageOptions: [1], onRecordsPerPageChange() {}, fetching: false, noRecordsText: 'Empty',
        });
    }
    await render(React.createElement(MemoryRouter, null, React.createElement(CrossPageTable)));
    await event(container.querySelector('input[aria-label="Select tasks on this page"]'), 'click');
    check(container.querySelector('.task-table-selection-scope')?.textContent.includes('1 selected on this page'), 'Selection scope distinguishes the current page from all matching tasks');
    await event([...container.querySelectorAll('.task-table-selection-scope button')][0], 'click');
    check(crossPageSelection.map(record => record.id).join(',') === '8,9', 'Select all matching tasks includes records from later pages');

    await render(React.createElement(SelectField, { className: 'form-select w-full', value: 'keep', onChange() {} }, React.createElement('option', { value: 'keep' }, 'Keep tasks'), React.createElement('option', { value: 'disabled', disabled: true }, 'Unavailable')));
    check(!container.querySelector('.workspace-select').classList.contains('form-select'), 'Native select border class is not applied to the custom wrapper');
    check(container.querySelectorAll('.workspace-select__control').length === 1, 'Custom dropdown has a single control surface');

    function SidebarFixture() {
        const [compact, setCompact] = React.useState(false);
        return React.createElement(Sidebar, { compact, onToggleCompact: () => setCompact(value => !value) });
    }
    await render(React.createElement(MemoryRouter, { initialEntries: ['/tasklist'] }, React.createElement(SidebarFixture)));
    check(!container.querySelector('.orbit-workspace-subnav'), 'Workspace submenu stays closed by default');
    check(Boolean(container.querySelector('a[href="/workspaces"]')) && Boolean(container.querySelector('a[href="/workspaces?section=members"]')), 'Workspace and Team Settings have direct navigation');
    check(container.querySelector('.orbit-nav-items a[href="/tasklist"]').getAttribute('aria-current') === 'page', 'Task navigation active state preserved');
    await event(container.querySelector('[aria-label="Shortcuts"]'), 'click');
    check(Boolean(document.querySelector('.orbit-shortcuts a[href="/calendar"]')), 'Sidebar shortcut menu preserves calendar access');
    await event(container.querySelector('button[aria-label="Shortcuts"]'), 'click');
    await event(container.querySelector('.orbit-nav-group h2 button'), 'click');
    check(container.querySelector('.orbit-nav-items').hidden && localStorage.getItem('sidebar-sections').includes('work'), 'Collapsible group preference persists');
    await event(container.querySelector('[aria-label="Collapse sidebar"]'), 'click');
    check(container.querySelector('.orbit-sidebar').dataset.compact === 'true', 'Sidebar collapse is a real controlled action');
    await event(container.querySelector('[aria-label="Expand sidebar"]'), 'click');
    check(container.querySelector('.orbit-sidebar').dataset.compact === 'false', 'Sidebar expands again');
    const profile = [...container.querySelectorAll('.orbit-nav-link')].find(node => node.textContent === 'Profile');
    await event(profile, 'click', { button: 0 });
    check(profile.getAttribute('href') === '/tasklist?panel=profile' && profile.getAttribute('aria-current') === 'page', 'Profile keeps its contextual drawer route and active state');

    let resolveSettings;
    getHandler = path => path.startsWith('task-resources') ? Promise.resolve({ success: true, data: { fields: [], templates: [], tasks: [], can_manage: true } }) : new Promise(resolve => { resolveSettings = resolve; });
    let closed = false;
    await render(React.createElement(CreateTask, { onClose: () => { closed = true; } }));
    await select('create-schedule-mode', 'Manual scheduling');
    await act(async () => resolveSettings({ setting_filled: true }));
    check(Boolean(container.querySelector('.task-create-advanced .task-inline-tools')) && !container.querySelector('.task-create-advanced').closest('details'), 'Personal Create shows advanced tools without a collapsed outer section');
    check(Boolean(document.getElementById('create-start-time')), 'Late settings response cannot force a selected manual mode back to automatic');
    for (const [id, value] of Object.entries({ 'create-name': 'Manual QA', 'create-hours': '1', 'create-start-date': '2030-01-08', 'create-end-date': '2030-01-08', 'create-start-time': '21:10', 'create-end-time': '22:10' })) await input(id, value);
    posts.length = 0;
    await event(container.querySelector('form'), 'submit');
    check(posts.length === 1 && posts[0][0] === 'task' && posts[0][1].schedule_mode === 'manual', 'Create posts explicit manual mode and no schedule preview: ' + JSON.stringify({posts, errors: [...container.querySelectorAll('.drawer-error')].map(node => node.textContent)}));
    check(posts[0][1].start_time === '21:10' && posts[0][1].end_time === '22:10' && closed, 'Create preserves chosen times and completes');

    const fixture = { editdata: { id: 1, user_id: 7, task_name: 'Edit QA', hour: 1, start_date: '2030-01-08', end_date: '2030-01-08', start_time: '09:00:00', end_time: '10:00:00', status: 1 }, segments: [], total_allocated_minutes: 60 };
    getHandler = async () => fixture;
    const editor = key => React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { key, initialEntries: ['/tasks/edit/1'] }, React.createElement(Routes, null,
        React.createElement(Route, { path: '/tasks/edit/:id', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/tasklist', element: React.createElement('p', null, 'Saved') })))));
    await render(editor('manual'));
    await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Pending · Complete task')), 'click');
    check(posts.some(([path, data]) => path === 'task/1/completion' && data.completed === true) && container.textContent.includes('Completed · Reopen task'), 'Edit task can mark progress complete');
    await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Completed · Reopen task')), 'click');
    check(posts.some(([path, data]) => path === 'task/1/completion' && data.completed === false), 'Edit task can reopen completed work');
    await input('hours', '2');
    check(!document.getElementById('endTime').disabled, 'Manual duration change leaves end time editable');
    await input('startTime', '21:00');
    await input('endTime', '23:00');
    posts.length = 0; popups.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts.length === 1 && posts[0][0] === 'task/1/update', 'Manual edit skips automatic schedule-preview API');
    check(posts[0][1].auto_schedule === false && posts[0][1].schedule_mode === 'manual' && posts[0][1].schedule_changed === true, 'Manual edit passes changes without enabling automatic scheduling');
    check(posts[0][1].end_time === '23:00' && popups.length === 0, 'Manual edit does not show No schedule available');

    await render(editor('automatic'));
    await select('edit-schedule-mode', 'Automatic scheduling');
    check(document.getElementById('endTime').disabled, 'Automatic end time remains calculated');
    postHandler = async () => ({ success: false, message: 'Active working-time settings are required for automatic scheduling.' });
    posts.length = 0; popups.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts[0][0] === 'task/1/schedule-preview' && posts[0][1].auto_schedule === true, 'Automatic edit retains the preview API');
    check(popups.some(popup => popup.title === 'No schedule available'), 'Automatic availability feedback is unchanged');

    // jsdom has no layout. Give the time grid a height so FullCalendar renders break blocks.
    const offsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        ...offsetHeight,
        get() { return this.classList.contains('fc-timegrid-slots') ? 960 : offsetHeight.get.call(this); },
    });
    const today = toYmd(new Date());
    getHandler = async url => url === 'getTask/7' ? {
        data: [{ id: 42, task_name: 'Calendar task', segments: [{ id: 1, segment_date: today, start_time: '14:00:00', end_time: '15:00:00' }] }],
    } : { success: true, data: {
        status: 1, working_days: '1,2,3,4,5,6,7', start_work_time: '09:00:00', end_work_time: '17:00:00',
        start_break_time: '13:00:00', end_break_time: '14:00:00', holidays: [{ holiday_date: today }],
    } };
    await render(React.createElement(MemoryRouter, { initialEntries: ['/calendar'] }, React.createElement(Routes, null,
        React.createElement(Route, { path: '/calendar', element: React.createElement(Calendar) }),
        React.createElement(Route, { path: '/tasks/edit/42', element: React.createElement('p', null, 'Editing calendar task 42') }),
        React.createElement(Route, { path: '/tasks/edit/:id', element: React.createElement('p', null, 'Unexpected task editor') }))));
    check(container.querySelector('.fc-timeGridWeek-view') && !container.querySelector('.calendar-person,[aria-label="Calendar assignee"]'), 'Sidebar calendar starts in Week view without assignee controls');
    await event(container.querySelector('.calendar-break.fc-bg-event'), 'click');
    check(container.querySelector('.task-calendar'), 'Clicking the shaded break keeps the calendar open');
    await event(container.querySelector('.calendar-holiday.fc-bg-event'), 'click');
    check(container.querySelector('.task-calendar'), 'Clicking the shaded holiday keeps the calendar open');
    const taskEvent = [...container.querySelectorAll('.fc-timegrid-event')].find(node => node.textContent.includes('Calendar task'));
    await event(taskEvent, 'click');
    check(container.textContent === 'Editing calendar task 42', 'Clicking a scheduled task opens its correct editor');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);

    await verifyTeamSettings();
    getHandler = async url => url.includes('/members/') ? { success: true, data: { resolved_timezone: url.includes('/members/5/') ? 'Asia/Karachi' : 'America/New_York' } } : { success: true, data: [] };
    let openedMembers = false;
    const teamFixture = { id: 3, name: 'Design', can_manage: true, members: [] };
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async () => true, create: async () => 1, onManageMembers: () => { openedMembers = true; } })));
    check(container.textContent.includes('Add people to this team first'), 'Empty team explains why assignees are unavailable');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Manage team members'), 'click');
    check(openedMembers, 'Empty team provides a direct route to member management');
    teamFixture.members = [{ id: 4, first_name: 'Alex', last_name: 'Medy', email: 'alex@example.test' }, { id: 5, first_name: 'Sam', last_name: 'Lee', email: 'sam@example.test' }];
    let assignment;
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async () => true, create: async (path, data) => { assignment = { path, data }; return 22; }, onManageMembers: () => {} })));
    await event(container.querySelector('.list-tools-add button'), 'click');
    check(Boolean(document.querySelector('.team-create-panel .task-create-advanced .task-inline-tools')) && !document.querySelector('.team-create-panel .task-create-advanced').closest('details'), 'Team Create exposes the same advanced tools directly');
    await input('team-task-assignee', 'alex@example.test');
    await select('team-task-assignee', 'Alex Medy');
    check(document.body.textContent.includes('Alex Medy') && !document.querySelector('.team-create-form select'), 'Team assignee is available in the themed selector');
    check(document.body.textContent.includes('Dates and times use America/New_York'), 'Task creation displays the selected member timezone');
    await select('team-task-assignee', 'Sam Lee');
    check(document.body.textContent.includes('Dates and times use Asia/Karachi'), 'Changing assignee refreshes the timezone');
    await select('team-task-assignee', 'Alex Medy');
    for (const [name, value] of [['task_name', 'Assigned work'], ['duration_hours', '1.5'], ['start_date', '2030-01-07'], ['end_date', '2030-01-07']]) {
        const field = document.querySelector(`.team-create-form [name="${name}"]`);
        await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, value); field.dispatchEvent(new Event('input', { bubbles: true })); });
    }
    await event(document.querySelector('.team-create-form'), 'submit');
    check(assignment.data.assignee_id === 4 && assignment.data.schedule_mode === 'automatic' && assignment.data.estimated_minutes === 90 && assignment.data.expected_timezone === 'America/New_York' && !('duration_hours' in assignment.data), 'Team hours and the displayed assignee timezone are submitted together');
    const failedMessage = 'Saturday is not a working day. Choose a working date or extend the end date.';
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async () => true, creationError: failedMessage, create: async () => null, onManageMembers: () => {} })));
    await event(container.querySelector('.list-tools-add button'), 'click');
    await select('team-task-assignee', 'Alex Medy');
    document.querySelector('.team-create-form [name="duration_hours"]').value = '1';
    await event(document.querySelector('.team-create-form'), 'submit');
    check(document.querySelector('.drawer-form-footer [role="alert"]')?.textContent === failedMessage, 'Scheduling rejection is visible inside the drawer beside the create action');
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: { ...teamFixture, can_manage: false, self_member_id: 4 }, busy: false, save: async () => true, create: async () => 22, onManageMembers: () => {} })));
    await event(container.querySelector('.list-tools-add button'), 'click');
    check(Boolean(document.querySelector('.team-create-panel')) && document.body.textContent.includes('Alex Medy'), 'A team member can create a task for themselves in the drawer');
    getHandler = async () => ({ success: true, fields: [{ id: 9, name: 'Risk', type: 'text' }], data: [{ id: 42, task_name: 'Design review', assignee_id: 4, estimated_minutes: 60, completed_at: null, custom_values: { 9: 'High' }, timezone: 'America/New_York', segments: [{ segment_date: '2031-11-02', start_time: '11:30', end_time: '12:00', display_start_date: '2031-11-02', display_start_time: '01:30', display_end_date: '2031-11-02', display_end_time: '02:00', display_start_offset: '-05:00', display_end_offset: '-05:00' }] }] });
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async () => true, create: async () => 22, onManageMembers: () => {} })));
    check(Boolean(container.querySelector('.team-task-link')) && container.textContent.includes('Design review'), 'Team tasks appear in a list row');
    check(container.textContent.includes('Risk') && container.textContent.includes('High'), 'Team task listing shows authorized custom field columns');
    const originalTeamFire = require('sweetalert2').default.fire;
    check(container.textContent.includes('01:30') && container.textContent.includes('America/New_York') && container.textContent.includes('UTC-05:00'), 'Team listing displays source timezone schedule and UTC offset');
    const teamDialogs = [];
    require('sweetalert2').default.fire = async options => { teamDialogs.push(options); return { isConfirmed: true }; };
    const zonedPreviewSegment = { segment_date: '2030-11-03', start_time: '10:00', end_time: '11:00', display_start_date: '2030-11-03', display_start_time: '01:00', display_end_time: '01:00', display_start_offset: '-04:00', display_end_offset: '-05:00' };
    postHandler = async url => url.endsWith('/delete-reflow-preview') ? { success: true, data: { expected_hash: 'c'.repeat(64), moved: [{ task_name: 'Design review', before: [zonedPreviewSegment], after: [zonedPreviewSegment] }] } } : { success: true };
    let teamDelete;
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async (path, data) => { teamDelete = [path, data]; return true; }, create: async () => 22, onManageMembers: () => {} })));
    posts.length = 0;
    await event(container.querySelector('[aria-label="Move Design review to recycle bin"]'), 'click');
    check(posts[0][0].endsWith('/delete-reflow-preview') && teamDelete[0].endsWith('/delete-reflow') && teamDelete[1].expected_hash === 'c'.repeat(64), 'Team deletion previews reflow before guarded commit');
    check(teamDialogs[1].text.includes('01:00–01:00 (UTC-04:00 → UTC-05:00)') && !teamDialogs[1].text.includes('10:00–11:00'), 'Reflow preview shows source timezone and DST offsets');
    getHandler = async url => url.endsWith('/trash') ? { success: true, data: [{ id: 43, task_name: 'Deleted work', assignee_id: 4, deleted_at: '2030-01-07' }] } : { success: true, data: [] };
    postHandler = async url => url.endsWith('/restore-reflow-preview') ? { success: true, data: { expected_hash: 'd'.repeat(64), moved: [] } } : { success: true };
    await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Team recycle bin')), 'click');
    check(Boolean(container.querySelector('[aria-label="Search deleted team tasks"]') && container.querySelector('[aria-label="Sort deleted team tasks"]')), 'Team recycle bin provides themed search and sorting');
    check(Boolean(container.querySelector('.team-trash .task-table')), 'Team recycle bin reuses the themed task table');
    posts.length = 0; teamDelete = undefined;
    await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Restore')), 'click');
    check(posts[0][0].endsWith('/restore-reflow-preview') && teamDelete[0].endsWith('/restore-reflow') && teamDelete[1].expected_hash === 'd'.repeat(64), 'Team restore previews reflow before guarded commit');
    await event(container.querySelector('[aria-label="Select Deleted work #43"]'), 'click');
    check(container.textContent.includes('Review restore'), 'Team recycle selection exposes bulk restore preview');
    require('sweetalert2').default.fire = originalTeamFire;
    getHandler = async () => ({ success: true, data: [{ id: 42, task_name: 'Design review', assignee_id: 4, estimated_minutes: 60, completed_at: null, segments: [] }] });
    await render(React.createElement(MemoryRouter, null, React.createElement(TeamTasks, { workspace: 9, team: teamFixture, busy: false, save: async () => true, create: async () => 22, onManageMembers: () => {} })));
    await event(container.querySelector('tr[data-task-id="42"]'), 'contextmenu', { clientX: 30, clientY: 60 });
    check(document.querySelector('[role="menu"]')?.textContent.includes('Edit task') && document.querySelector('[role="menu"]')?.textContent.includes('Move to recycle bin'), 'Team row menu exposes real task actions');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'ArrowDown' });
    check(document.activeElement.textContent === 'Complete task', 'Arrow keys move through context menu actions');
    await event(document.body, 'pointerdown');
    check(!document.querySelector('[role="menu"]'), 'Clicking outside dismisses the context menu');
    await event(container.querySelector('.team-tasks-heading'), 'contextmenu', { clientX: 30, clientY: 60 });
    check(document.querySelector('[role="menu"]')?.textContent.includes('New team task'), 'Team page menu provides contextual team creation');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    await event(container.querySelector('.list-tools [aria-label="Clear grouping"]'), 'click');
    check(!container.querySelector('tr.task-table-group') && container.querySelector('.task-table-scroll .task-group-add'), 'Clearing team grouping keeps one flat task list with Add task');
    await event(container.querySelector('.list-tools [aria-label="Group"]'), 'click');
    await event([...container.querySelectorAll('.list-group-options button')].find(button => button.textContent.includes('Priority')), 'click');
    check(Boolean(container.querySelector('tr.task-table-group')), 'Grouping by priority restores task sections');
    const teamSearch = container.querySelector('[aria-label="Search team tasks"]');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(teamSearch, 'not found'); teamSearch.dispatchEvent(new Event('input', { bubbles: true })); });
    check(container.textContent.includes('No tasks match these filters.'), 'Team task search filters the list');
    let teamScheduleHash = 'a'.repeat(64);
    let teamScheduleMode = 'manual';
    let teamSavedTimezone = ''; let teamCurrentTimezone = '';
    getHandler = async url => url === 'workspaces/9/teams/3/tasks/42/edit' ? { ...fixture, editdata: { ...fixture.editdata, id: 42, user_id: 4, task_name: 'Team work' }, schedule_window: { window_start_date: '2030-01-07', window_end_date: '2030-01-09', schedule_mode: teamScheduleMode }, saved_timezone: teamSavedTimezone, schedule_timezone: teamCurrentTimezone, schedule_hash: teamScheduleHash, self_member_id: 4, team_members: [{ id: 4, first_name: 'Alex', last_name: 'Medy' }, { id: 5, first_name: 'Sam', last_name: 'Lee' }] } : {};
    postHandler = async () => ({ success: true, message: 'Saved' });
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { initialEntries: ['/workspaces/9/teams/3/tasks/42/edit'] }, React.createElement(Routes, null, React.createElement(Route, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/workspaces', element: React.createElement('p', null, 'Team list') }))))));
    check(container.textContent.includes('Team scheduling checks availability') && !document.getElementById('hours').disabled, 'Team edit allows schedule changes with conflict checks');
    check(document.getElementById('startDate').value === '2030-01-07' && document.getElementById('endDate').value === '2030-01-09', 'Team editor preserves the allowed date window');
    postHandler = async () => ({ success: false, message: 'Schedule conflict' });
    posts.length = 0; toasts.length = 0;
    await select('team-edit-assignee', 'Sam Lee');
    check(posts[0][0] === 'workspaces/9/teams/3/tasks/42/reassign' && posts[0][1].expected_assignee_id === 4 && posts[0][1].assignee_id === 5 && container.textContent.includes('Alex Medy') && toasts.some(item => item[0] === 'danger'), 'Failed automatic reassignment restores the previous member and shows an error');
    postHandler = async () => ({ success: true, message: 'Saved' });
    posts.length = 0; toasts.length = 0;
    teamScheduleHash = 'b'.repeat(64);
    await select('team-edit-assignee', 'Sam Lee');
    check(posts.length === 1 && posts[0][1].assignee_id === 5 && container.textContent.includes('Sam Lee') && toasts.some(item => item[0] === 'success') && !container.textContent.includes('Save assignee'), 'Changing assignee saves immediately and shows a success alert');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Assign to me'), 'click');
    check(posts[1][1].assignee_id === 4 && posts[1][1].expected_assignee_id === 5, 'Assign to me uses authenticated team membership and saves immediately');
    await input('hours', '2');
    await input('endTime', '11:00');

    postHandler = async () => ({ success: false, message: 'Preview stopped for test' });
    posts.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts[0][0].endsWith('/schedule-preview') && posts[0][1].schedule.expected_hash === teamScheduleHash, 'Reassignment refreshes the schedule token before preview');
    postHandler = async () => ({ success: true, message: 'Saved' });
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { initialEntries: ['/workspaces/9/teams/3/tasks/42/edit'] }, React.createElement(Routes, null, React.createElement(Route, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/workspaces', element: React.createElement('p', null, 'Team list') }))))));
    await input('name', 'Updated team work');
    posts.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts[0][0] === 'workspaces/9/teams/3/tasks/42/update' && posts[0][1].task_name === 'Updated team work' && !('hour' in posts[0][1]), 'Team edit saves only scoped task details');
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { initialEntries: ['/workspaces/9/teams/3/tasks/42/edit'] }, React.createElement(Routes, null, React.createElement(Route, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/workspaces', element: React.createElement('p', null, 'Team list') }))))));
    await input('hours', '2');
    await input('endTime', '11:00');
    const manualStart = document.getElementById('startTime');
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(manualStart, '09:30');
        manualStart.dispatchEvent(new Event('input', { bubbles: true }));
    });
    postHandler = async url => url.endsWith('/schedule-preview') ? { success: true, segments: [{ segment_date: '2030-01-07', start_time: '09:00', end_time: '11:00' }] } : { success: true, message: 'Saved' };
    const originalFire = require('sweetalert2').default.fire;
    require('sweetalert2').default.fire = async () => ({ isConfirmed: false });
    posts.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts.length === 1 && posts[0][0].endsWith('/schedule-preview'), 'Cancelling a team schedule preview does not save');
    check(posts[0][1].schedule.start_time === '09:30', 'Manual native time input is reflected in the preview without a change event');
    require('sweetalert2').default.fire = async () => ({ isConfirmed: true });
    posts.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts.length === 2 && posts[1][0].endsWith('/update') && posts[1][1].schedule.estimated_minutes === 120 && posts[1][1].schedule.expected_hash === teamScheduleHash, 'Confirmed team schedule sends duration and refreshed concurrency token');
    require('sweetalert2').default.fire = originalFire;
    teamScheduleMode = 'automatic';
    postHandler = async () => ({ success: true, message: 'Saved' });
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { initialEntries: ['/workspaces/9/teams/3/tasks/42/edit'] }, React.createElement(Routes, null, React.createElement(Route, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/workspaces', element: React.createElement('p', null, 'Team list') }))))));
    await input('name', 'Metadata only');
    posts.length = 0;
    await event(container.querySelector('.task-editor-footer .btn-primary'), 'click');
    check(posts.length === 1 && posts[0][0].endsWith('/update') && !posts[0][1].schedule, 'Editing metadata on an automatic task does not reschedule it');
    teamScheduleMode = 'manual'; teamSavedTimezone = 'America/New_York'; teamCurrentTimezone = 'Asia/Karachi';
    await render(React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { initialEntries: ['/workspaces/9/teams/3/tasks/42/edit'] }, React.createElement(Routes, null, React.createElement(Route, { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/workspaces', element: React.createElement('p', null, 'Team list') }))))));
    check(container.textContent.includes('The saved schedule uses America/New_York') && document.getElementById('startDate').value === '' && document.getElementById('endDate').value === '' && document.getElementById('startTime').value === '' && document.getElementById('endTime').value === '', 'Timezone changes do not prefill old wall-clock dates or times as current values');
    getHandler = async () => ({ success: true, data: { settings: { working_days: [1, 2, 3, 4, 5], start_work_time: '09:00', end_work_time: '18:00' }, sources: { working_days: 'workspace', start_work_time: 'team' } } });
    let savedHours;
    await render(React.createElement(WeeklyHours, { title: 'Team hours', path: 'schedule/test', canManage: true, busy: false, save: async (path, payload) => { savedHours = payload; return true; } }));
    check(container.textContent.includes('Where these settings come from') && container.textContent.includes('Workspace') && container.textContent.includes('Team'), 'Working hours show server-provided inheritance sources');
    await event(container.querySelector('.weekly-switch'), 'click');
    const fridayEnd = container.querySelectorAll('.weekly-day')[4].querySelectorAll('input[type=time]')[1];
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(fridayEnd, '14:00'); fridayEnd.dispatchEvent(new Event('input', { bubbles: true })); fridayEnd.dispatchEvent(new Event('change', { bubbles: true })); });
    await event(container.querySelector('.weekly-panel form'), 'submit');
    check(savedHours.settings.weekly_hours[4].end === '14:00' && savedHours.settings.weekly_hours[0].end === '18:00', 'Weekly editor saves Friday hours independently');
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Add exception'), 'click');
    const exceptionDate = container.querySelector('.weekly-exception .orbit-date-field input');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(exceptionDate, '2030-03-01'); exceptionDate.dispatchEvent(new Event('input', { bubbles: true })); exceptionDate.dispatchEvent(new Event('change', { bubbles: true })); });
    await event(container.querySelector('.weekly-panel form'), 'submit');
    check(savedHours.settings.unavailable_periods[0].date === '2030-03-01' && savedHours.settings.unavailable_periods[0].start === null, 'Full-day member exception is saved');
    await select('weekly-timezone', 'America/New York');
    await event(container.querySelector('.weekly-panel form'), 'submit');
    check(savedHours.settings.timezone === 'America/New_York', 'Individual working hours save a timezone override');
    getHandler = async () => ({ success: true, data: { settings: { timezone: 'America/New_York' }, effective: { settings: { timezone: 'America/New_York', working_days: [1], start_work_time: '09:00', end_work_time: '17:00' } }, resolved_timezone: 'America/New_York' } });
    await render(React.createElement(WeeklyHours, { title: 'Member hours', path: 'schedule/member', canManage: true, busy: false, save: async (path, payload) => { savedHours = payload; return true; } }));
    await select('weekly-timezone', 'Use inherited timezone');
    await event(container.querySelector('.weekly-panel form'), 'submit');
    check(!('timezone' in savedHours.settings), 'Individual timezone override can be cleared to inherit');
    getHandler = async () => ({ success: true, data: { settings: { working_days: [1, 2, 3, 4, 5], start_work_time: '09:00', end_work_time: '18:00' } } });
    await render(React.createElement(WeeklyHours, { title: 'Department hours', path: 'schedule/department', policySettings: true, canManage: true, busy: false, save: async (path, payload) => { savedHours = payload; return true; } }));
    await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Add exception'), 'click');
    const departmentDate = container.querySelector('.weekly-exception .orbit-date-field input');
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(departmentDate, '2030-03-04'); departmentDate.dispatchEvent(new Event('input', { bubbles: true })); departmentDate.dispatchEvent(new Event('change', { bubbles: true })); });
    await event(container.querySelector('.weekly-panel form'), 'submit');
    check(savedHours.settings.unavailable_periods[0].date === '2030-03-04' && container.textContent.includes('add to inherited unavailable periods'), 'Shared policy exceptions can be added and saved');
    getHandler = async () => ({ success: true, data: { settings: {}, effective: { settings: { working_days: [1], start_work_time: '09:00', end_work_time: '17:00' }, unavailable_period_sources: [{ date: '2030-03-04', start: '10:00', end: '11:00', sources: ['workspace', 'team'] }] } } });
    await render(React.createElement(WeeklyHours, { title: 'Team hours', path: 'schedule/team', policySettings: true, canManage: true, busy: false, save: async () => true }));
    check(container.textContent.includes('1 saved effective exception') && container.textContent.includes('workspace + team') && container.textContent.includes('10:00–11:00'), 'Effective exception sources are visible');

    getHandler = async () => ({ success: true, data: { settings: { timezone: 'Asia/Karachi' }, effective: { settings: { weekly_hours: Array.from({ length: 7 }, (_, index) => ({ day: index + 1, start: index < 5 ? '09:00' : null, end: index < 5 ? '18:00' : null, break_start: null, break_end: null })) } } } });
    await render(React.createElement(WeeklyHours, { title: 'My working hours', path: 'schedule/self', canManage: false, busy: false, save: async () => { throw new Error('Read-only schedule must not save'); } }));
    const selfDays = container.querySelectorAll('.weekly-day');
    check(selfDays[4].querySelector('button').getAttribute('aria-checked') === 'true' && selfDays[5].querySelector('button').getAttribute('aria-checked') === 'false' && selfDays[5].textContent.includes('Unavailable'), 'Member schedule shows effective Friday availability and Saturday off');
    check([...container.querySelectorAll('.weekly-day button, .weekly-day input')].every(control => control.disabled) && !container.querySelector('.weekly-actions') && container.textContent.includes('individual overrides'), 'Member effective schedule stays read-only with clear override guidance');

    let hoursRefreshes = 0;
    getHandler = async () => { hoursRefreshes++; return { success: true, data: { settings: {}, effective: { settings: { working_days: [1, 2, 3, 4, 5, 6], start_work_time: '09:00', end_work_time: '18:00' } } } }; };
    await act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); });
    check(hoursRefreshes === 0, 'Tab focus does not poll or refetch member hours');
    await act(async () => { window.dispatchEvent(new Event('taskorbit:data-changed')); });
    check(hoursRefreshes === 1 && container.querySelectorAll('.weekly-day')[5].querySelector('button').getAttribute('aria-checked') === 'true', 'Socket invalidation updates member Saturday availability without navigating away');
    await render(React.createElement(WeeklyHours, { title: 'Team hours', path: 'schedule/editable', canManage: true, busy: false, save: async () => true }));
    await event(container.querySelector('.weekly-panel form'), 'click');
    const beforeEditableEvent = hoursRefreshes;
    await act(async () => { window.dispatchEvent(new Event('taskorbit:data-changed')); });
    check(hoursRefreshes === beforeEditableEvent, 'Socket updates do not overwrite a manager schedule editor');
    await render(React.createElement('div'));
    await act(async () => { window.dispatchEvent(new Event('taskorbit:data-changed')); });
    check(hoursRefreshes === beforeEditableEvent, 'Unmounted member schedule removes its realtime listener');

    // Phase 3 components use real React controls with in-memory API fixtures.
    {
        const { WorkflowPanel, WorkflowSettings, QAQueue } = require(source('components/TaskWorkflow.tsx'));
        const { default: Notifications, NotificationPreferences, NotificationBell } = require(source('pages/Notifications.tsx'));
        let workflow = { enabled: true, task_id: 42, task_name: 'Review implementation', assignee_id: 4, assignee: { id: 4, first_name: 'Alex', last_name: 'Medy' }, state: 'in_review', version: 7, definition: { states: { in_review: 'In review', rejected: 'Changes requested' } }, definition_version: 1, can_edit: false, can_assign_review: false, reviewers: [], review: { id: 9, round: 1, status: 'in_progress' }, allowed_transitions: ['rejected', 'approved'], history: [{ id: 1, action: 'workflow_transitioned', details: JSON.stringify({ before: 'ready', after: 'in_review', feedback: 'Please review this fix.' }), created_at: '2030-01-07T09:00:00+05:00', first_name: 'Alex', last_name: 'Medy' }] };
        getHandler = async () => ({ success: true, data: workflow });
        await render(React.createElement(MemoryRouter, null, React.createElement(WorkflowPanel, { workspace: 9, team: 3, task: 42 })));
        check(container.textContent.includes('Evidence files'), 'QA workflow exposes its authorized read-only evidence files');
        check(container.textContent.includes('Alex Medy') && container.textContent.includes('Please review this fix.'), 'Workflow panel shows the real developer and actor feedback');
        const reject = [...container.querySelectorAll('button')].find(button => button.textContent.includes('Request changes'));
        check(reject.disabled, 'Review rejection requires feedback before submission');
        const feedback = container.querySelector('textarea');
        await act(async () => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(feedback, 'Add regression coverage.'); feedback.dispatchEvent(new Event('input', { bubbles: true })); });
        posts.length = 0;
        postHandler = async (url, body) => { workflow = { ...workflow, state: body.state, version: 8, allowed_transitions: [] }; return { success: true, data: workflow }; };
        await event(reject, 'click');
        check(posts[0][0] === 'workspaces/9/teams/3/tasks/42/workflow' && posts[0][1].expected_version === 7 && posts[0][1].feedback === 'Add regression coverage.', 'Workflow action submits its scoped path, feedback and expected version');
        check(container.textContent.includes('Workflow updated.') && !container.querySelector('.qa-action-buttons'), 'Successful transition refreshes allowed actions from the server');
        workflow = { ...workflow, state: 'in_review', version: 8, allowed_transitions: ['approved'] };
        await render(React.createElement(MemoryRouter, null, React.createElement(WorkflowPanel, { workspace: 9, team: 3, task: 42 })));
        postHandler = async () => ({ success: false, message: 'This task changed. Reload before changing its workflow.' });
        await event([...container.querySelectorAll('button')].find(button => button.textContent.includes('Approve review')), 'click');
        check(container.textContent.includes('This task changed.') && container.textContent.includes('Reload latest'), 'Stale workflow actions show a reloadable error instead of optimistic success');

        workflow = { ...workflow, can_assign_review: true, reviewer: null, reviewers: [{ id: 9, first_name: 'Sam', last_name: 'Lee' }] };
        getHandler = async () => ({ success: true, data: workflow });
        await render(React.createElement(MemoryRouter, null, React.createElement(WorkflowPanel, { workspace: 9, team: 3, task: 42 })));
        await event(container.querySelector('input[aria-label="QA reviewer"]'), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
        await event([...document.querySelectorAll('[role="option"]')].find(option => option.textContent === 'Sam Lee'), 'click');
        posts.length = 0;
        postHandler = async () => ({ success: true, data: { ...workflow, reviewer: { id: 9, first_name: 'Sam', last_name: 'Lee' }, version: 9 } });
        await event(container.querySelector('.qa-review-assignment'), 'submit');
        check(posts[0][0] === 'workspaces/9/qa/reviews/9/assign' && posts[0][1].reviewer_id === 9 && posts[0][1].expected_version === 8, 'QA reviewer assignment uses its scoped review route and version');
        check(container.querySelector('.qa-review-assignment button').disabled, 'Already assigned reviewer is not offered as a redundant save');
        let resolveOldWorkflow;
        getHandler = url => url.includes('/42/workflow') ? new Promise(resolve => { resolveOldWorkflow = resolve; }) : Promise.resolve({ success: true, data: { ...workflow, task_id: 43, task_name: 'Current task 43' } });
        await render(React.createElement(MemoryRouter, null, React.createElement(WorkflowPanel, { workspace: 9, team: 3, task: 42 })));
        await act(async () => root.render(React.createElement(MemoryRouter, null, React.createElement(WorkflowPanel, { workspace: 9, team: 3, task: 43 }))));
        await act(async () => resolveOldWorkflow({ success: true, data: { ...workflow, task_name: 'Stale task 42' } }));
        check(container.textContent.includes('Current task 43') && !container.textContent.includes('Stale task 42'), 'A delayed workflow response cannot overwrite a newer task scope');

        getHandler = async () => ({ success: true, data: { current: null, can_manage: true, qa_teams: [{ id: 5, name: 'Quality team' }] } });
        await render(React.createElement(MemoryRouter, null, React.createElement(WorkflowSettings, { workspace: 9, team: 3 })));
        const qaSelect = container.querySelector('input[aria-label="Designated QA team"]');
        await event(qaSelect, 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
        await event([...document.querySelectorAll('[role="option"]')].find(option => option.textContent === 'Quality team'), 'click');
        posts.length = 0;
        postHandler = async () => ({ success: true, data: { version: 1 } });
        await event(container.querySelector('form'), 'submit');
        check(posts[0][1].qa_team_id === 5 && posts[0][1].expected_version === 0 && posts[0][1].completion_rule === 'manual', 'Workflow settings publish a versioned QA route using themed controls');
        getHandler = async () => ({ success: true, data: { in_app: true, email: true, categories: { assignment: true, updates: true, workflow: true, deadlines: true }, reminders_active: false } });
        await render(React.createElement(NotificationPreferences, { workspace: 9 }));
        await event(container.querySelector('[role="switch"][aria-label="Email updates"]'), 'click');
        posts.length = 0;
        postHandler = async (url, body) => ({ success: true, data: { ...body, reminders_active: false } });
        await event([...container.querySelectorAll('button')].find(button => button.textContent === 'Save preferences'), 'click');
        check(posts[0][0] === 'workspaces/9/notification-preferences' && posts[0][1].email === false && !('user_id' in posts[0][1]), 'Notification preferences save only the authenticated user settings');
        check(container.textContent.includes('Timed reminders paused') && container.textContent.includes('background scheduler is offline'), 'UI does not advertise an unverified scheduler as active');
        getHandler = async () => ({ success: true, data: { items: [{ id: 19, title: 'Task assigned: Review implementation', created_at: '2030-01-07T09:00:00+05:00', read_at: null, data: { action: 'task_assigned', link: '/workspaces?section=qa&workspace=9&task=42' } }], unread_count: 1, last_page: 1 } });
        await render(React.createElement(MemoryRouter, null, React.createElement(NotificationBell)));
        await event(container.querySelector('[aria-label^="Notifications"]'), 'click');
        posts.length = 0;
        postHandler = async () => ({ success: true });
        await event(document.querySelector('[aria-label="Mark read: Task assigned: Review implementation"]'), 'click');
        check(posts[0][0] === 'notifications/19/read' && posts[0][1].read === true, 'Inbox read action calls the secured per-notification API');
        check(document.querySelector('[aria-label="Notification filter"]') && document.body.textContent.includes('Review implementation'), 'Inbox provides themed activity filters and real notification content');
        let seenRead = false;
        const observedNotices = new Map();
        global.IntersectionObserver = class {
            constructor(callback) { this.callback = callback; }
            observe(element) { observedNotices.set(element, this.callback); }
            disconnect() {}
        };
        const seenItem = { id: 20, title: 'Task assigned: Visible notification', created_at: '2030-01-07T09:00:00+05:00', data: { action: 'task_assigned', link: '/workspaces' } };
        getHandler = async () => ({ success: true, data: { items: [{ ...seenItem, read_at: seenRead ? '2030-01-07T09:01:00+05:00' : null }], unread_count: seenRead ? 0 : 1, last_page: 1 } });
        postHandler = async (url, body) => { seenRead = body.read; return { success: true }; };
        await render(React.createElement(MemoryRouter, null, React.createElement(NotificationBell)));
        posts.length = 0;
        check(posts.length === 0, 'Fetching notifications with the bell closed does not mark them read');
        await event(container.querySelector('[aria-label^="Notifications"]'), 'click');
        const viewedRow = document.querySelector('.notification-item');
        const visibility = observedNotices.get(viewedRow);
        check(Boolean(visibility), 'Dropdown observes actual notification row visibility');
        await act(async () => { visibility([{ isIntersecting: false, intersectionRatio: 0 }]); await new Promise(resolve => setTimeout(resolve, 820)); });
        check(posts.length === 0, 'Offscreen notifications remain unread');
        await act(async () => { visibility([{ isIntersecting: true, intersectionRatio: 1 }]); await new Promise(resolve => setTimeout(resolve, 1150)); });
        check(posts.some(([url, body]) => url === 'notifications/20/read' && body.read === true), 'Viewed notifications use the secured read API automatically');
        check(container.querySelector('.notification-badge') === null, 'Badge clears after the server confirms the viewed notification is read');
        await event(document.querySelector('[aria-label="Mark unread: Task assigned: Visible notification"]'), 'click');
        const readPosts = posts.length;
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 850)); });
        check(posts.length === readPosts && !seenRead, 'Manual Mark unread is preserved while the dropdown stays open');
        delete global.IntersectionObserver;
        getHandler = async () => ({ success: true, data: { data: [{ id: 42, team_id: 3, task_name: workflow.task_name, estimated_minutes: 60, state: workflow.state, first_name: 'Alex', last_name: 'Medy', workflow }], last_page: 1, total: 1 } });
        await render(React.createElement(MemoryRouter, null, React.createElement(QAQueue, { workspace: 9 })));
        await act(async () => { await new Promise(resolve => setTimeout(resolve, 240)); });
        check(container.textContent.includes('Review implementation') && container.querySelector('[aria-label="Search QA tasks"]'), 'QA queue loads real rows with search and state filters');
        check(Boolean(container.querySelector('[aria-label="Sort QA tasks"]') && container.querySelector('[aria-label="Then sort QA tasks by"]') && container.querySelector('.task-rule-filters') && container.querySelector('[aria-label="Saved task views"]')), 'QA queue exposes multi-sort, advanced filters and saved views');
        check(Boolean(container.querySelector('.qa-queue .task-table .task-table-group') && container.querySelector('[aria-label="Clear grouping"]')), 'QA queue reuses the themed task table with grouped views');
        await event(container.querySelector('[aria-label="Clear grouping"]'), 'click');
        check(!container.querySelector('.qa-queue .task-table-group') && container.querySelector('.qa-queue [aria-label="Group"]'), 'QA queue can clear workflow grouping');
        await event(container.querySelector('[aria-label="Select Review implementation #42"]'), 'click');
        check(container.textContent.includes('Review approval'), 'QA selection exposes the per-task approval review');
    }

    // Verify page-level menus using the real authenticated layout and router.
    for (const name of ['App.tsx', 'components/Layouts/Header.tsx', 'components/Layouts/Sidebar.tsx', 'components/Layouts/WorkspaceDrawer.tsx', 'components/Portals.tsx']) {
        require.cache[source(name)] = { exports: { __esModule: true, default: ({ children }) => children || null } };
    }
    const DefaultLayout = require(source('components/Layouts/DefaultLayout.tsx')).default;
    window.scrollTo = () => {};
    let copied = '';
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied = value; }, readText: async () => 'Pasted' } });
    getHandler = async () => ({ success: true, user_data: { id: 7, name: 'QA' } });
    function PageFixture() {
        const location = require('react-router-dom').useLocation();
        return React.createElement('section', { id: 'page-menu-target' }, React.createElement('output', { id: 'menu-route' }, location.pathname + location.search), React.createElement('input', { id: 'native-menu-input' }), React.createElement('a', { href: '/tasks/edit/42', id: 'task-link-menu' }, 'Task 42'), React.createElement('div', { 'data-context-task-id': '43', id: 'calendar-task-menu' }, 'Calendar task'));
    }
    const { createMemoryRouter, RouterProvider } = require('react-router-dom');
    const SiteInteractions = require(source('components/SiteInteractions.tsx')).default;
    const BlankLayout = require(source('components/Layouts/BlankLayout.tsx')).default;
    const { default: DateField, nonWorkingDate } = require(source('components/DateField.tsx'));
    const calendarPolicy = { working_days: [1, 2, 3, 4, 5], holidays: ['2030-01-09'], unavailable_periods: [{ date: '2030-01-10', start: null, end: null }, { date: '2030-01-11', start: '09:00', end: '10:00' }] };
    let selectedCalendarDate = '';
    await render(React.createElement(DateField, { id: 'calendar-regression', value: '2030-01-07', isDateDisabled: date => nonWorkingDate(calendarPolicy, date), onChange: event => { selectedCalendarDate = event.target.value; } }));
    const calendarInput = container.querySelector('input');
    const calendar = calendarInput._flatpickr;
    check(calendarInput.type === 'text' && calendar.calendarContainer.classList.contains('orbit-datepicker'), 'Date fields use the shared themed calendar instead of native HTML date widgets');
    check(!calendar.isEnabled(new Date(2030, 0, 6)) && calendar.isEnabled(new Date(2030, 0, 7)), 'Calendar disables assignee weekends while keeping working days enabled');
    check(!calendar.isEnabled(new Date(2030, 0, 9)) && !calendar.isEnabled(new Date(2030, 0, 10)) && calendar.isEnabled(new Date(2030, 0, 11)), 'Holidays and full-day leave are disabled; partial-day availability remains selectable');
    check(nonWorkingDate({ weekly_hours: [{ day: 5, start: '09:00', end: '14:00' }] }, new Date(2030, 0, 11)) === false, 'Short Friday hours remain an enabled working date');
    await event(calendarInput, 'click');
    await event(calendar.calendarContainer.querySelector('[aria-label="January 8, 2030"]'), 'click');
    check(selectedCalendarDate === '2030-01-08', 'Calendar selection preserves the local YYYY-MM-DD form payload');
    await event(container.querySelector('.orbit-date-clear'), 'click');
    check(selectedCalendarDate === '', 'Optional dates can be cleared with a themed control');
    const siteRouter = createMemoryRouter([
        { path: '/auth', element: React.createElement(BlankLayout), children: [{ path: '*', element: React.createElement(PageFixture) }] },
        { element: React.createElement(DefaultLayout), children: [{ path: '*', element: React.createElement(PageFixture) }] },
    ], { initialEntries: ['/tasklist'] });
    await render(React.createElement(React.Fragment, null, React.createElement(SiteInteractions, { router: siteRouter }), React.createElement(RouterProvider, { router: siteRouter })));
    for (let attempt = 0; !document.getElementById('page-menu-target') && attempt < 40; attempt++) await new Promise(resolve => setTimeout(resolve, 25));
    const menuClick = async label => event([...document.querySelectorAll('[role="menuitem"]')].find(button => button.textContent === label), 'click');
    await event(document.getElementById('page-menu-target'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(document.querySelector('[role="menu"]')?.textContent.includes('New task'), 'Page background opens the TaskOrbit page menu');
    await menuClick('All tasks');
    check((siteRouter.state.location.pathname + siteRouter.state.location.search) === '/tasklist', 'All tasks action uses the existing route');
    await event(document.getElementById('page-menu-target'), 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('New task');
    check((siteRouter.state.location.pathname + siteRouter.state.location.search) === '/tasklist?panel=create', 'Page creation action opens the existing right-side drawer route');
    await event(document.getElementById('task-link-menu'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(document.querySelector('[role="menu"]')?.textContent.includes('Edit task') && !document.querySelector('[role="menu"]').textContent.includes('New task'), 'Task links receive task actions instead of page actions');
    await menuClick('Copy task link');
    check(copied === 'http://127.0.0.1:8108/tasks/edit/42', 'Copy task link uses the clicked task ID');
    await event(document.getElementById('calendar-task-menu'), 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('Edit task');
    check((siteRouter.state.location.pathname + siteRouter.state.location.search) === '/tasks/edit/43', 'Calendar task context opens the correct editor');
    const nativeMenu = await event(document.getElementById('native-menu-input'), 'contextmenu', { clientX: 20, clientY: 20 });
    check(nativeMenu.defaultPrevented && document.querySelector('[role="menu"]')?.textContent.includes('Paste'), 'Inputs use the themed text editing menu');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    const textInput = document.getElementById('native-menu-input');
    textInput.value = 'TaskOrbit'; textInput.setSelectionRange(0, 4);
    await event(textInput, 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('Copy');
    check(copied === 'Task', 'Custom Copy uses the original field selection');
    textInput.setSelectionRange(0, 4);
    await event(textInput, 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('Cut');
    check(textInput.value === 'Orbit', 'Custom Cut removes only the selected text');
    textInput.setSelectionRange(0, 0);
    await event(textInput, 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('Paste');
    check(textInput.value === 'PastedOrbit', 'Custom Paste inserts clipboard text at the saved caret');
    await act(async () => siteRouter.navigate('/auth/login'));
    const authMenu = await event(document.getElementById('page-menu-target'), 'contextmenu', { clientX: 20, clientY: 20, shiftKey: true });
    check(authMenu.defaultPrevented && document.querySelector('[role="menu"]')?.textContent.includes('Create account'), 'Auth pages also suppress native menus, including Shift right click');
    await menuClick('Create account');
    check((siteRouter.state.location.pathname + siteRouter.state.location.search) === '/auth/register', 'Auth menu opens the existing signup route');
    await event(document.getElementById('page-menu-target'), 'contextmenu', { clientX: 20, clientY: 20 });
    await menuClick('Reset password');
    check((siteRouter.state.location.pathname + siteRouter.state.location.search) === '/auth/forgot-password', 'Auth menu opens password recovery');
    const portalTarget = document.createElement('div'); document.body.appendChild(portalTarget);
    const portalMenu = await event(portalTarget, 'contextmenu', { clientX: 20, clientY: 20 });
    check(portalMenu.defaultPrevented && Boolean(document.querySelector('[role="menu"]')), 'Document-level coverage includes portal content outside the application root');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    portalTarget.setAttribute('role', 'dialog'); portalTarget.setAttribute('aria-modal', 'true');
    await event(portalTarget, 'contextmenu', { clientX: 20, clientY: 20 });
    check(Boolean(portalTarget.querySelector('[role="menu"]')), 'Dialog menus remain inside the active dialog focus scope');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    portalTarget.removeAttribute('role');
    portalTarget.addEventListener('contextmenu', event => event.stopPropagation());
    await event(portalTarget, 'contextmenu', { clientX: 20, clientY: 20 });
    check(Boolean(document.querySelector('[role="menu"]')), 'Fallback covers third-party widgets that stop context-menu bubbling');
    await event(document.querySelector('[role="menu"]'), 'keydown', { key: 'Escape' });
    portalTarget.remove();
    const cursorCss = fs.readFileSync(source('site-cursors.css'), 'utf8');
    check(cursorCss.includes(':root.dark') && cursorCss.includes('@media (pointer: fine)'), 'Custom cursors have light/dark palettes and do not override touch pointers');
    for (const state of ['default', 'pointer', 'text', 'grab', 'grabbing', 'blocked', 'delete', 'move', 'ew', 'ns', 'diagonal', 'crosshair', 'busy']) {
        check(cursorCss.includes(`--orbit-cursor-${state}: url("data:image/svg+xml,`), `Custom ${state} cursor is bundled inline without deployment asset paths`);
    }
    siteRouter.dispose();
    await act(async () => root.unmount());
    console.log(`PASS: ${checks} UI regression checks`);
})().catch(async error => {
    console.error(error);
    process.exitCode = 1;
    if (root) await act(async () => root.unmount());
});
