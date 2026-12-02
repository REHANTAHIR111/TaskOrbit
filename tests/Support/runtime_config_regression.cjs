const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(path.join(root, 'resources/js/src/runtimeConfig.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;

const scenarios = [
    { origin: 'http://127.0.0.1:8001', meta: {}, api: 'http://127.0.0.1:8001/api/', asset: 'http://127.0.0.1:8001/' },
    { origin: 'https://example.test', meta: {}, api: 'https://example.test/api/', asset: 'https://example.test/' },
    { origin: 'https://example.test', meta: { 'taskorbit-api-base': 'https://example.test/api/', 'taskorbit-asset-base': 'https://example.test/public/' }, api: 'https://example.test/api/', asset: 'https://example.test/public/' },
    { origin: 'https://example.test', meta: { 'taskorbit-api-base': 'https://example.test/orbit/api', 'taskorbit-asset-base': '/orbit/public' }, api: 'https://example.test/orbit/api/', asset: 'https://example.test/orbit/public/' },
];

for (const scenario of scenarios) {
    const context = { exports: {}, URL, window: { location: { origin: scenario.origin } }, document: {
        querySelector(selector) {
            const name = selector.match(/name="([^"]+)"/)[1];
            return scenario.meta[name] ? { content: scenario.meta[name] } : null;
        },
    } };
    vm.runInNewContext(compiled, context);
    assert.equal(context.exports.apiBaseUrl, scenario.api);
    for (const flag of ['pk', 'us', 'gb']) {
        assert.equal(context.exports.publicAssetUrl(`flags/${flag}.svg`), `${scenario.asset}flags/${flag}.svg`);
    }
    assert.equal(context.exports.publicAssetUrl('/icons/taskorbit.svg'), `${scenario.asset}icons/taskorbit.svg`);
}

const plans = JSON.parse(fs.readFileSync(path.join(root, 'resources/phone-plans.json'), 'utf8'));
for (const code of Object.keys(plans)) {
    assert.ok(fs.existsSync(path.join(root, 'public/flags', `${code.toLowerCase()}.svg`)), `Missing flag for ${code}`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'public/manifest.webmanifest'), 'utf8'));
for (const base of ['https://example.test/', 'https://example.test/public/']) {
    for (const icon of manifest.icons) assert.ok(new URL(icon.src, `${base}manifest.webmanifest`).href.startsWith(`${base}icons/`));
}
console.log(`PASS: runtime URLs in 4 hosting layouts, ${Object.keys(plans).length} flag files, and manifest icon paths.`);
