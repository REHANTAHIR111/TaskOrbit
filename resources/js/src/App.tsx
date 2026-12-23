import ActionFeedback from './components/ActionFeedback';
import { PropsWithChildren, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { IRootState } from './store';
import { toggleLocale, toggleRTL, toggleTheme } from './store/themeConfigSlice';
import ThemeTooltips from './components/ThemeTooltips';
import LockScreenRoute from './components/LockScreenRoute';

export default function App({ children }: PropsWithChildren) {
    const dispatch = useDispatch();
    const { theme, rtlClass, locale } = useSelector((state: IRootState) => state.themeConfig);

    useEffect(() => {
        dispatch(toggleTheme(theme));
        if (theme !== 'system') return;
        const query = matchMedia('(prefers-color-scheme: dark)');
        const sync = () => dispatch(toggleTheme('system'));
        query.addEventListener('change', sync);
        return () => query.removeEventListener('change', sync);
    }, [dispatch, theme]);

    useEffect(() => {
        dispatch(toggleRTL(rtlClass));
        dispatch(toggleLocale(locale));
    }, [dispatch, rtlClass, locale]);

    return <LockScreenRoute><ThemeTooltips /><ActionFeedback />{children}</LockScreenRoute>;
}
