import { Suspense } from 'react';
import { Outlet } from 'react-router-dom';
import App from '../../App';
import { ScreenLoading } from '../Workspace';

export default function BlankLayout() {
    return <App><Suspense fallback={<ScreenLoading welcome />}><Outlet /></Suspense></App>;
}
