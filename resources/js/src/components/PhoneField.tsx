import plans from '../../../phone-plans.json';
import Select from 'react-select';
import { publicAssetUrl } from '../runtimeConfig';
import './SelectField.css';
import './PhoneField.css';

type Region = keyof typeof plans;
export type PhoneValue = { region: Region; number: string };

const regions = (Object.keys(plans) as Region[]).sort((a, b) => plans[a].name.localeCompare(plans[b].name));
const countryOptions = regions.map(region => ({ value: region, label: plans[region].name + ' +' + plans[region].code }));

export function normalizePhone({ region, number }: PhoneValue) {
    const plan = plans[region];
    const compact = number.replace(/[\s().-]/g, '');
    const international = compact.startsWith('+') ? compact : compact.startsWith('00') ? '+' + compact.slice(2) : '';
    if (international && !international.startsWith('+' + plan.code)) return null;

    let national = international ? international.slice(plan.code.length + 1) : compact;
    if (!international && plan.trunk && national.startsWith(plan.trunk)) national = national.slice(plan.trunk.length);
    return new RegExp('^(?:' + plan.pattern + ')$').test(national) ? '+' + plan.code + national : null;
}

export function phoneValueFromSaved(number = ''): PhoneValue {
    const international = number.trim().replace(/^00/, '+');
    const candidates = regions.filter(key => international.startsWith('+' + plans[key].code));
    const region = candidates.find(key => normalizePhone({ region: key, number: international })) ?? candidates[0] ?? 'PK';
    return { region, number: formatPhone({ region, number }) };
}

function formatPhone(value: PhoneValue) {
    const normalized = normalizePhone(value);
    if (!normalized) return value.number;
    const plan = plans[value.region];
    const national = normalized.slice(plan.code.length + 1);
    let offset = 0;
    const groups = plan.groups.reduce((sum, size) => sum + size, 0) === national.length ? plan.groups : [national.length];
    const parts = groups.map(size => {
        const part = national.slice(offset, offset + size);
        offset += size;
        return part;
    });
    if (plan.trunk === '0') parts[0] = '0' + parts[0];
    return parts.join(' ');
}

export function phoneError(value: PhoneValue) {
    if (!value.number.trim()) return 'Enter your phone number.';
    if (normalizePhone(value)) return undefined;
    const plan = plans[value.region];
    return value.region === 'PK'
        ? 'Enter a valid Pakistani mobile number, with 11 digits starting with 03.'
        : 'Enter a valid number for ' + plan.name + '. Example: ' + plan.example + '.';
}

export default function PhoneField({ id, value, onChange, error }: {
    id: string;
    value: PhoneValue;
    onChange: (value: PhoneValue) => void;
    error?: string;
}) {
    const plan = plans[value.region];
    return (
        <div className="phone-field">
            <label htmlFor={id}>Mobile number</label>
            <div className="phone-control" data-invalid={Boolean(error)} dir="ltr">
                <div className="phone-country">
                    <Select options={countryOptions} value={countryOptions.find(option => option.value === value.region)}
                        aria-label="Country calling code" className="workspace-select" classNamePrefix="workspace-select"
                        onChange={option => { if (option) onChange({ ...value, region: option.value }); }}
                        styles={{ menuPortal: base => ({ ...base, zIndex: 1500 }), menu: base => ({ ...base, width: 'min(340px, calc(100vw - 32px))' }) }}
                        menuPortalTarget={document.body} menuPosition="fixed" menuPlacement="auto"
                        formatOptionLabel={option => <div className="phone-option"><img src={publicAssetUrl('flags/' + option.value.toLowerCase() + '.svg')} alt="" /><span>{plans[option.value].name}</span><small>+{plans[option.value].code}</small></div>}
                    />
                </div>
                <input id={id} name="phone_number" type="tel" inputMode="tel" autoComplete="tel-national" required
                    maxLength={40} value={value.number} placeholder={plan.example}
                    aria-invalid={Boolean(error)} aria-describedby={error ? id + '-error' : id + '-hint'}
                    onChange={event => {
                        const number = event.target.value;
                        onChange(/^\s*(?:\+|00)/.test(number) ? phoneValueFromSaved(number) : { ...value, number });
                    }}
                    onBlur={() => {
                        const number = formatPhone(value);
                        if (number !== value.number) onChange({ ...value, number });
                    }}
                />
            </div>
            {error ? <small id={id + '-error'} className="phone-error" role="alert">{error}</small>
                : <small id={id + '-hint'}>For example, {plan.example}</small>}
        </div>
    );
}
