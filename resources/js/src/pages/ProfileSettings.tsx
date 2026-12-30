import MyRoles from '../components/MyRoles';
import AccountPhoto from '../components/AccountPhoto';
import { useRealtimeForm } from '../components/Workspace';
import FontIcon from '../components/FontIcon';
import { faFloppyDisk } from '@fortawesome/free-regular-svg-icons';
import { useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import PhoneField, { normalizePhone, phoneError, phoneValueFromSaved } from '../components/PhoneField';
import { FormSection, PageHeading, useWorkspaceAccount } from '../components/Workspace';
import { get, post } from './api/ApiCalls';

type PhoneSaveResponse = { success?: boolean; phone_number?: string; message?: string; errors?: { phone_number?: string[] } };

export default function ProfileSettings() {
    const { name, email } = useWorkspaceAccount();
    const [phone, setPhone] = useState(() => phoneValueFromSaved(localStorage.getItem('phone_number') ?? ''));
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string>();
    const [feedback, setFeedback] = useState<{ message: string; success: boolean }>();
    const [saving, setSaving] = useState(false);
    const [savedPhone, setSavedPhone] = useState(() => normalizePhone(phone));
    const live = useRealtimeForm(async () => { const result: any = await get('account/session'); if (String(result?.user_data?.id) !== localStorage.getItem('user_id')) return; if (!result?.success) { setFeedback({ message: 'Unable to reload your profile.', success: false }); return; } const number = result.user_data?.phone_number || ''; localStorage.setItem('phone_number', number); setPhone(phoneValueFromSaved(number)); setSavedPhone(number); }, 'profile');
    const normalizedPhone = normalizePhone(phone);
    const changed = normalizedPhone !== savedPhone || (!savedPhone && Boolean(phone.number.trim()));

    if (!localStorage.getItem('user_id') || !email) return <Navigate to="/auth/login" replace />;

    const save = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (saving || !changed) return;
        setFeedback(undefined);
        const invalid = phoneError(phone);
        const number = normalizedPhone;
        setError(invalid);
        if (!number) {
            (event.currentTarget.elements.namedItem('phone_number') as HTMLInputElement | null)?.focus();
            return;
        }
        if (!password.trim()) {
            setFeedback({ message: 'Enter your current password to confirm this change.', success: false });
            (event.currentTarget.elements.namedItem('password') as HTMLInputElement | null)?.focus();
            return;
        }

        setSaving(true);
        try {
            const result = await post<PhoneSaveResponse>('account/profile/phone', { email, password, phone_number: number });
            if (!result?.success || typeof result.phone_number !== 'string') {
                setError(result?.errors?.phone_number?.[0]);
                setFeedback({ message: result?.message || 'Unable to save the phone number. Try again.', success: false });
                return;
            }

            live.markSaved(); localStorage.setItem('phone_number', result.phone_number);
            setPhone(phoneValueFromSaved(result.phone_number));
            setSavedPhone(result.phone_number);
            setPassword('');
            setFeedback({ message: 'Phone number saved.', success: true });
        } catch {
            setFeedback({ message: 'Unable to save the phone number. Try again.', success: false });
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="profile-settings">{live.notice}
            <PageHeading title="Profile" description="View your account details and update your mobile number." />
            <FormSection title="Your photo"><AccountPhoto name={name} /></FormSection>
            <FormSection title="Account details">
                <dl className="profile-details">
                    <div><dt>Name</dt><dd>{name}</dd></div>
                    <div><dt>Email address</dt><dd>{email}</dd></div>
                </dl>
            </FormSection>
            <FormSection title="My roles & access" description="Your active workspace roles and the teams or departments where they apply."><MyRoles /></FormSection>
            <FormSection title="Contact information" description="Confirm your current password to save a new number.">
                <form onSubmit={save} onChangeCapture={live.markDirty} onClickCapture={live.markDirty} noValidate aria-busy={saving}>
                    {feedback && <p className="profile-feedback" role={feedback.success ? 'status' : 'alert'}>{feedback.message}</p>}
                    <fieldset disabled={saving}>
                        <legend className="sr-only">Change mobile number</legend>
                        <PhoneField id="profile-phone" value={phone} error={error} onChange={value => {
                            setPhone(value);
                            setError(undefined);
                            setFeedback(undefined);
                        }} />
                        <label htmlFor="profile-password" className="mt-4">Current password</label>
                        <input id="profile-password" className="form-input" name="password" type="password" autoComplete="current-password"
                            required value={password} onChange={event => setPassword(event.target.value)} />
                    </fieldset>
                    <div className="orbit-editor-actions">
                        <button type="submit" className="btn btn-primary" disabled={saving || !changed}>{!saving && <FontIcon icon={faFloppyDisk} />}{saving ? 'Saving…' : 'Save mobile number'}</button>
                    </div>
                </form>
            </FormSection>
        </div>
    );
}
