import { useDispatch } from 'react-redux';
import { setPageTitle } from '../../store/themeConfigSlice';
import React, { useEffect, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { post } from '../api/ApiCalls';
import Alerts from '../../components/Alerts';
import AuthFrame from '../../components/Layouts/AuthFrame';

const ResetPassword = () => {
    const [params] = useSearchParams();
    const navigate = useNavigate();
    const dispatch = useDispatch();
    useEffect(() => { dispatch(setPageTitle('Reset password')); }, [dispatch]);
    const { coloredToast } = Alerts();
    const token = params.get('token') || '';
    const email = params.get('email') || '';
    const [password, setPassword] = useState('');
    const [confirmation, setConfirmation] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (loading) return;
        if (!token || !email) {
            coloredToast('danger', 'This reset link is incomplete. Request a new password reset link.');
            return;
        }
        if (password !== confirmation) {
            coloredToast('danger', 'Your password confirmation does not match.');
            return;
        }
        setLoading(true);
        try {
            const response: any = await post('account/reset-password', {
                token, email, password, password_confirmation: confirmation,
            });
            if (response?.success) {
                coloredToast('success', response.message || 'Your password has been updated.');
                navigate('/auth/login', { replace: true, state: { passwordReset: true } });
            } else {
                coloredToast('danger', response?.message || 'This reset link is invalid or expired.');
            }
        } catch {
            coloredToast('danger', 'We could not update your password. Request a new reset link and try again.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthFrame title="Choose a new password" description={email ? `Set a new password for ${email}.` : 'Use the secure link from your password reset email.'} footer={<><Link to="/auth/login">Back to sign in</Link></>}>
            {!token || !email ? <div className="to-dashboard-notice">This reset link is missing information or is no longer valid. Request a new link to continue.</div> : (
                <form className="access-stack" onSubmit={submit}>
                    <div className="access-field"><label htmlFor="reset-password">New password</label><div className="access-input"><input id="reset-password" type={showPassword ? 'text' : 'password'} value={password} onChange={event => setPassword(event.target.value)} autoComplete="new-password" placeholder="Create a new password" minLength={6} maxLength={16} required/><button type="button"  aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} onClick={() => setShowPassword(!showPassword)}>{showPassword ? 'Hide' : 'Show'}</button></div><small className="to-field-hint">6–16 characters with uppercase, lowercase, number and special character.</small></div>
                    <div className="access-field"><label htmlFor="reset-confirm-password">Confirm new password</label><div className="access-input"><input id="reset-confirm-password" type="password" value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="new-password" placeholder="Re-enter your new password" required/></div></div>
                    <button className="access-submit" type="submit" disabled={loading}>{loading ? 'Updating password…' : 'Update password'}</button>
                </form>
            )}
        </AuthFrame>
    );
};

export default ResetPassword;
