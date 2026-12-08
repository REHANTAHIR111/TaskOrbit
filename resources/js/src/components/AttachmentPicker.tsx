import { useId } from 'react';
import { Paperclip } from 'lucide-react';
import './AttachmentPicker.css';

export default function AttachmentPicker({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled?: boolean }) {
    const id = useId();
    return <div className="attachment-picker"><label className="attachment-picker-label" htmlFor={id}>Attachments</label><label className="attachment-picker-control" htmlFor={id}><span className="attachment-picker-icon"><Paperclip size={17} /></span><span className="attachment-picker-copy"><strong>{files.length ? `${files.length} file${files.length === 1 ? '' : 's'} selected` : 'Choose files'}</strong><small>{files.length ? files.map(file => file.name).join(', ') : 'Images and documents · up to 10 MB each'}</small></span><span className="attachment-picker-action">Browse</span></label><input id={id} className="attachment-picker-input" type="file" multiple accept=".jpg,.jpeg,.png,.webp,.pdf,.txt,.doc,.docx,.xls,.xlsx" disabled={disabled} onChange={event => onChange(Array.from(event.target.files || []))} /></div>;
}
