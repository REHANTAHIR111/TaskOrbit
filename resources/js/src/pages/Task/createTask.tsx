import TaskVoice from '../../components/TaskVoice';
import { uploadTaskFile } from '../../components/uploadTaskFile';
import { TaskAdvancedDraft, type AdvancedValues } from '../../components/TaskAdvanced';
import DateField, { nonWorkingDate, enhanceDateInputs } from '../../components/DateField';
import SidebarIcon from '../../components/Layouts/SidebarIcon';
import { FormSection, LoadError, taskCreatedEvent } from '../../components/Workspace';
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { get, post } from '../api/ApiCalls';
import CreatableSelect from 'react-select/creatable';
import Alerts from '../../components/Alerts';
import SelectField from '../../components/SelectField';
import { Api } from '../api/Api';
import AttachmentPicker from '../../components/AttachmentPicker';

const CreateTask = ({ onClose, group }: { onClose: () => void; group?: { by: string; label: string; priority?: string; dueDate?: string } }) => {
    const { coloredToast } = Alerts();
    const completeOnCreate = group?.by === 'progress' && group.label === 'Completed';
    const overdue = group?.by === 'progress' && group.label === 'Overdue';
    const UserId = localStorage.getItem('user_id');

    const [saving, setSaving] = useState(false);
    const [failure, setFailure] = useState('');
    const [errors, setErrors] = useState<Record<string, string>>({});
    const mounted = useRef(true);
    const [name, setName] = useState<any>('');
    const [description, setDescription] = useState<any>('');
    const [advanced, setAdvanced] = useState<AdvancedValues>({});
    const [uploadProgress, setUploadProgress] = useState<number | null>(null);
    const datesEdited = useRef(false);
    const [voiceBusy, setVoiceBusy] = useState(false);
    const [voiceFile, setVoiceFile] = useState<File | null>(null);
    const [files, setFiles] = useState<File[]>([]);
    const [dueDate, setDueDate] = useState(group?.dueDate || '');
    const [hours, setHours] = useState<any>('');
    const [startDate, setStartDate] = useState<any>('');
    const [endDate, setEndDate] = useState<any>('');
    const [startTime, setStartTime] = useState<any>('');
    const [endTime, setEndTime] = useState<any>('');
    const [priority, setPriority] = useState<any>(() => group?.priority ? { value: group.priority, label: group.label.charAt(0).toUpperCase() + group.label.slice(1) } : null);
    const [status, setStatus] = useState<any>(false);
    const [scheduleMode, setScheduleMode] = useState<'loading' | 'unavailable' | 'automatic' | 'manual'>('loading');
    const [automaticAvailable, setAutomaticAvailable] = useState(false);
    const isSettingSaved = scheduleMode === 'automatic';
    const scheduleReady = isSettingSaved || scheduleMode === 'manual';
    const [priorityOptions, setPriorityOptions] = useState<any>([
        { value: 'low', label: 'Low' },
        { value: 'medium', label: 'Medium' },
        { value: 'high', label: 'High' },
    ]);

    const [datePolicy, setDatePolicy] = useState<any>(null);
    const [policyRevision, setPolicyRevision] = useState(0);
    useEffect(() => { const refresh = () => { setPolicyRevision(value => value + 1); getAndCheckData(true); }; window.addEventListener('taskorbit:data-changed', refresh); return () => window.removeEventListener('taskorbit:data-changed', refresh); }, [UserId]);
    useEffect(() => { let active = true; void get(`get_slot_setting/${UserId}`).then((result: any) => { if (active) setDatePolicy(result?.data || null); }); return () => { active = false; }; }, [UserId, policyRevision]);
    const blockedDate = (date: Date) => isSettingSaved && nonWorkingDate(datePolicy, date);
    // Use local calendar dates so the defaults are not shifted by UTC timezone conversion.
    const initializeDates = () => {
        const today = new Date();
        const formatLocalDate = (date: Date) => {
            const year = date.getFullYear();
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            return `${year}-${month}-${day}`;
        };

        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        if (overdue) {
            const yesterday = new Date(today);
            yesterday.setDate(today.getDate() - 1);
            setDueDate(toYmd(yesterday));
            setStartDate(toYmd(yesterday));
            setEndDate(toYmd(yesterday));
            return;
        }
        setStartDate(formatLocalDate(today));
        setEndDate(formatLocalDate(tomorrow));
    };

    useEffect(() => {
        getAndCheckData();
        initializeDates();
        mounted.current = true;
        return () => { mounted.current = false; };
    }, [UserId]);

    const getAndCheckData = (background = false) => {
        if (!background) setScheduleMode('loading');
        get(`task/create?user_id=${UserId}`).then((responseJson: any) => {
            if (typeof responseJson?.setting_filled !== 'boolean') {
                setScheduleMode(current => current === 'manual' ? current : 'unavailable');
                return;
            }
            setAutomaticAvailable(responseJson.setting_filled);
            setScheduleMode(current => current === 'manual' ? current : responseJson.setting_filled ? 'automatic' : 'manual');
        }).catch(() => setScheduleMode(current => current === 'manual' ? current : 'unavailable'));
    };

    const handleCreatePriority = (inputValue: string) => {
        const newPriority = {
            value: inputValue.toLowerCase().replace(/\s+/g, '_'),
            label: inputValue
        };
        setPriorityOptions([...priorityOptions, newPriority]);
        setPriority(newPriority);
        return newPriority;
    };

    async function submitData(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving || voiceBusy || !scheduleReady) return;
        const form = event.currentTarget;
        const nextErrors: Record<string, string> = {};
        if (!name.trim()) nextErrors.name = 'Enter a task name.';
        if (!Number.isFinite(Number(hours)) || Number(hours) <= 0) nextErrors.hours = 'Enter a duration greater than zero.';
        if (!startDate) nextErrors.startDate = 'Choose a start date.';
        if (!endDate || endDate < startDate) nextErrors.endDate = 'Choose an end date on or after the start date.';
        if (!isSettingSaved && !startTime) nextErrors.startTime = 'Choose a start time.';
        if (!isSettingSaved && !endTime) nextErrors.endTime = 'Choose an end time.';
        if (!isSettingSaved && startTime && endTime && startDate && endDate && `${endDate}T${endTime}` <= `${startDate}T${startTime}`) {
            nextErrors.endTime = 'Choose an end date and time after the start.';
        }
        setErrors(nextErrors);
        setFailure('');
        const firstInvalid = Object.keys(nextErrors)[0];
        if (firstInvalid) {
            (form.elements.namedItem(firstInvalid) as HTMLInputElement | null)?.focus();
            return;
        }

        const payload = {
            user_id: UserId,
            task_name: name,
            description,
            advanced,
            due_date: dueDate || null,
            priority: priority?.value,
            status: status ? '1' : '0',
            hour: hours,
            start_date: startDate,
            end_date: endDate,
            ...(!isSettingSaved && { schedule_mode: 'manual' }),
            ...(!isSettingSaved && { start_time: startTime, end_time: endTime }),
        };

        setSaving(true);
        try {
            const response = await post('task', payload);
            if (response?.success) {
                let failedFiles = 0;
                const taskId = response?.data?.task?.id;
                for (const file of voiceFile ? [...files, voiceFile] : files) {
                    if (!taskId) { failedFiles++; continue; }
                    try {
                        await uploadTaskFile(Number(taskId), file, progress => { if (mounted.current) setUploadProgress(progress); });
                    } catch { failedFiles++; }
                }
                let completionFailed = false;
                if (completeOnCreate) {
                    try { completionFailed = !taskId || !(await post(`task/${taskId}/completion`, { completed: true }))?.success; }
                    catch { completionFailed = true; }
                }
                if (mounted.current) onClose();
                window.dispatchEvent(new Event(taskCreatedEvent));
                coloredToast(failedFiles || completionFailed ? 'warning' : 'success', completionFailed ? 'Task created. Check its requirements before marking it complete.' : failedFiles ? `Task created, but ${failedFiles} file(s) failed to upload. Open the task to retry.` : response.message || 'Task created.');
            } else {
                setFailure(response?.message || 'Unable to create the task. Try again.');
            }
        } finally {
            setSaving(false);
        }
    }

    const fieldFeedback = (field: string) => errors[field] && (
        <small className="drawer-error" id={'create-' + field + '-error'}>{errors[field]}</small>
    );
    const fieldA11y = (field: string) => ({
        'aria-invalid': Boolean(errors[field]),
        'aria-describedby': errors[field] ? 'create-' + field + '-error' : undefined,
    });
    const editField = (field: string, setValue: (value: string) => void) => (event: ChangeEvent<HTMLInputElement>) => {
        setValue(event.target.value);
        if (errors[field]) setErrors(previous => ({ ...previous, [field]: '' }));
    };

    return (
        <form className="drawer-form" noValidate aria-busy={saving} onSubmit={submitData}>
            {scheduleMode === 'unavailable' && <LoadError message="Unable to check your scheduling settings." retry={getAndCheckData} />}
            {failure && <p className="drawer-error" role="alert">{failure}</p>}
            <FormSection title="Task details">
                <TaskVoice disabled={saving} onBusy={setVoiceBusy} onAttachment={setVoiceFile} onApply={draft => {
                    if (!name?.trim()) setName(draft.name);
                    if (draft.hours && !Number(hours)) setHours(draft.hours);
                    if (draft.priority && !priority?.value) setPriority({ value: draft.priority, label: draft.priority[0].toUpperCase() + draft.priority.slice(1) });
                    if (!datesEdited.current && !overdue && draft.startDate) {
                        setStartDate(draft.startDate);
                        setEndDate(draft.endDate);
                    }
                    if (draft.startTime && !startTime && !endTime) {
                        setScheduleMode('manual');
                        setStartTime(draft.startTime);
                        setEndTime(draft.endTime);
                    }
                    if (draft.dueDate && !dueDate) setDueDate(draft.dueDate);
                    if (!description?.trim().endsWith(draft.description)) setDescription([description?.trim(), draft.description].filter(Boolean).join('\n'));
                    setErrors(previous => ({ ...previous, name: '', ...(draft.hours ? { hours: '' } : {}) }));
                }} />
                {group && <p className="task-create-context">Adding to <strong>{group.label}</strong>
                    {completeOnCreate && ' · Completion will be requested after creation.'}
                    {overdue && ' · A past deadline is required. Existing scheduling rules apply.'}
                    {group.by === 'schedule' && group.label === 'Needs planning' && ' · This form requires a schedule. Tasks with allocated time appear in Scheduled.'}
                </p>}
                <div>
                    <label htmlFor="create-name">Task name <span className="drawer-error">*</span></label>
                    <input id="create-name" name="name" className="form-input" value={name}
                        onChange={editField('name', setName)} placeholder="What needs to be done?" required {...fieldA11y('name')} />
                    {fieldFeedback('name')}
                </div>

                <div className="task-field-row task-field-trio">
                    <div className="orbit-field-grid">
                        <div>
                            <label htmlFor="create-hours">Duration (hours) <span className="drawer-error">*</span></label>
                            <input id="create-hours" name="hours" type="number" step="any" min="0" className="form-input" value={hours}
                                onChange={editField('hours', setHours)} placeholder="e.g. 1.5" required {...fieldA11y('hours')} />
                            {fieldFeedback('hours')}
                        </div>
                        <div>
                            <label htmlFor="create-priority">Priority</label>
                            <CreatableSelect inputId="create-priority" options={priorityOptions} value={priority}
                                onChange={setPriority} onCreateOption={handleCreatePriority} placeholder="Set priority"
                                classNamePrefix="react-select" isClearable />
                        </div>
                    </div>
                    <div>
                        <label htmlFor="create-due-date">Due date (optional)</label>
                        <DateField id="create-due-date"  className="form-input" value={dueDate} onChange={event => setDueDate(event.target.value)} />
                    </div>
                </div>
                <label className="drawer-toggle">
                    <input type="checkbox" checked={status} onChange={event => setStatus(event.target.checked)} />
                    Enable task
                </label>
            </FormSection>
            <FormSection title="Schedule" description={isSettingSaved ? 'TaskOrbit will find time within your working hours.' : undefined}>
                <div className="task-field-row task-field-trio">
                    <div>
                        <label htmlFor="create-schedule-mode">Scheduling mode</label>
                        <SelectField id="create-schedule-mode" value={scheduleMode === 'manual' ? 'manual' : 'automatic'} onChange={event => { setScheduleMode(event.target.value as 'manual' | 'automatic'); setFailure(''); setErrors({}); }}>
                            <option value="manual">Manual scheduling</option>
                            <option value="automatic" disabled={!automaticAvailable}>Automatic scheduling</option>
                        </SelectField>
                        <small className="editor-muted">{scheduleMode === 'manual' ? 'Choose your time window directly. Working hours do not restrict manual scheduling.' : 'Automatic scheduling uses your active working hours.'}</small>
                    </div>
                    <div className="orbit-field-grid">
                        <div>
                            <label htmlFor="create-start-date">Start date</label>
                            <DateField isDateDisabled={blockedDate} id="create-start-date" name="startDate"  className="form-input" value={startDate}
                                onChange={event => { datesEdited.current = true; editField('startDate', setStartDate)(event); }} required {...fieldA11y('startDate')} />
                            {fieldFeedback('startDate')}
                        </div>
                        <div>
                            <label htmlFor="create-end-date">End date</label>
                            <DateField isDateDisabled={blockedDate} id="create-end-date" name="endDate"  className="form-input" min={startDate} value={endDate}
                                onChange={event => { datesEdited.current = true; editField('endDate', setEndDate)(event); }} required {...fieldA11y('endDate')} />
                            {fieldFeedback('endDate')}
                        </div>
                    </div>
                </div>
                {scheduleMode === 'manual' && <div className="orbit-field-grid">
                    <div>
                        <label htmlFor="create-start-time">Start time</label>
                        <input id="create-start-time" name="startTime" type="time" className="form-input" value={startTime}
                            onChange={editField('startTime', setStartTime)} required {...fieldA11y('startTime')} />
                        {fieldFeedback('startTime')}
                    </div>
                    <div>
                        <label htmlFor="create-end-time">End time</label>
                        <input id="create-end-time" name="endTime" type="time" className="form-input" value={endTime}
                            onChange={editField('endTime', setEndTime)} required {...fieldA11y('endTime')} />
                        {fieldFeedback('endTime')}
                    </div>
                </div>}
                {scheduleMode === 'loading' && <p role="status">Checking working hours…</p>}
            </FormSection>
            <div className="task-description-block">
                <div>
                    <label htmlFor="create-description">Description</label>
                    <textarea id="create-description" className="form-textarea" rows={3} value={description}
                        onChange={event => setDescription(event.target.value)} placeholder="Add details or instructions" />
                </div>
            </div>
                <section className="task-create-advanced"><div className="advanced-section-body"><TaskAdvancedDraft value={advanced} onChange={setAdvanced} onTemplate={template => { setName(template.definition.task_name || ''); setDescription(template.definition.description || ''); if (template.definition.duration_hours) setHours(String(template.definition.duration_hours)); }} /></div></section>
            <div className="task-file-block">                <AttachmentPicker files={files} onChange={setFiles} disabled={saving} />{uploadProgress !== null && <div className="advanced-upload-progress" role="progressbar" aria-label="File upload progress" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}><span>Uploading files {uploadProgress}%</span><i style={{ width: `${uploadProgress}%` }} /></div>}</div>
            <footer className="drawer-form-footer">
                <button type="button" className="btn btn-outline-secondary" disabled={saving} onClick={onClose}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving || voiceBusy || !scheduleReady}>{!saving && <SidebarIcon name="create" size={15} />}{saving ? 'Creating…' : 'Create task'}</button>
            </footer>
        </form>
    );
};

export default CreateTask;
import { toYmd } from '../dashboard/dashboardData';
