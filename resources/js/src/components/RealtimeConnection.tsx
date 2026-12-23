import { useEffect } from 'react';
import Pusher from 'pusher-js';
import { get } from '../pages/api/ApiCalls';

// Invalidations contain no task data. Existing authenticated APIs remain authoritative.
export default function RealtimeConnection() {
    useEffect(() => {
        let stopped = false;
        let socket: Pusher | undefined;
        let timer: ReturnType<typeof setTimeout>;
        let notificationTimer: ReturnType<typeof setTimeout>;
        let subscribedBefore = false;
        const state = (value: string) => window.dispatchEvent(new CustomEvent('taskorbit:realtime-state', { detail: value }));
        const refresh = () => {
            clearTimeout(timer);
            timer = setTimeout(() => { if (!stopped) window.dispatchEvent(new Event('taskorbit:data-changed')); }, 250);
        };
        const refreshNotifications = () => { clearTimeout(notificationTimer); notificationTimer = setTimeout(() => { if (!stopped) window.dispatchEvent(new Event('taskorbit:notifications-changed')); }, 250); };
        const connect = async () => {
            const config: any = await get('realtime/config');
            if (stopped) return;
            if (!config?.success || !config.enabled) { state('disabled'); return; }
            socket = new Pusher(config.key, {
                ...(config.driver === 'pusher'
                    ? { cluster: config.cluster, forceTLS: true }
                    : { cluster: 'mt1', wsHost: config.host, wsPort: config.port, wssPort: config.port, forceTLS: config.scheme === 'https' }),
                enabledTransports: ['ws', 'wss'], disableStats: true,
                channelAuthorization: { endpoint: config.auth_endpoint, transport: 'ajax', headers: {
                    'X-CSRF-TOKEN': document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content || '', Accept: 'application/json',
                } },
            });
            const channel = socket.subscribe(`private-App.Models.User.${config.user_id}`);
            channel.bind('data.changed', refresh);
            channel.bind('notifications.changed', refreshNotifications);
            channel.bind('pusher:subscription_succeeded', () => {
                state('connected');
                // A notification can arrive between the first inbox fetch and channel authorization.
                refreshNotifications();
                if (subscribedBefore) refresh();
                subscribedBefore = true;
            });
            channel.bind('pusher:subscription_error', () => state('disconnected'));
            socket.connection.bind('state_change', ({ current }: { current: string }) => { if (current !== 'connected') state(current); });
        };
        void connect().catch(() => state('disconnected'));
        return () => { stopped = true; clearTimeout(timer); clearTimeout(notificationTimer); socket?.disconnect(); };
    }, []);
    return null;
}
