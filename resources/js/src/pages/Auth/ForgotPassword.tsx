import { useDispatch } from 'react-redux';
import { setPageTitle } from '../../store/themeConfigSlice';
import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { post } from '../api/ApiCalls';
import Alerts from '../../components/Alerts';
import AuthFrame from '../../components/Layouts/AuthFrame';

const ForgotPassword = () => {
    const dispatch = useDispatch();
    useEffect(() => { dispatch(setPageTitle('Forgot password')); }, [dispatch]);
    const { coloredToast } = Alerts();
    const [email, setEmail] = useState('');
    const [loading, setLoading] = useState(false);
    const [submitted, setSubmitted] = useState(false);

    const submit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (loading) return;
        if (!email.trim()) {
            coloredToast('danger', 'Enter the email address for your account.');
            return;
        }
        setLoading(true);
        try {
            const response: any = await post('account/forgot-password', { email: email.trim() });
            if (response?.success) {
                setSubmitted(true);
                coloredToast('success', response.message || 'If your account exists, a reset link is on its way.');
            } else {
                coloredToast('danger', response?.message || 'We could not send a reset link. Please try again.');
            }
        } catch {
            coloredToast('danger', 'We could not send a reset link right now. Please try again later.');
        } finally {
            setLoading(false);
        }
    };

    return (
        <AuthFrame title="Reset your password" description="Enter your account email to request a reset link." footer={<><Link to="/auth/login">Back to sign in</Link></>}>
            <form className="access-stack" onSubmit={submit}>
                <div className="access-field"><label htmlFor="forgot-email">Email address</label><div className="access-input"><input id="forgot-email" type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" placeholder="you@example.com" required /></div></div>
                <button className="access-submit" type="submit" disabled={loading}>{loading ? 'Sending link…' : 'Send reset link'}</button>
            </form>
            {submitted && <p className="to-auth-success" role="status">If an account matches that email, you’ll receive a password reset link shortly.</p>}
        </AuthFrame>
    );
};

export default ForgotPassword;
