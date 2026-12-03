import { useEffect, useState, type FormEvent } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import AuthFrame from '../../components/Layouts/AuthFrame';
import SocialSignIn from '../../components/SocialSignIn';
import { setPageTitle } from '../../store/themeConfigSlice';
import { post } from '../api/ApiCalls';

type LoginResponse = {
    success: true;
    user_data: { id: number | string; name: string; email: string; phone_number?: string | null };
    token: string;
} | { success?: false };

export default function NewLoginCover() {
    const dispatch = useDispatch();
    const navigate = useNavigate();
    const { state } = useLocation();
    const [shown, setShown] = useState(false);
    const [pending, setPending] = useState(false);
    const [failure, setFailure] = useState('');

    useEffect(() => { dispatch(setPageTitle('Sign in')); }, [dispatch]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (pending) return;
        const data = new FormData(event.currentTarget);
        setPending(true);
        setFailure('');
        try {
            const response = await post<LoginResponse>('account/login', { email: String(data.get('email')).trim(), password: data.get('password') });
            if (response?.success === true && response.token) {
                localStorage.setItem('auth_token', response.token);
                localStorage.setItem('user_id', String(response.user_data.id));
                localStorage.setItem('username', response.user_data.name);
                localStorage.setItem('email', response.user_data.email);
                localStorage.setItem('phone_number', response.user_data.phone_number ?? '');
                navigate('/');
            } else {
                setFailure(response ? 'Check your email and password and try again.' : 'Sign-in is unavailable right now. Please try again.');
            }
        } catch {
            setFailure('Sign-in is unavailable right now. Please try again.');
        } finally {
            setPending(false);
        }
    }

    return (
        <AuthFrame title="Welcome back" description="Sign in to your TaskOrbit workspace." footer={<>New to TaskOrbit? <Link to="/auth/register">Create an account</Link></>}>
            {(state?.registered || state?.passwordReset) && <p className="to-auth-success" role="status">{state.registered ? 'Account created. Sign in to get started.' : 'Password updated. Sign in with your new password.'}</p>}
            <SocialSignIn />
            <form className="access-stack" onSubmit={submit} aria-busy={pending}>
                {failure && <p className="access-error" role="alert">{failure}</p>}
                <div className="access-field">
                    <label htmlFor="login-email">Email address</label>
                    <div className="access-input"><input id="login-email" name="email" type="email" autoComplete="username" required /></div>
                </div>
                <div className="access-field">
                    <label htmlFor="login-password">Password</label>
                    <div className="access-input">
                        <input id="login-password" name="password" type={shown ? 'text' : 'password'} autoComplete="current-password" required />
                        <button type="button" aria-label={shown ? 'Hide password' : 'Show password'} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>
                    </div>
                </div>
                <Link className="access-secondary-link" to="/auth/forgot-password">Forgot password?</Link>
                <button className="access-submit" type="submit" disabled={pending}>{pending ? 'Signing in…' : 'Sign in'}</button>
            </form>
        </AuthFrame>
    );
}
