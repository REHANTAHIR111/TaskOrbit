import Swal, { type SweetAlertIcon } from 'sweetalert2';

const toast = Swal.mixin({
    toast: true,
    position: 'top-end',
    showConfirmButton: false,
    showCloseButton: true,
    customClass: { popup: 'workspace-toast' },
});

const coloredToast = (color: SweetAlertIcon | 'danger', message: unknown, duration?: number) => {
    void toast.fire({
        titleText: String(message ?? ''),
        iconHtml: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${color === 'success' ? '<path d="m5 12 4 4 10-10"/>' : color === 'error' || color === 'danger' ? '<path d="m7 7 10 10M17 7 7 17"/>' : '<path d="M12 7v6m0 4h.01"/>'}</svg>`,
        icon: color === 'danger' ? 'error' : color,
        timer: duration || 3200,
    });
};

export default function Alerts() {
    return { coloredToast };
}
