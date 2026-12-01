import { useEffect, useState, type FormEvent, type HTMLInputTypeAttribute } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useNavigate } from 'react-router-dom';
import AuthFrame from '../../components/Layouts/AuthFrame';
import SocialSignIn from '../../components/SocialSignIn';
import PhoneField, { normalizePhone, phoneError, phoneValueFromSaved } from '../../components/PhoneField';
import { setPageTitle } from '../../store/themeConfigSlice';
import { post } from '../api/ApiCalls';

const fields = [
    { name: 'first_name', label: 'First name', autoComplete: 'given-name', type: 'text' },
    { name: 'last_name', label: 'Last name', autoComplete: 'family-name', type: 'text' },
    { name: 'email', label: 'Email address', autoComplete: 'email', type: 'email' },
    { name: 'phone_number', label: 'Mobile number', autoComplete: 'tel-national', type: 'tel' },
    { name: 'password', label: 'Password', autoComplete: 'new-password', type: 'password', hint: '6–16 characters with uppercase, lowercase, a number and one of @$!%*?&.' },
    { name: 'confirmation', label: 'Confirm password', autoComplete: 'new-password', type: 'password' },
] as const;

type Field = typeof fields[number]['name'];
type Errors = Partial<Record<Field, string>>;
type RegistrationResponse = Partial<Record<Field, string[]>> & { status?: string };

const initialValues = { first_name: '', last_name: '', email: '', password: '', confirmation: '' };
const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{6,16}$/;

export default function NewRegisterCover() {
    const navigate = useNavigate();
    const dispatch = useDispatch();
    const [values, setValues] = useState(initialValues);
    const [phone, setPhone] = useState(() => phoneValueFromSaved());
    const [errors, setErrors] = useState<Errors>({});
    const [visible, setVisible] = useState<Partial<Record<Field, boolean>>>({});
    const [submitting, setSubmitting] = useState(false);
    const [failure, setFailure] = useState('');

    useEffect(() => { dispatch(setPageTitle('Create account')); }, [dispatch]);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        if (submitting) return;
        const form = event.currentTarget;
        const { confirmation, ...payload } = values;
        payload.first_name = payload.first_name.trim();
        payload.last_name = payload.last_name.trim();
        payload.email = payload.email.trim();
        const next: Errors = {};
        for (const { name, label } of fields) {
            if (name !== 'phone_number' && !values[name].trim()) next[name] = `${label} is required.`;
        }
        if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.email)) next.email = 'Enter a valid email address.';
        next.phone_number = phoneError(phone);
        if (payload.password && !passwordPattern.test(payload.password)) next.password = 'Use the password format shown below.';
        if (confirmation && confirmation !== payload.password) next.confirmation = 'Passwords must match.';

        setFailure('');
        setErrors(next);
        const firstInvalid = fields.find(({ name }) => next[name]);
        if (firstInvalid) {
            (form.elements.namedItem(firstInvalid.name) as HTMLInputElement | null)?.focus();
            return;
        }

        setSubmitting(true);
        try {
            const response = await post<RegistrationResponse>('account/registeration', { ...payload, phone_number: normalizePhone(phone) });
            if (response?.status === 'success') {
                navigate('/auth/login', { replace: true, state: { registered: true } });
                return;
            }

            const serverErrors: Errors = {};
            for (const { name } of fields) {
                const message = response?.[name]?.[0];
                if (Array.isArray(response?.[name]) && typeof message === 'string') serverErrors[name] = message;
            }
            setErrors(serverErrors);
            setFailure(Object.keys(serverErrors).length ? 'Review the highlighted fields and try again.' : 'We could not create your account. Please try again.');
        } catch {
            setFailure('We could not create your account. Please try again.');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <AuthFrame title="Create your account" description="Set up your TaskOrbit workspace." footer={<>Already have an account? <Link to="/auth/login">Sign in</Link></>}>
            <SocialSignIn />
            <form onSubmit={submit} noValidate aria-busy={submitting}>
                {failure && <p className="access-error access-feedback" role="alert">{failure}</p>}
                <fieldset disabled={submitting} className="access-fields">
                    <legend className="access-visually-hidden">Account details</legend>
                    {fields.map(({ name, label, autoComplete, type, ...details }) => {
                        const id = `register-${name}`;
                        if (name === 'phone_number') {
                            return <PhoneField key={name} id={id} value={phone} error={errors.phone_number} onChange={value => {
                                setPhone(value);
                                setErrors(previous => ({ ...previous, phone_number: undefined }));
                            }} />;
                        }
                        const hint = 'hint' in details ? details.hint : undefined;
                        const describedBy = [errors[name] && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined;
                        const inputType: HTMLInputTypeAttribute = visible[name] ? 'text' : type;
                        return (
                            <div className="access-field" key={name}>
                                <label htmlFor={id}>{label}</label>
                                <div className="access-input">
                                    <input
                                        id={id}
                                        name={name}
                                        value={values[name]}
                                        onChange={({ target }) => {
                                            setValues({ ...values, [name]: target.value });
                                            setErrors({ ...errors, [name]: undefined, ...(name === 'password' && { confirmation: undefined }) });
                                        }}
                                        type={inputType}
                                        autoComplete={autoComplete}
                                        maxLength={name === 'first_name' || name === 'last_name' ? 255 : undefined}
                                        required
                                        aria-invalid={Boolean(errors[name])}
                                        aria-describedby={describedBy}
                                    />
                                    {type === 'password' && (
                                        <button type="button" onClick={() => setVisible({ ...visible, [name]: !visible[name] })} aria-label={`${visible[name] ? 'Hide' : 'Show'} ${label.toLowerCase()}`}>
                                            {visible[name] ? 'Hide' : 'Show'}
                                        </button>
                                    )}
                                </div>
                                {errors[name] && <small className="access-error" id={`${id}-error`}>{errors[name]}</small>}
                                {hint && <small id={`${id}-hint`}>{hint}</small>}
                            </div>
                        );
                    })}
                </fieldset>
                <button className="access-submit" type="submit" disabled={submitting}>{submitting ? 'Creating account…' : 'Create account'}</button>
            </form>
        </AuthFrame>
    );
}
