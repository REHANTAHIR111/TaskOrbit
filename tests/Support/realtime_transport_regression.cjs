// Real Reverb WebSocket delivery; random process-only credentials, no persistent DB writes.
const { spawn, spawnSync } = require('node:child_process');
const { randomBytes, createHmac } = require('node:crypto');
const assert = require('node:assert/strict');
const WebSocket = require('ws');
const key = randomBytes(16).toString('hex'), secret = randomBytes(32).toString('hex');
const port = 8094;
const env = { ...process.env, APP_ENV: 'testing', BROADCAST_CONNECTION: 'reverb', BROADCAST_DRIVER: 'reverb', REVERB_APP_ID: 'transport-test', REVERB_APP_KEY: key, REVERB_APP_SECRET: secret, REVERB_HOST: '127.0.0.1', REVERB_PORT: String(port), REVERB_SCHEME: 'http' };
const server = spawn('php', ['artisan', 'reverb:start', '--host=127.0.0.1', '--port=' + port], { env, stdio: 'ignore', windowsHide: true });
const clients = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function subscribe(user) {
    for (let retry = 0; retry < 200; retry++) {
        try { return await new Promise((resolve, reject) => {
            const socket = new WebSocket(`ws://127.0.0.1:${port}/app/${key}?protocol=7&client=js&version=8.4.0&flash=false`, { origin: 'http://127.0.0.1:8002' });
            const timeout = setTimeout(() => { socket.terminate(); reject(new Error('Subscription timed out')); }, 3000);
            socket.once('error', error => { clearTimeout(timeout); reject(error); });
            const channel = 'private-App.Models.User.' + user;
            const messages = [];
            socket.on('message', bytes => {
                const event = JSON.parse(String(bytes));
                if (event.event === 'pusher:connection_established') {
                    const id = JSON.parse(event.data).socket_id;
                    const auth = key + ':' + createHmac('sha256', secret).update(id + ':' + channel).digest('hex');
                    socket.send(JSON.stringify({ event: 'pusher:subscribe', data: { channel, auth } }));
                }
                if (event.event === 'pusher_internal:subscription_succeeded') { clearTimeout(timeout); clients.push(socket); resolve(messages); }
                if (event.event === 'data.changed') messages.push(JSON.parse(event.data));
            });
        }); } catch (error) { if (retry === 199) throw error; await delay(300); }
    }
}
(async () => {
    try {
        const own = await subscribe(1), other = await subscribe(2);
        const publish = mode => { const result = spawnSync('php', ['tests/Support/realtime_publish.php', mode], { env, encoding: 'utf8', windowsHide: true }); assert.equal(result.status, 0, result.stderr); };
        publish('commit'); await delay(300);
        assert.equal(own.length, 1, 'Recipient receives committed invalidation');
        assert.equal(other.length, 0, 'Other private channel receives nothing');
        assert.deepEqual(Object.keys(own[0]), ['revision'], 'Payload contains no task, actor, or account data');
        publish('rollback'); await delay(300);
        assert.equal(own.length, 1, 'Rolled-back transaction publishes nothing');
        console.log('PASS: 4 real Reverb delivery, isolation, payload and rollback checks.');
    } finally { for (const socket of clients) socket.terminate(); server.kill(); }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
