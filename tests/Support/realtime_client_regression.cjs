// Isolated React transport lifecycle; no server, database, or real credentials.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<html><body><div id="root"></div></body></html>', { url: 'http://localhost' });
for (const key of ['window', 'document', 'Event', 'CustomEvent', 'HTMLElement', 'navigator']) Object.defineProperty(global, key, { value: dom.window[key], configurable: true });
global.IS_REACT_ACT_ENVIRONMENT = true;
require.extensions['.tsx'] = (module, filename) => module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText, filename);
require.extensions['.ts'] = require.extensions['.tsx'];
const rootPath = path.resolve(__dirname, '../../resources/js/src');
let socket, disconnected = false, activeDriver = 'reverb';
const callbacks = {};
class FakePusher {
    constructor(key, options) { this.options = options; socket = this; this.connection = { bind() {} }; }
    subscribe() { return { bind: (name, callback) => { callbacks[name] = callback; } }; }
    disconnect() { disconnected = true; }
}
require.cache[require.resolve('pusher-js')] = { exports: { __esModule: true, default: FakePusher } };
require.cache[path.join(rootPath, 'pages/api/ApiCalls.ts')] = { exports: { get: async () => ({ success: true, enabled: true, driver: activeDriver, cluster: 'ap2', user_id: 1, key: 'test', host: 'localhost', port: 8080, scheme: 'http', auth_endpoint: '/broadcasting/auth' }) } };
const React = require('react'); const { act } = React;
const { createRoot } = require('react-dom/client');
const Component = require(path.join(rootPath, 'components/RealtimeConnection.tsx')).default;
let root = createRoot(document.getElementById('root'));
const pause = () => new Promise(resolve => setTimeout(resolve, 300));
let data = 0, notifications = 0;
window.addEventListener('taskorbit:data-changed', () => data++);
window.addEventListener('taskorbit:notifications-changed', () => notifications++);
(async () => {
    try {
        await act(async () => { root.render(React.createElement(Component)); });
        assert.ok(socket);
        callbacks['pusher:subscription_succeeded'](); await pause();
        assert.equal(data, 0, 'Initial subscription does not duplicate page-mount API loads');
        assert.equal(notifications, 1, 'Initial subscription reconciles inbox events missed during authorization');
        window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')); await pause();
        assert.equal(data, 0, 'Tab focus/visibility never triggers global API refresh');
        callbacks['notifications.changed'](); await pause();
        assert.equal(notifications, 2); assert.equal(data, 0, 'Notification event does not invalidate tasks');
        callbacks['data.changed'](); callbacks['data.changed'](); await pause();
        assert.equal(data, 1, 'Real task event bursts are coalesced');
        callbacks['pusher:subscription_succeeded'](); await pause();
        assert.equal(data, 2, 'Actual reconnect reconciles missed data');
        assert.equal(socket.options.wsHost, 'localhost', 'Local Reverb keeps its configured host');
        await act(async () => root.unmount()); assert.ok(disconnected);
        activeDriver = 'pusher';
        root = createRoot(document.getElementById('root'));
        await act(async () => { root.render(React.createElement(Component)); });
        assert.equal(socket.options.cluster, 'ap2', 'Hosted Pusher uses the runtime cluster');
        assert.equal(socket.options.forceTLS, true, 'Hosted Pusher always uses TLS');
        assert.equal(socket.options.wsHost, undefined, 'Hosted Pusher never inherits the local Reverb host');
        assert.equal(socket.options.channelAuthorization.endpoint, '/broadcasting/auth', 'Hosted Pusher retains authenticated private-channel authorization');
        await act(async () => root.unmount());
        console.log('PASS: realtime client initial-load, focus, notification scope, coalescing, reconnect and cleanup checks.');
    } finally { dom.window.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
