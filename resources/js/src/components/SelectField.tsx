import { Children, isValidElement, type ReactNode, type SelectHTMLAttributes } from 'react';
import Select, { type StylesConfig } from 'react-select';
import './SelectField.css';

type Option = { value: string; label: string; isDisabled: boolean };

export const selectStyles: StylesConfig<Option, false> = {
    menuPortal: base => ({ ...base, zIndex: 1500 }),
};

export default function SelectField({ children, value, onChange, id, disabled, className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
    const options: Option[] = Children.toArray(children).filter(isValidElement).map(child => {
        const option = child.props as { value: string; children: ReactNode; disabled?: boolean };
        return { value: String(option.value), label: Children.toArray(option.children).join(''), isDisabled: Boolean(option.disabled) };
    });
    return <Select
        inputId={id}
        aria-label={props['aria-label']}
        aria-describedby={props['aria-describedby']}
        isDisabled={disabled}
        options={options}
        value={options.find(option => option.value === String(value)) ?? null}
        onChange={option => {
            if (!option) return;
            const target = { value: option.value, name: props.name ?? '' };
            onChange?.({ target, currentTarget: target } as React.ChangeEvent<HTMLSelectElement>);
        }}
        className={'workspace-select ' + (className ?? '').split(/\s+/).filter(name => name !== 'form-select' && name !== 'form-input').join(' ')}
        classNamePrefix="workspace-select"
        styles={selectStyles}
        menuPortalTarget={document.body}
        menuPosition="fixed"
        menuPlacement="auto"
        isSearchable={options.length > 7}
    />;
}
