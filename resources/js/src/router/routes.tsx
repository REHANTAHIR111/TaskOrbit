import { lazy } from 'react';
import { Navigate } from 'react-router-dom';

//main page
const Index = lazy(() => import('../pages/Index'));

// auth pages
const LoginCover = lazy(() => import('../pages/Auth/NewLoginCover'));
const NewRegisterCover = lazy(() => import('../pages/Auth/NewRegisterCover'));
const ForgotPassword = lazy(() => import('../pages/Auth/ForgotPassword'));
const ResetPassword = lazy(() => import('../pages/Auth/ResetPassword'));

//task management pages
const Calendar = lazy(() => import('../pages/Calendar'));
const Workspaces = lazy(() => import('../pages/Workspaces'));
const Notifications = lazy(() => import('../pages/Notifications'));
const TaskList = lazy(() => import('../pages/Task/tasklist'));
const RecycleBin = lazy(() => import('../pages/Task/recyleBin'));
const EditTask = lazy(() => import('../pages/Task/editTask'));

const TaskOptions = lazy(() => import('../pages/TaskOptions'));
const RequestForm = lazy(() => import('../pages/RequestForm'));

const routes = [
    { path: '/settings/task-options', element: <TaskOptions /> },
    { path: '/request/:token', element: <RequestForm />, layout: 'blank' },
    // dashboard
    {
        path: '/',
        element: <Index />,
    },

    {
        path: '/auth/login',
        element: <LoginCover />,
        layout: "blank",
    },
    {
        path: '/auth/register',
        element: <NewRegisterCover />,
        layout: "blank",
    },
    {
        path: '/auth/forgot-password',
        element: <ForgotPassword />,
        layout: "blank",
    },
    {
        path: '/auth/reset-password',
        element: <ResetPassword />,
        layout: "blank",
    },
    
    { path: '/calendar', element: <Calendar /> },
    { path: '/workspaces', element: <Workspaces /> },
    { path: '/notifications', element: <Notifications /> },
    { path: '/workspaces/:workspace/teams/:team/tasks/:id/edit', element: <EditTask /> },
    {
        path: '/tasklist',
        element: <TaskList />,
    },
    {
        path: '/tasks/create',
        element: <Navigate to="/tasklist?panel=create" replace />,
    },
    {
        path: '/tasks/edit/:id',
        element: <EditTask />,
    },
    {
        path: '/recyclebin',
        element: <RecycleBin />,
    },
    { path: '/slotsetting', element: <Navigate to="/?panel=hours" replace /> },
    { path: '/settings/profile', element: <Navigate to="/?panel=profile" replace /> },
];

export { routes };
