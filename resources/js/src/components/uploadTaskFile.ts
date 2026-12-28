import { Api } from '../pages/api/Api';

export function uploadTaskFile(task: number, file: File, onProgress?: (percent: number) => void, replaceAttachment?: number): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', `${Api}task/${task}/attachments${replaceAttachment ? `/${replaceAttachment}/versions` : ''}`);
        request.withCredentials = true;
        request.setRequestHeader('Accept', 'application/json');
        request.setRequestHeader('X-CSRF-TOKEN', document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '');
        request.upload.onprogress = event => { if (event.lengthComputable) onProgress?.(Math.round(event.loaded / event.total * 100)); };
        request.onerror = () => reject(new Error(`Unable to upload ${file.name}. Check your connection and retry.`));
        request.onabort = () => reject(new Error('Upload cancelled.'));
        request.onload = () => { let data: any; try { data = JSON.parse(request.responseText); } catch { reject(new Error('The upload response could not be read. Retry from task details.')); return; } if (request.status < 200 || request.status >= 300 || !data?.success) reject(new Error(Object.values(data?.errors || {}).flat()[0] as string || data?.message || `Unable to upload ${file.name}.`)); else { onProgress?.(100); resolve(); } };
        const body = new FormData(); body.append('file', file); onProgress?.(0); request.send(body);
    });
}
