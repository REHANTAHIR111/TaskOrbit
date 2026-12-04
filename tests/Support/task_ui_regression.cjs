// Real React components in jsdom, with in-memory API fixtures. No network/database access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body><div id="test-root"></div></body></html>', { url: 'http://127.0.0.1:8108' });
for (const key of ['window', 'document', 'HTMLElement', 'HTMLInputElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'localStorage', 'MutationObserver']) global[key] = dom.window[key];
Object.defineProperty(global, 'navigator', { value: dom.window.navigator, configurable: true });
global.IS_REACT_ACT_ENVIRONMENT = true;
global.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
global.matchMedia = window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
window.scrollBy = () => {};
HTMLElement.prototype.setPointerCapture = function () {};
HTMLElement.prototype.hasPointerCapture = () => false;
HTMLElement.prototype.releasePointerCapture = function () {};
for (const extension of ['.ts', '.tsx']) require.extensions[extension] = (module, filename) => {
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: {
        module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020, esModuleInterop: true,
    } }).outputText;
    module._compile(compiled, filename);
};
require.extensions['.css'] = () => {};
const React = require('react');
const { createRoot } = require('react-dom/client');
const { act } = React;
const { MemoryRouter, Routes, Route } = require('react-router-dom');
const { Provider } = require('react-redux');
const { createStore } = require('redux');
const { I18nextProvider } = require('react-i18next');
const i18n = require('i18next').createInstance();
i18n.init({ lng: 'en', resources: { en: { translation: {} } }, initImmediate: false });
const project = path.resolve(__dirname, '../..');
const source = relative => path.join(project, 'resources/js/src', relative);
const posts = [], popups = [], toasts = [];
let getHandler = async () => ({});
let postHandler = async () => ({ success: true });
require.cache[source('pages/api/ApiCalls.ts')] = { exports: { get: (...args) => getHandler(...args), post: async (...args) => { posts.push(args); return postHandler(...args); } } };
require.cache[source('components/Alerts.tsx')] = { exports: { __esModule: true, default: () => ({ coloredToast: (...args) => toasts.push(args) }) } };
require.cache[require.resolve('sweetalert2')] = { exports: { __esModule: true, default: { fire: async options => { popups.push(options); return { isConfirmed: false }; } } } };
const TaskTable = require(source('components/TaskTable.tsx')).default;
const SelectField = require(source('components/SelectField.tsx')).default;
const Sidebar = require(source('components/Layouts/Sidebar.tsx')).default;
const CreateTask = require(source('pages/Task/createTask.tsx')).default;
const EditTask = require(source('pages/Task/editTask.tsx')).default;
const Calendar = require(source('pages/Calendar.tsx')).default;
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
}
async function input(id, value) {
    const node = document.getElementById(id);
    assert.ok(node, `Missing input ${id}`);
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(node, value);
        node.dispatchEvent(new Event('input', { bubbles: true }));
        node.dispatchEvent(new Event('change', { bubbles: true }));
    });
}
async function select(id, label) {
    await event(document.getElementById(id), 'keydown', { key: 'ArrowDown', code: 'ArrowDown' });
    const option = [...document.querySelectorAll('[role="option"]')].find(node => node.textContent === label);
    assert.ok(option, `Missing option ${label}`);
    await event(option, 'click');
}

(async () => {
    localStorage.setItem('username', 'QA Workspace');
    localStorage.setItem('user_id', '7');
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

    await render(React.createElement(SelectField, { className: 'form-select w-full', value: 'keep', onChange() {} }, React.createElement('option', { value: 'keep' }, 'Keep tasks'), React.createElement('option', { value: 'disabled', disabled: true }, 'Unavailable')));
    check(!container.querySelector('.workspace-select').classList.contains('form-select'), 'Native select border class is not applied to the custom wrapper');
    check(container.querySelectorAll('.workspace-select__control').length === 1, 'Custom dropdown has a single control surface');

    function SidebarFixture() {
        const [compact, setCompact] = React.useState(false);
        return React.createElement(Sidebar, { compact, onToggleCompact: () => setCompact(value => !value) });
    }
    await render(React.createElement(MemoryRouter, { initialEntries: ['/tasklist'] }, React.createElement(SidebarFixture)));
    check(container.querySelector('a[href="/tasklist"]').getAttribute('aria-current') === 'page', 'Task navigation active state preserved');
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
    getHandler = () => new Promise(resolve => { resolveSettings = resolve; });
    let closed = false;
    await render(React.createElement(CreateTask, { onClose: () => { closed = true; } }));
    await select('create-schedule-mode', 'Manual scheduling');
    await act(async () => resolveSettings({ setting_filled: true }));
    check(Boolean(document.getElementById('create-start-time')), 'Late settings response cannot force a selected manual mode back to automatic');
    for (const [id, value] of Object.entries({ 'create-name': 'Manual QA', 'create-hours': '1', 'create-start-date': '2030-01-08', 'create-end-date': '2030-01-08', 'create-start-time': '21:10', 'create-end-time': '22:10' })) await input(id, value);
    posts.length = 0;
    await event(container.querySelector('form'), 'submit');
    check(posts.length === 1 && posts[0][0] === 'task' && posts[0][1].schedule_mode === 'manual', 'Create posts explicit manual mode and no schedule preview');
    check(posts[0][1].start_time === '21:10' && posts[0][1].end_time === '22:10' && closed, 'Create preserves chosen times and completes');

    const fixture = { editdata: { id: 1, user_id: 7, task_name: 'Edit QA', hour: 1, start_date: '2030-01-08', end_date: '2030-01-08', start_time: '09:00:00', end_time: '10:00:00', status: 1 }, segments: [], total_allocated_minutes: 60 };
    getHandler = async () => fixture;
    const editor = key => React.createElement(Provider, { store: createStore((state = {}) => state) }, React.createElement(I18nextProvider, { i18n }, React.createElement(MemoryRouter, { key, initialEntries: ['/tasks/edit/1'] }, React.createElement(Routes, null,
        React.createElement(Route, { path: '/tasks/edit/:id', element: React.createElement(EditTask) }), React.createElement(Route, { path: '/tasklist', element: React.createElement('p', null, 'Saved') })))));
    await render(editor('manual'));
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
    await event(container.querySelector('.calendar-break.fc-bg-event'), 'click');
    check(container.querySelector('.task-calendar'), 'Clicking the shaded break keeps the calendar open');
    await event(container.querySelector('.calendar-holiday.fc-bg-event'), 'click');
    check(container.querySelector('.task-calendar'), 'Clicking the shaded holiday keeps the calendar open');
    const taskEvent = [...container.querySelectorAll('.fc-timegrid-event')].find(node => node.textContent.includes('Calendar task'));
    await event(taskEvent, 'click');
    check(container.textContent === 'Editing calendar task 42', 'Clicking a scheduled task opens its correct editor');
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', offsetHeight);

    await act(async () => root.unmount());
    console.log(`PASS: ${checks} React UI checks for forms, dropdown, sidebar, selection, reordering and calendar navigation.`);
})().catch(async error => {
    console.error(error);
    process.exitCode = 1;
    if (root) await act(async () => root.unmount());
});
