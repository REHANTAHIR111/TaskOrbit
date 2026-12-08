import Select from 'react-select';
import './SelectField.css';
import './AssigneePicker.css';

export type AssigneeMember = { id: number; first_name: string; last_name: string; email?: string };
type Option = { value: string; label: string; initials: string; email: string };

export default function AssigneePicker({ id, members, value, onChange, disabled, selfId }: { id: string; members: AssigneeMember[]; value: string; onChange: (id: string) => void; disabled?: boolean; selfId?: number | null }) {
    const options: Option[] = members.map(member => {
        const name = `${member.first_name || ''} ${member.last_name || ''}`.trim() || `Member #${member.id}`;
        return { value: String(member.id), label: name, email: member.email || '', initials: name.split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase() };
    });
    const self = selfId ? options.find(option => option.value === String(selfId)) : undefined;
    return <div className="assignee-picker">
        <div className="assignee-picker-heading"><label htmlFor={id}>Assignee</label>{self && self.value !== value && !disabled && <button type="button" className="assignee-picker-self" onClick={() => onChange(self.value)}>Assign to me</button>}</div>
        <Select<Option, false> inputId={id} aria-label="Assignee" className="workspace-select assignee-picker-select" classNamePrefix="workspace-select" options={options} value={options.find(option => option.value === value) || null} onChange={option => { if (option) onChange(option.value); }} isDisabled={disabled} isSearchable filterOption={(option, input) => `${option.data.label} ${option.data.email}`.toLowerCase().includes(input.trim().toLowerCase())} placeholder="Search name or email" noOptionsMessage={() => 'No matching team members'} menuPortalTarget={document.body} menuPosition="fixed" menuPlacement="auto" styles={{ menuPortal: base => ({ ...base, zIndex: 1500 }) }} formatOptionLabel={(option, meta) => <span className="assignee-option"><span className="assignee-avatar">{option.initials}</span><span className="assignee-identity"><span className="assignee-name">{option.label}</span>{meta.context === 'menu' && option.email && <small>{option.email}</small>}</span>{self && option.value === self.value && <small>You</small>}</span>} />
    </div>;
}
