const assert = require('node:assert/strict');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { pathToFileURL } = require('node:url');
const ts = require('typescript'); const { jsPDF } = require('jspdf'); const JSZip = require('jszip'); const canvas = require('@napi-rs/canvas');
const project = path.resolve(__dirname, '../..'); const runtime = path.join(project, '.taskorbit-extraction-regression.mjs'); const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'taskorbit-ocr-'));
// Select the Node worker adapter before providing a canvas-only document for PDF rendering.
require('tesseract.js');
global.document = { createElement: tag => { if (tag === 'canvas') return canvas.createCanvas(1, 1); throw new Error('Unexpected element ' + tag); } };
global.createImageBitmap = async buffer => { const image = await canvas.loadImage(buffer); return { width: image.width, height: image.height, close() {} }; };
global.DOMMatrix = canvas.DOMMatrix; global.Path2D = canvas.Path2D; global.ImageData = canvas.ImageData;
if (!Promise.withResolvers) Promise.withResolvers = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const nativeFetch = global.fetch; global.fetch = async (url, ...options) => String(url).startsWith('file:') ? new Response(fs.readFileSync(new URL(url))) : nativeFetch(url, ...options);
let checks = 0; const check = (value, message) => { assert.ok(value, message); checks++; };
function file(name, buffer) { return Object.assign(buffer, { name, size: buffer.length, arrayBuffer: async () => buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length), text: async () => buffer.toString('utf8') }); }
(async () => {
    let source = fs.readFileSync(path.join(project, 'resources/js/src/components/documentExtraction.ts'), 'utf8');
    const resourceFiles = {};
    for (const directory of ['standard_fonts', 'cmaps', 'wasm']) for (const filename of fs.readdirSync(path.join(project, 'node_modules/pdfjs-dist', directory))) resourceFiles[`/node_modules/pdfjs-dist/${directory}/${filename}`] = pathToFileURL(path.join(project, 'node_modules/pdfjs-dist', directory, filename)).href;
    source = source.replace(/const pdfResources = import.meta.glob[^;]+;/, `const pdfResources = ${JSON.stringify(resourceFiles)};`);
    // Node Mammoth uses buffer; browser Mammoth uses arrayBuffer for the same extraction API.
    source = source.replace("import { publicAssetUrl } from '../runtimeConfig';", 'const publicAssetUrl = path => path;').replace('mammoth.extractRawText({ arrayBuffer: buffer })', 'mammoth.extractRawText({ buffer: Buffer.from(buffer) })');
    source = source.replace(/import (\w+) from '([^']+)\?url';/g, (_, name, module) => `const ${name} = ${JSON.stringify(module.startsWith('tesseract.js/') ? require.resolve('tesseract.js/src/worker-script/node/index.js') : pathToFileURL(require.resolve(module)).href)};`);
    source = source.replace('workerBlobURL: false,', `workerBlobURL: false, cachePath: ${JSON.stringify(cache)},`).replace('worker!.recognize(image)', "worker.recognize(typeof image.toBuffer === 'function' ? image.toBuffer('image/png') : image)");
    fs.writeFileSync(runtime, ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText);
    const { extractDocument } = await import(pathToFileURL(runtime).href);
    const options = { signal: new AbortController().signal, language: 'eng', onProgress: () => {} };
    const pdf = new jsPDF(); pdf.text('Launch review', 20, 20); pdf.text('Duration: 2 hours', 20, 35); pdf.text('- Check release notes', 20, 50);
    const pdfResult = await extractDocument(file('brief.pdf', Buffer.from(pdf.output('arraybuffer'))), options);
    check(pdfResult.text.includes('Launch review') && pdfResult.text.includes('Check release notes'), 'PDF text is extracted from an actual generated PDF');
    const zip = new JSZip(); zip.file('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'); zip.file('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'); zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Word task brief</w:t></w:r></w:p><w:p><w:r><w:t>Review customer requirements</w:t></w:r></w:p></w:body></w:document>');
    const docxResult = await extractDocument(file('brief.docx', await zip.generateAsync({ type: 'nodebuffer' })), options);
    check(docxResult.text.includes('Word task brief') && docxResult.text.includes('Review customer requirements'), 'DOCX paragraphs are extracted as text without rendering HTML');
    await assert.rejects(() => extractDocument(file('old.doc', Buffer.from('legacy')), options), /saved as .docx/); checks++;
    await assert.rejects(() => extractDocument({ name: 'large.pdf', size: 11 * 1024 * 1024 }, options), /10 MB/); checks++;
    const cancelled = new AbortController(); cancelled.abort(); await assert.rejects(() => extractDocument(file('notes.txt', Buffer.from('draft')), { ...options, signal: cancelled.signal }), error => error.name === 'AbortError'); checks++;
    const image = canvas.createCanvas(1300, 220); const context = image.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, 1300, 220); context.fillStyle = '#000'; context.font = '54px sans-serif'; context.fillText('REVIEW LAUNCH CHECKLIST', 35, 115);
    const recognized = await extractDocument(file('brief.png', image.toBuffer('image/png')), options);
    check(recognized.text.toUpperCase().includes('REVIEW LAUNCH'), 'Actual image extraction recognizes text with OCR');
    const scanned = new jsPDF(); scanned.addImage(image.toBuffer('image/png'), 'PNG', 10, 20, 190, 32);
    const scannedResult = await extractDocument(file('scan.pdf', Buffer.from(scanned.output('arraybuffer'))), options);
    check(scannedResult.text.toUpperCase().includes('REVIEW LAUNCH'), 'Scanned PDF pages render and pass through OCR');
    const activeCancel = new AbortController();
    await assert.rejects(() => extractDocument(file('cancel.png', image.toBuffer('image/png')), { ...options, signal: activeCancel.signal, onProgress: progress => { if (progress.message === 'Recognizing text…') activeCancel.abort(); } }), error => error.name === 'AbortError'); checks++;

    console.log(`PASS: ${checks} real PDF/DOCX/OCR extraction and input safety checks.`);
})().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; }).finally(() => { global.fetch = nativeFetch; if (fs.existsSync(runtime)) fs.unlinkSync(runtime); fs.rmSync(cache, { recursive: true, force: true }); });
