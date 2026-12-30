import React, { Suspense } from 'react';
import ReactDOM from 'react-dom/client'

// Perfect Scrollbar
import 'react-perfect-scrollbar/dist/css/styles.css';

// Tailwind css
import 'sweetalert2/dist/sweetalert2.css';
import './workspace-utilities.css';
import './taskorbit-design.css';

// i18n (needs to be bundled)
import './i18n';

// Router
import { RouterProvider } from 'react-router-dom';
import router from './router/index';
import SiteInteractions from './components/SiteInteractions';
import './site-cursors.css';

// Redux
import { Provider } from 'react-redux';
import store from './store/index';
import { GlobalProvider } from './GlobalContext';
import { ScreenLoading } from './components/Workspace';


ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    // <React.StrictMode>
        <Suspense fallback={<ScreenLoading welcome />}>
            <GlobalProvider>
                <Provider store={store}>
                    <SiteInteractions router={router} />
                    <RouterProvider router={router} fallbackElement={<ScreenLoading welcome />} />
                </Provider>
            </GlobalProvider>
        </Suspense>
    // </React.StrictMode>
);

