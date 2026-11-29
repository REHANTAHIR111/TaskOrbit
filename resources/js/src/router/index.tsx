import { createBrowserRouter } from 'react-router-dom';
import BlankLayout from '../components/Layouts/BlankLayout';
import DefaultLayout from '../components/Layouts/DefaultLayout';
import { routes } from './routes';

export default createBrowserRouter([
    { element: <BlankLayout />, children: routes.filter(route => route.layout === 'blank') },
    { element: <DefaultLayout />, children: routes.filter(route => route.layout !== 'blank') },
]);
