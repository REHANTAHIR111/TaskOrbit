import config from '../../../../../public/frontend-config.json';
const isLocalHost = (hostname: string) => ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
const configuredBase = new URL(config.base_url || '/', window.location.origin);
const base = isLocalHost(configuredBase.hostname) && !isLocalHost(window.location.hostname) ? new URL('/', window.location.origin) : configuredBase;
base.pathname = base.pathname.replace(/\/?$/, '/');
const Api = new URL('api/', base).href;
export { Api };
