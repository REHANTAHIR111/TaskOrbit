import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Api } from '../pages/api/Api';

const errors: Record<string, string> = {
    unavailable: 'This sign-in option is not available yet. You can sign in with email.',
    expired: 'Your sign-in session expired. Please try again.',
    cancelled: 'Sign-in was cancelled. Choose an option to continue.',
    failed: 'We could not complete sign-in. Please try again or use email.',
    email_required: 'Allow access to your email address to continue, or create an account with email.',
    existing_account: 'An account already uses this email. Sign in with your password, or reset it using Forgot password.',
};

const providers = ['google', 'facebook'] as const;

export default function SocialSignIn() {
    const [params] = useSearchParams();
    const [available, setAvailable] = useState<{ google: boolean; facebook: boolean } | null>(null);
    const [leaving, setLeaving] = useState(false);
    const [failure, setFailure] = useState('');

    useEffect(() => {
        const abort = new AbortController();
        fetch(new URL('../auth/social/providers', Api), { signal: abort.signal, headers: { Accept: 'application/json' } })
            .then(async response => {
                if (!response.ok) throw new Error('Unavailable');
                const result = await response.json();
                if (!abort.signal.aborted) setAvailable({ google: result.google === true, facebook: result.facebook === true });
            })
            .catch(() => { if (!abort.signal.aborted) setAvailable({ google: false, facebook: false }); });
        return () => abort.abort();
    }, []);

    const reason = params.get('social_error');
    const message = failure || (reason ? errors[reason] || errors.failed : '');

    function signIn(provider: typeof providers[number]) {
        if (leaving) return;
        if (!available?.[provider]) {
            setFailure(errors.unavailable);
            return;
        }
        setLeaving(true);
        window.location.assign(new URL(`../auth/social/${provider}/redirect`, Api).href);
    }

    return (
        <div className="access-social">
            {message && <p className="access-error access-feedback" role="alert">{message}</p>}
            <div className="access-social-buttons" aria-label="Other sign-in options">
                {providers.map(provider => (
                    <button key={provider} type="button" className="access-social-button" disabled={!available || leaving} onClick={() => signIn(provider)}>
                        {provider === 'google' ? (
                            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                                <path fill="#4285f4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.51h3.24c1.89-1.74 2.98-4.3 2.98-7.36Z" />
                                <path fill="#34a853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.24-2.51c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.75-5.59-4.11H3.07v2.59A10 10 0 0 0 12 22Z" />
                                <path fill="#fbbc05" d="M6.41 13.93a6 6 0 0 1 0-3.86V7.48H3.07a10 10 0 0 0 0 9.04l3.34-2.59Z" />
                                <path fill="#ea4335" d="M12 5.96c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.48l3.34 2.59C7.2 7.71 9.4 5.96 12 5.96Z" />
                            </svg>
                        ) : (
                            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                                <path fill="#1877f2" d="M24 12a12 12 0 1 0-13.88 11.85v-8.38H7.08V12h3.04V9.36c0-3.01 1.8-4.68 4.55-4.68 1.32 0 2.7.24 2.7.24v2.96h-1.52c-1.5 0-1.97.93-1.97 1.88V12h3.35l-.54 3.47h-2.81v8.38A12 12 0 0 0 24 12Z" />
                            </svg>
                        )}
                        Continue with {provider === 'google' ? 'Google' : 'Facebook'}
                    </button>
                ))}
            </div>
            <div className="access-social-divider"><span>or continue with email</span></div>
        </div>
    );
}
