import { publicAssetUrl } from '../runtimeConfig';
import pdfModuleUrl from 'pdfjs-dist/legacy/build/pdf.mjs?url';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import ocrWorkerUrl from 'tesseract.js/dist/worker.min.js?url';

export type ExtractionProgress = { percent: number; message: string };
export type DocumentExtraction = { text: string; warnings: string[]; parserName: string };
export const DOCUMENT_ACCEPT = '.txt,.md,.markdown,.csv,.json,.pdf,.docx,.png,.jpg,.jpeg,.webp,.bmp';
const MAX_TEXT = 100000;
const pdfResources = import.meta.glob('/node_modules/pdfjs-dist/{standard_fonts,cmaps,wasm}/*.{pfb,ttf,bcmap,wasm,js}', { as: 'url', eager: true }) as Record<string, string>;
class LocalPdfData {
    async fetch({ kind, filename }: { kind: string; filename: string }): Promise<Uint8Array> {
        const directory = { standardFontDataUrl: 'standard_fonts', cMapUrl: 'cmaps', wasmUrl: 'wasm' }[kind];
        const url = directory && pdfResources[`/node_modules/pdfjs-dist/${directory}/${filename}`];
        if (!url) throw new Error('This PDF requires an unavailable rendering resource.');
        const response = await fetch(assetUrl(url)); if (!response.ok) throw new Error('Could not load a PDF rendering resource.'); return new Uint8Array(await response.arrayBuffer());
    }
}

