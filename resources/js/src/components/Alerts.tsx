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
        icon: color === 'danger' ? 'error' : color,
        timer: duration || 3200,
    });
};

export default function Alerts() {
    return { coloredToast };
}
