const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');

const source = fs.readFileSync('resources/js/src/pages/dashboard/dashboardData.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const moduleUnderTest = { exports: {} };
new Function('exports', 'module', compiled)(moduleUnderTest.exports, moduleUnderTest);
const { buildDashboard, taskProgress, workingCapacity } = moduleUnderTest.exports;

const today = '2030-01-07';
const tasks = [
    { id: 1, task_name: 'Overdue', due_date: '2030-01-06', end_date: '2030-01-10', status: 0, segments: [{ segment_date: today, start_time: '09:00', end_time: '12:00', allocated_minutes: 180 }] },
    { id: 2, task_name: 'Completed', due_date: '2030-01-01', completed_at: '2030-01-07T08:00:00Z', status: 1, segments: [{ segment_date: today, start_time: '11:00', end_time: '15:00', allocated_minutes: 240 }] },
    { id: 3, task_name: 'No due date', end_date: '2029-12-01', status: 1, segments: [] },
    { id: 4, task_name: 'Due today', due_date: today, segments: [] },
];
assert.equal(taskProgress(tasks[0], today), 'overdue');
assert.equal(taskProgress(tasks[1], today), 'completed');
assert.equal(taskProgress(tasks[2], today), 'pending');
assert.equal(taskProgress(tasks[3], today), 'pending');
const model = buildDashboard(tasks, new Date(2030, 0, 7, 10));
assert.equal(model.days[0].blocks.length, 2);
assert.equal(model.days[0].minutes, 420);
assert.deepEqual(model.deadlines.map(item => item.task.id), [4]);
const settings = { status: 1, working_days: '1,2,3,4,5', start_work_time: '09:00', end_work_time: '17:00', start_break_time: '12:00', end_break_time: '13:00', holidays: [] };
assert.deepEqual(workingCapacity(model.days[0], settings), { total: 420, scheduled: 300, remaining: 120, utilization: 71 });
assert.equal(workingCapacity(model.days[0], { ...settings, holidays: [{ holiday_date: today }] }).total, 0);
assert.equal(workingCapacity(model.days[0], { ...settings, status: 0 }), null);
console.log('PASS: task progress, due dates, daily workload, and working capacity.');