const assetUrl = (url: string) => typeof window === 'undefined' || /^(data|blob):/.test(url) ? url : publicAssetUrl(new URL(url, window.location.origin).pathname);
export function validateDocxArchive(buffer: ArrayBuffer): void {
    const bytes = new DataView(buffer); let end = -1;
    for (let index = buffer.byteLength - 22; index >= Math.max(0, buffer.byteLength - 65557); index--) { if (bytes.getUint32(index, true) === 0x06054b50) { end = index; break; } }
    if (end < 0) throw new Error('This is not a readable DOCX archive.');
    const count = bytes.getUint16(end + 10, true); let offset = bytes.getUint32(end + 16, true); let total = 0;
    if (count > 2000) throw new Error('This Word document contains too many embedded files.');
    for (let index = 0; index < count; index++) {
        if (offset + 46 > buffer.byteLength || bytes.getUint32(offset, true) !== 0x02014b50) throw new Error('This Word document has an invalid archive directory.');
        if (bytes.getUint16(offset + 8, true) & 1) throw new Error('Import an unencrypted DOCX document.');
        total += bytes.getUint32(offset + 24, true); if (total > 32 * 1024 * 1024) throw new Error('This Word document expands beyond 32 MB. Remove large embedded objects first.');
        offset += 46 + bytes.getUint16(offset + 28, true) + bytes.getUint16(offset + 30, true) + bytes.getUint16(offset + 32, true);
    }
}
export async function extractDocument(file: File, options: { signal: AbortSignal; language: string; onProgress: (progress: ExtractionProgress) => void }): Promise<DocumentExtraction> {
    const { signal, onProgress } = options;
    const check = () => { if (signal.aborted) throw new DOMException('Extraction cancelled.', 'AbortError'); };
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    if (!DOCUMENT_ACCEPT.split(',').includes(`.${extension}`)) throw new Error(extension === 'doc' ? 'Legacy .doc files must be saved as .docx before importing.' : 'Choose a PDF, DOCX, supported image or text document.');
    if (file.size > 10 * 1024 * 1024) throw new Error('Choose a document smaller than 10 MB.');
    check(); onProgress({ percent: 1, message: 'Reading document…' });
    const warnings: string[] = []; let worker: Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>> | undefined; let pdf: any;
    const abort = () => { void worker?.terminate().catch(() => {}); void pdf?.destroy().catch(() => {}); };
    signal.addEventListener('abort', abort, { once: true });
    const abortable = async <T,>(promise: Promise<T>): Promise<T> => {
        let cancel: (() => void) | undefined;
        try { check(); return await Promise.race([promise, new Promise<T>((_, reject) => { cancel = () => reject(new DOMException('Extraction cancelled.', 'AbortError')); signal.addEventListener('abort', cancel, { once: true }); })]); }
        finally { if (cancel) signal.removeEventListener('abort', cancel); }
    };
    let ocrStart = 5, ocrSpan = 90;
    const recognize = async (image: File | HTMLCanvasElement) => {
        check();
        if (!worker) { onProgress({ percent: ocrStart, message: 'Loading OCR engine and language pack…' }); const { createWorker } = await import('tesseract.js'); check(); await abortable(createWorker(options.language.split('+'), 1, { workerPath: assetUrl(ocrWorkerUrl), workerBlobURL: false, logger: event => { if (!signal.aborted) onProgress({ percent: Math.min(98, Math.round(ocrStart + (event.progress || 0) * ocrSpan)), message: event.status === 'recognizing text' ? 'Recognizing text…' : 'Preparing OCR…' }); } }).then(created => { if (signal.aborted) { void created.terminate(); throw new DOMException('Extraction cancelled.', 'AbortError'); } worker = created; return created; })); check(); }
        const result = await abortable(worker!.recognize(image)); check(); if (result.data.confidence < 60) warnings.push('Some text has low OCR confidence. Review names, dates and numbers carefully.'); return result.data.text;
    };
    const finish = (text: string, parserName: string): DocumentExtraction => { check(); text = text.trim(); if (!text) throw new Error('No readable text was found. Try a clearer image or another document.'); if (text.length > MAX_TEXT) { warnings.push('Extracted text was limited to 100,000 characters.'); text = text.slice(0, MAX_TEXT); } onProgress({ percent: 100, message: 'Extraction ready. Review the preview.' }); return { text, warnings: [...new Set(warnings)], parserName }; };
    try {
        if (['txt', 'md', 'markdown', 'csv', 'json'].includes(extension)) return finish(await file.text(), file.name);
        if (extension === 'docx') { const mammoth = await import('mammoth'); check(); const buffer = await file.arrayBuffer(); validateDocxArchive(buffer); const result = await mammoth.extractRawText({ arrayBuffer: buffer }); check(); if (result.messages.length) warnings.push('Some Word formatting or embedded objects may not be represented in extracted text.'); return finish(result.value, 'document.txt'); }
        if (extension === 'pdf') {
            const engine = await import(/* @vite-ignore */ assetUrl(pdfModuleUrl)); check(); engine.GlobalWorkerOptions.workerSrc = assetUrl(pdfWorkerUrl);
            const loading = engine.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false, BinaryDataFactory: LocalPdfData, useWorkerFetch: false });
            const abortLoading = () => { void loading.destroy().catch(() => {}); }; signal.addEventListener('abort', abortLoading, { once: true });
            try { pdf = await loading.promise; } finally { signal.removeEventListener('abort', abortLoading); } check();
            if (pdf.numPages > 20) throw new Error('Import a PDF with up to 20 pages. Split larger documents first.');
            const pages: string[] = []; let ocrPages = 0;
            for (let index = 1; index <= pdf.numPages; index++) {
                check(); onProgress({ percent: Math.round((index - 1) / pdf.numPages * 95), message: `Reading PDF page ${index} of ${pdf.numPages}…` });
                const page = await pdf.getPage(index); const content = await page.getTextContent(); check();
                let text = content.items.map((item: any) => item.str ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('');
                if (text.trim().length < 12) { if (++ocrPages > 10) throw new Error('Scanned PDFs support up to 10 OCR pages. Split the document first.'); const raw = page.getViewport({ scale: 1 }); const scale = Math.min(2, 3000 / Math.max(raw.width, raw.height)); const viewport = page.getViewport({ scale }); const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height); const context = canvas.getContext('2d'); if (!context) throw new Error('Your browser cannot render this scanned PDF.'); try { await page.render({ canvasContext: context, canvas, viewport }).promise; check(); ocrStart = (index - 1) / pdf.numPages * 95; ocrSpan = 95 / pdf.numPages; text = await recognize(canvas); } finally { canvas.width = 0; canvas.height = 0; } }
                pages.push(text); page.cleanup(); if (pages.join('').length > MAX_TEXT) { warnings.push('Only the first 100,000 characters were extracted.'); break; }
            }
            return finish(pages.join('\n\n'), 'document.txt');
        }
        const bitmap = await createImageBitmap(file); check(); try { if (bitmap.width * bitmap.height > 16000000) throw new Error('Resize images to 16 megapixels or less before importing.'); } finally { bitmap.close(); }
        return finish(await recognize(file), 'image.txt');
    } catch (error) { check(); if ((error as Error).name === 'PasswordException') throw new Error('This PDF is password protected. Import an unlocked copy.'); throw error; }
    finally { signal.removeEventListener('abort', abort); if (worker) await worker.terminate().catch(() => {}); if (pdf) await pdf.destroy().catch(() => {}); }
}
