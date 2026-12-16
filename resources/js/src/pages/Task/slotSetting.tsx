import { useRealtimeForm } from '../../components/Workspace';
import DateField, { nonWorkingDate, enhanceDateInputs } from '../../components/DateField';
import { FormSection, LoadError, ScreenLoading } from '../../components/Workspace';
import { useEffect, useState } from 'react';
import FontIcon from '../../components/FontIcon';
import { faSquarePlus, faSquareMinus, faFloppyDisk } from '@fortawesome/free-regular-svg-icons';
import { useTranslation } from 'react-i18next';
import { get, post } from '../api/ApiCalls';
import './availability.css';

const SlotSetting = () => {
    const { t } = useTranslation();
    const userId = localStorage.getItem('user_id');
    const live = useRealtimeForm(() => getData(), `personal-hours:${userId}`);
    const [loading, setLoading] = useState(true);
    const [loadFailed, setLoadFailed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveFeedback, setSaveFeedback] = useState<{ message: string; success: boolean }>();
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
        getData()
    }, [userId]);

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
        setSaveFeedback(undefined);
        const reportError = (message: string) => setSaveFeedback({ message, success: false });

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

                clearErrors();
            }

            if (!endWorkTime) {
                setErrors((prev) => ({
                    ...prev,
                    endWorkTime: true,
                }));

                clearErrors();

            }

            reportError('Choose at least one working day and enter both working times.');
            return;
        }

        if (startWorkTime >= endWorkTime) {
            setErrors((prev) => ({
                ...prev,
                startWorkTime: true,
                endWorkTime: true,
            }));
            reportError('End working time must be later than start working time.');
            return;
        }

        if (Boolean(startBreakTime) !== Boolean(endBreakTime)) {
            reportError('Enter both break times or leave both blank.');
            return;
        }

        if (startBreakTime && endBreakTime) {
            if (startBreakTime >= endBreakTime) {
                reportError('Break end time must be later than break start time.');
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

                reportError('Enter a date for each named holiday.');
                return;
            }

            if (holidays[i].holiday_date && !holidays[i].holiday_name) {
                holidayErrors[i].holiday_name = true;

                setErrors((prev) => ({
                    ...prev,
                    holidays: holidayErrors,
                }));
                clearErrors();

                reportError('Enter a name for each holiday date.');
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

                reportError('Choose a holiday date that is today or later.');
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
            if (responseJson?.success == true) {
                live.markSaved(); setSaveFeedback({ message: 'Working hours saved.', success: true });
                getData();
            } else {
                reportError(responseJson?.message || t('pleaseCheckDataAndTryAgain'));
            }
        })
        .catch(() => {
            reportError(t('pleaseCheckDataAndTryAgain'));
        })
        .finally(() => {
            setSaving(false);
        });
    }


    return (
        <>
            <div className="availability-editor">{live.notice}
                {loading && <ScreenLoading />}
                {loadFailed && <LoadError message="Unable to load working hours." retry={getData} />}
                {!loading && !loadFailed && (
                <form className="drawer-form" onChangeCapture={live.markDirty} onClickCapture={live.markDirty} noValidate aria-busy={saving} onSubmit={event => { event.preventDefault(); updateData(); }}>
                    <FormSection title="Working hours">
                        <label className="drawer-toggle">
                            <input type="checkbox" checked={status} onChange={event => setStatus(event.target.checked)} />
                            <span><strong>Automatic scheduling</strong><small>Use your availability when TaskOrbit schedules tasks.</small></span>
                        </label>
                    </FormSection>
                    <FormSection title="Working days">
                        <div className="availability-days" role="group" aria-label="Working days" aria-invalid={errors.workingDays}>
                            {daysData.map(day => {
                                const checked = workingDays.some((selected: typeof day) => selected.value === day.value);
                                return (
                                    <label key={day.value}>
                                        <input type="checkbox" aria-label={day.label} checked={checked} onChange={() => {
                                            setWorkingDays(checked ? workingDays.filter((item: typeof day) => item.value !== day.value) : [...workingDays, day].sort((a, b) => a.value - b.value));
                                            setErrors(previous => ({ ...previous, workingDays: false }));
                                        }} />
                                        <span aria-hidden="true">{day.label.slice(0, 3)}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </FormSection>
                    <FormSection title="Daily hours">
                        <div className="orbit-field-grid">
                            <div className="w-full">
                                <label htmlFor="start_work_time" className={`mb-1 ${errors.startWorkTime ? "!text-red-500" : ""}`}>Start time</label>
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
                                <label htmlFor="end_work_time" className={`mb-1 ${errors.endWorkTime ? "!text-red-500" : ""}`}>End time</label>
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
                        <button type="button" className="btn btn-outline-secondary" onClick={addHoliday}><FontIcon icon={faSquarePlus} /> Add holiday</button>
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
                                        <DateField
                                            id={`holiday-date-${index}`} 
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
                                                <FontIcon icon={faSquareMinus} />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </FormSection>
                    <footer className="drawer-form-footer">
                        {saveFeedback && <p className="availability-feedback" role={saveFeedback.success ? 'status' : 'alert'}>{saveFeedback.message}</p>}
                        <button type="submit" className="btn btn-primary" disabled={saving}>{!saving && <FontIcon icon={faFloppyDisk} />}{saving ? 'Saving…' : 'Save working hours'}</button>
                    </footer>
                </form>
                )}
            </div>
        </>
    );
};

export default SlotSetting;
