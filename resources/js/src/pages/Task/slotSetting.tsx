import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { FormSection, LoadError, PageHeading, ScreenLoading } from '../../components/Workspace';
import { useEffect, useState } from 'react';
import { useDispatch } from 'react-redux';
import { setPageTitle } from '../../store/themeConfigSlice';
import IconSave from '../../components/Icon/IconSave';
import IconPlus from '../../components/Icon/IconPlus';
import IconMinus from '../../components/Icon/IconMinus';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { get, post } from '../api/ApiCalls';
import Alerts from '../../components/Alerts';
import './availability.css';

const SlotSetting = (props:any) => {
    const { t } = useTranslation();
    const userId = localStorage.getItem('user_id');
    const dispatch = useDispatch();
    const { coloredToast } = Alerts();
    const { id } = useParams();

    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [schedulingOpen, setSchedulingOpen] = useState(false);
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState<any>(false);
    const [workingDays, setWorkingDays] = useState<any>([]);
    const [startWorkTime, setStartWorkTime] = useState<any>('');
    const [endWorkTime, setEndWorkTime] = useState<any>('');
    const [startBreakTime, setStartBreakTime] = useState<any>('');
    const [endBreakTime, setEndBreakTime] = useState<any>('');
    const [holidays, setHolidays] = useState([
        {
            holiday_name: '',
            holiday_date: '',
        },
    ]);

    const [errors, setErrors] = useState({
        workingDays: false,
        startWorkTime: false,
        endWorkTime: false,
        startBreakTime: false,
        endBreakTime: false,
        holidays: [] as any[],
    });

    useEffect(() => {
        dispatch(setPageTitle('Working hours'));
        getData()
    }, [props]);

    const daysData = [
        { value: 1, label: 'Monday' },
        { value: 2, label: 'Tuesday' },
        { value: 3, label: 'Wednesday' },
        { value: 4, label: 'Thursday' },
        { value: 5, label: 'Friday' },
        { value: 6, label: 'Saturday' },
        { value: 7, label: 'Sunday' },
    ]


    const addHoliday = () => {
        setHolidays([
            ...holidays,
            {
                holiday_name: '',
                holiday_date: '',
            },
        ]);
    };

    const removeHoliday = (index: number) => {
        const data = [...holidays];
        data.splice(index, 1);
        setHolidays(data);
    };

    const updateHoliday = (
        index: number,
        field: string,
        value: string
    ) => {
        const data = [...holidays];
        data[index] = {
            ...data[index],
            [field]: value,
        };

        setHolidays(data);
    };

    const getData = () => {
        setLoading(true);
        setLoadFailed(false);
        get(`get_slot_setting/${userId}`).then((responseJson: any) => {
            if (!responseJson || !('data' in responseJson)) throw new Error('Invalid availability response');
            const edit = responseJson.data;

            // Working Days
            const selectedDays = edit?.working_days
                ? edit.working_days.split(',').map((day: string) => {
                    return daysData.find(
                        (item: any) => item.value === Number(day)
                    );
                }).filter(Boolean)
                : [];

            setWorkingDays(selectedDays);

            // Working Times
            setStartWorkTime(edit?.start_work_time || '');
            setEndWorkTime(edit?.end_work_time || '');

            // Break Times
            setStartBreakTime(edit?.start_break_time || '');
            setEndBreakTime(edit?.end_break_time || '');

            // Holidays
            setHolidays(
                edit?.holidays?.length
                    ? edit.holidays
                    : [
                        {
                            holiday_name: '',
                            holiday_date: '',
                        },
                    ]
            );

            // Status
            setStatus(edit?.status == 1);
        }).catch(() => setLoadFailed(true)).finally(() => setLoading(false));
    };

    const clearErrors = () => {
        setTimeout(() => {
            setErrors({
                workingDays: false,
                startWorkTime: false,
                endWorkTime: false,
                startBreakTime: false,
                endBreakTime: false,
                holidays: holidays.map(() => ({
                    holiday_name: false,
                    holiday_date: false,
                })),
            });
        }, 3000);
    };

    function updateData() {
        if (saving || loading || loadFailed) return;

        setErrors({
            workingDays: false,
            startWorkTime: false,
            endWorkTime: false,
            startBreakTime: false,
            endBreakTime: false,
            holidays: holidays.map(() => ({
                holiday_name: false,
                holiday_date: false,
            })),
        });

        if((!workingDays || workingDays.length === 0) || (!startWorkTime || !endWorkTime)){

            if (!workingDays || workingDays.length === 0) {
                coloredToast('danger', 'Please select Working Days.');
                setErrors((prev) => ({
                    ...prev,
                    workingDays: true,
                }));
                clearErrors();
            }

            if (!startWorkTime) {
                setErrors((prev) => ({
                    ...prev,
                    startWorkTime: true,
                }));
                coloredToast('danger', 'Start Working Time is required.');

                clearErrors();
            }

            if (!endWorkTime) {
                setErrors((prev) => ({
                    ...prev,
                    endWorkTime: true,
                }));

                clearErrors();

                coloredToast('danger', 'End Working Time is required.');
            }

            return;
        }

        if (startWorkTime >= endWorkTime) {
            setErrors((prev) => ({
                ...prev,
                startWorkTime: true,
                endWorkTime: true,
            }));
            coloredToast('danger', 'End Working Time must be greater than Start Working Time.');
            return;
        }

        if (Boolean(startBreakTime) !== Boolean(endBreakTime)) {
            coloredToast('danger', 'Enter both break times or leave both blank.');
            return;
        }

        if (startBreakTime && endBreakTime) {
            if (startBreakTime >= endBreakTime) {
                coloredToast('danger', 'Break End Time must be greater than Break Start Time.');
                return;
            }
        }

        const holidayErrors = holidays.map(() => ({
            holiday_name: false,
            holiday_date: false,
        }));


        for (let i = 0; i < holidays.length; i++) {
            if (holidays[i].holiday_name && !holidays[i].holiday_date) {
                holidayErrors[i].holiday_date = true;

                setErrors((prev) => ({
                    ...prev,
                    holidays: holidayErrors,
                }));
                clearErrors();

                coloredToast('danger', 'Holiday Date is required.');
                return;
            }

            if (holidays[i].holiday_date && !holidays[i].holiday_name) {
                holidayErrors[i].holiday_name = true;

                setErrors((prev) => ({
                    ...prev,
                    holidays: holidayErrors,
                }));
                clearErrors();

                coloredToast('danger', 'Holiday Name is required.');
                return;
            }

            if (
                holidays[i].holiday_date &&
                holidays[i].holiday_date < new Date().toISOString().split('T')[0]
            ) {
                holidayErrors[i].holiday_date = true;

                setErrors((prev) => ({
                    ...prev,
                    holidays: holidayErrors,
                }));
                clearErrors();

                coloredToast('danger', 'Past date is not allowed.');
                return;
            }
        }

        const userID = localStorage.getItem('user_id');

        setSaving(true);

        const sendData = {
            user_id: userID,
            working_days: workingDays.map((item: any) => item.value),
            start_work_time: startWorkTime,
            end_work_time: endWorkTime,
            start_break_time: startBreakTime,
            end_break_time: endBreakTime,
            holidays,
            status: status ? 1 : 0,
        };

        post('save_slot_setting', sendData).then((responseJson: any) => {
            if (responseJson.success == true) {
                coloredToast('success', responseJson?.message);
                getData();
            } else {
                coloredToast('danger', t('pleaseCheckDataAndTryAgain'));
            }
        })
        .catch(() => {
            coloredToast('danger', t('pleaseCheckDataAndTryAgain'));
        })
        .finally(() => {
            setSaving(false);
        });
    }


    return (
        <>
            <div className="orbit-editor">
                <PageHeading title="Working hours" description="Control when TaskOrbit can schedule work." actions={
                    <button className="btn" type="button" onClick={() => setSchedulingOpen(true)} disabled={loading || loadFailed}>
                        Scheduling preferences
                    </button>
                } />
                {loading && <ScreenLoading />}
                {loadFailed && <LoadError message="Unable to load working hours." retry={getData} />}
                {!loading && !loadFailed && (
                <div className="orbit-editor-grid">
                    <div className="orbit-editor-main">
                    <FormSection title="Working days" description="Choose the days that are available for work.">
                        <div className="availability-days" role="group" aria-label="Working days" aria-invalid={errors.workingDays}>
                            {daysData.map(day => {
                                const checked = workingDays.some((selected: typeof day) => selected.value === day.value);
                                return (
                                    <label key={day.value}>
                                        <input type="checkbox" checked={checked} onChange={() => {
                                            setWorkingDays(checked ? workingDays.filter((item: typeof day) => item.value !== day.value) : [...workingDays, day].sort((a, b) => a.value - b.value));
                                            setErrors(previous => ({ ...previous, workingDays: false }));
                                        }} />
                                        <span>{day.label.slice(0, 3)}</span>
                                        <span className="sr-only">{day.label.slice(3)}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </FormSection>
                    <FormSection title="Daily hours">
                        <div className="orbit-field-grid">
                            <div className="w-full">
                                <label htmlFor="start_work_time" className={`mb-1 ${errors.startWorkTime ? "!text-red-500" : ""}`}>Start Working Time</label>
                                <input
                                    id="start_work_time"
                                    type="time"
                                    name="start_work_time"
                                    value={startWorkTime}
                                    onChange={(e) => {
                                        setStartWorkTime(e.target.value);

                                        setErrors(prev => ({
                                            ...prev,
                                            startWorkTime: false,
                                        }));
                                    }}
                                    className={`form-input ${errors.startWorkTime ? '!border-red-500 !bg-red-50 !focus:ring-red-500 placeholder:!text-red-300' : 'border-gray-200'}`}
                                />
                            </div>
                            <div className="w-full">
                                <label htmlFor="end_work_time" className={`mb-1 ${errors.startWorkTime ? "!text-red-500" : ""}`}>End Working Time</label>
                                <input
                                    id="end_work_time"
                                    type="time"
                                    name="end_work_time"
                                    value={endWorkTime}
                                    onChange={(e: any) => {
                                        setEndWorkTime(e.target.value);
                                        setErrors(prev => ({
                                            ...prev,
                                            endWorkTime: false,
                                        }));
                                    }}
                                    className={`form-input ${errors.endWorkTime ? "!border !border-red-500 !rounded-md" : ""}`}
                                />
                            </div>
                        </div>
                    </FormSection>
                    <FormSection title="Break" description="Leave both times blank if you don’t want to reserve a break.">
                        <div className="orbit-field-grid">
                            <div className="w-full">
                                <label htmlFor="start_break_time" className={`mb-1`}>Break start time</label>
                                <input
                                    id="start_break_time"
                                    type="time"
                                    name="start_break_time"
                                    value={startBreakTime}
                                    onChange={(e: any) => { setStartBreakTime(e.target.value); }}
                                    className={`form-input`}
                                />
                            </div>
                            <div className="w-full">
                                <label htmlFor="end_break_time" className={`mb-1`}>Break end time</label>
                                <input
                                    id="end_break_time"
                                    type="time"
                                    name="end_break_time"
                                    value={endBreakTime}
                                    onChange={(e: any) => { setEndBreakTime(e.target.value); }}
                                    className={`form-input`}
                                />
                            </div>
                        </div>
                    </FormSection>
                    <FormSection title="Holidays" description="Exclude specific dates from automatic scheduling." action={
                        <button type="button" className="btn btn-outline-secondary" onClick={addHoliday}><IconPlus className="h-4 w-4" /> Add holiday</button>
                    }>
                        {holidays.map((item, index) => (
                            <div
                                className="orbit-holiday-row"
                                key={index}
                            >
                                <div>
                                    <label htmlFor={`holiday-name-${index}`} className={`mb-1 ${errors.holidays[index]?.holiday_name ? "!text-red-500" : ""}`}>Holiday</label>
                                    <input
                                        id={`holiday-name-${index}`} type="text"
                                        placeholder="Enter holiday name"
                                        value={item.holiday_name}
                                        className={`form-input ${
                                            errors.holidays[index]?.holiday_name
                                                ? "!border !border-red-500 !rounded-md"
                                                : ""
                                        }`}
                                        onChange={(e) => {
                                            updateHoliday(index, "holiday_name", e.target.value);

                                            setErrors((prev) => {
                                                const holidayErrors = [...prev.holidays];
                                                holidayErrors[index] = {
                                                    ...holidayErrors[index],
                                                    holiday_name: false,
                                                };

                                                return {
                                                    ...prev,
                                                    holidays: holidayErrors,
                                                };
                                            });
                                        }}
                                    />
                                </div>

                                <div>
                                    <label htmlFor={`holiday-date-${index}`} className={`mb-1 ${errors.holidays[index]?.holiday_date ? "!text-red-500" : ""}`}>Holiday Date</label>
                                    <div className="flex gap-2">
                                        <input
                                            id={`holiday-date-${index}`} type="date"
                                            min={new Date().toISOString().split("T")[0]}
                                            value={item.holiday_date}
                                            className={`form-input w-full ${
                                                errors.holidays[index]?.holiday_date
                                                    ? "!border !border-red-500 !rounded-md"
                                                    : ""
                                            }`}
                                            onChange={(e) => {
                                                updateHoliday(index, "holiday_date", e.target.value);

                                                setErrors((prev) => {
                                                    const holidayErrors = [...prev.holidays];
                                                    holidayErrors[index] = {
                                                        ...holidayErrors[index],
                                                        holiday_date: false,
                                                    };

                                                    return {
                                                        ...prev,
                                                        holidays: holidayErrors,
                                                    };
                                                });
                                            }}
                                        />

                                        {holidays.length > 1 && (
                                            <button
                                                type="button"
                                                aria-label={`Remove holiday ${index + 1}`} className="btn btn-danger"
                                                onClick={() => removeHoliday(index)}
                                            >
                                                <IconMinus />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </FormSection>
                    </div>
                    <aside className="orbit-editor-aside">
                        <FormSection title="Scheduling preferences">
                            <p>Automatic scheduling is <strong>{status ? 'enabled' : 'disabled'}</strong>.</p>
                            <button type="button" className="btn" onClick={() => setSchedulingOpen(true)}>Change preferences</button>
                        </FormSection>
                        <FormSection title="Save changes">                        <div className="orbit-editor-actions">
                            <button
                                type="button"
                                className="btn btn-primary"
                                onClick={updateData}
                                disabled={saving}
                            >
                                {saving ? (
                                    <>
                                        <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent"></span>
                                        Saving...
                                    </>
                                ) : (
                                    <>
                                        <IconSave className="ltr:mr-2 rtl:ml-2 shrink-0" />
                                        Save
                                    </>
                                )}
                            </button>
                        </div>
                        </FormSection>
                    </aside>
                </div>
                )}
                <Dialog open={schedulingOpen} onClose={setSchedulingOpen} className="orbit-drawer availability-drawer">
                    <DialogPanel className="availability-panel">
                        <header>
                            <DialogTitle>Scheduling preferences</DialogTitle>
                            <button type="button" aria-label="Close scheduling preferences" onClick={() => setSchedulingOpen(false)}>×</button>
                        </header>
                        <label className="availability-toggle">
                            <input type="checkbox" checked={status} onChange={event => setStatus(event.target.checked)} />
                            <span><strong>Use my availability</strong><small>Apply working hours, breaks and holidays when automatically scheduling tasks.</small></span>
                        </label>
                        <button type="button" className="availability-done" onClick={() => setSchedulingOpen(false)}>Done</button>
                        <small>Use Save changes to apply your preferences.</small>
                    </DialogPanel>
                </Dialog>
            </div>
        </>
    );
};

export default SlotSetting;
