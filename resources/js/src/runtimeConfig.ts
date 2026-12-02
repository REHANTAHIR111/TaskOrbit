// Laravel renders these public URLs at request time. No local .env or JSON
// configuration is bundled into the production JavaScript.
function runtimeUrl(name: string, fallback: string): URL {
    const value = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content;
    const url = new URL(value || fallback, window.location.origin);
    url.pathname = url.pathname.replace(/\/?$/, '/');
    return url;
}

export const apiBaseUrl = runtimeUrl('taskorbit-api-base', '/api/').href;
const publicAssetBase = runtimeUrl('taskorbit-asset-base', '/');

export function publicAssetUrl(path: string): string {
    return new URL(path.replace(/^\/+/, ''), publicAssetBase).href;
}
