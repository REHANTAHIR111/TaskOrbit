import { useEffect } from 'react';
import { delegate } from 'tippy.js';
import 'tippy.js/dist/tippy.css';
import './ThemeTooltips.css';

export default function ThemeTooltips() {
    useEffect(() => {
        const tooltips = delegate(document.body, {
            target: '[title], [data-orbit-tooltip]',
            delay: [280, 70], duration: [140, 100], offset: [0, 9], maxWidth: 270,
            appendTo: () => document.body, touch: ['hold', 500],
            onShow(instance) {
                const element = instance.reference as HTMLElement;
                const text = element.getAttribute('title') || element.dataset.orbitTooltip;
                if (!text?.trim()) return false;
                element.dataset.orbitTooltip = text;
                element.removeAttribute('title');
                instance.setContent(text);
            },
        });
        return () => tooltips.destroy();
    }, []);
    return null;
}
