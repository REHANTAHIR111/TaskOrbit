import { Avatar, useAccountPhoto } from '../components/AccountPhoto';
import AccountAbsence from '../components/AccountAbsence';
import { useWorkspaceAccount } from '../components/Workspace';
import TaskOptions from './TaskOptions';
import WorkspaceRoles from './WorkspaceRoles';
import { useContext, useLayoutEffect, useCallback, useEffect, useState, useRef, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, Building2, CheckCircle2, ClipboardList, MailPlus, Network, Plus, UsersRound, X, Copy, KeyRound } from '../components/Icons';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import Swal from 'sweetalert2';
import Alerts from '../components/Alerts';
import SelectField from '../components/SelectField';
import { SetWorkspaceNavigation, FormSection, LoadError, PageHeading, ScreenLoading } from '../components/Workspace';
import { get, post } from './api/ApiCalls';
import WeeklyHours from './WeeklyHours';
import TeamTasks from './TeamTasks';
import TeamOverview from './TeamOverview';
import WorkspaceLink from '../components/WorkspaceLink';
import { QAQueue, WorkflowSettings } from '../components/TaskWorkflow';
import { NotificationPreferences } from './Notifications';
import './workspaces.css';

const sectionNames = {
    overview: 'Workspace overview', people: 'People', members: 'People & roles', structure: 'Departments & teams', hours: 'Scheduling & availability',
    tasks: 'Team tasks', activity: 'Activity', qa: 'QA queue', workflow: 'Workflow & QA', notifications: 'Notification settings',
    roles: 'Custom roles', 'task-options': 'Request forms',
};

type Member = { invite_team_id?: number; avatar_url?: string; id: number; first_name: string; last_name: string; role: string; status?: string };
type Team = { id: number; name: string; is_qa: boolean; can_manage: boolean; can_grant_members?: boolean; can_schedule?: boolean; can_assign?: boolean; can_view_all?: boolean; can_report?: boolean; permissions?: string[]; can_grant_lead: boolean; self_member_id?: number | null; members: Member[] };
type Department = { id: number; name: string; can_manage: boolean; can_grant_members?: boolean; can_schedule?: boolean; members: Member[]; teams: Team[] };
type Workspace = { id: number; name: string; role: string; status: string };
type Detail = { workspace: Workspace; role: string; can_schedule?: boolean; departments: Department[]; members: Member[]; activity?: { id: number; action: string; created_at: string; first_name: string; last_name: string }[] };

function MyPeopleProfile({ detail }: { detail: Detail }) {
    const { name } = useWorkspaceAccount();
    const photo = useAccountPhoto();
    const [away, setAway] = useState(false);
    const [tasks, setTasks] = useState<{ id: number; task_name: string; due_date?: string }[]>();
    const [error, setError] = useState(false);
    const account = localStorage.getItem('user_id');
    useEffect(() => {
        let version = 0;
        async function refresh() {
            if (!account) return;
            const request = ++version;
            const result = await get('getTask/' + account) as { data?: typeof tasks } | undefined;
            if (version !== request || account !== localStorage.getItem('user_id')) return;
            setError(!Array.isArray(result?.data));
            setTasks(result?.data?.slice(0, 5));
        }
        void refresh();
        window.addEventListener('taskorbit:data-changed', refresh);
        return () => { version++; window.removeEventListener('taskorbit:data-changed', refresh); };
    }, [account]);
    const teams = detail.departments.flatMap(group => group.teams.filter(team => team.members.some(member => String(member.id) === account)).map(team => ({ ...team, department: group.id })));
    return <>
        <header className="directory-profile">
            <Avatar name={name} source={photo} />
            <div><h2>{name}</h2><button type="button" onClick={() => setAway(true)}>Set out of office</button>
                <WorkspaceLink className="btn btn-primary" to="/settings/profile">Edit profile</WorkspaceLink>
            </div>
        </header>
        {away && <AccountAbsence close={() => setAway(false)} />}
        <div className="people-overview">
            <section><header><h3>My tasks</h3><Link to="/tasklist">View all tasks</Link></header>
                {tasks?.map(task => <Link key={task.id} to={'/tasks/edit/' + task.id}><span>{task.task_name}</span><small>{task.due_date}</small></Link>)}
                {error ? <p role="alert">Could not load tasks.</p> : tasks?.length === 0 && <p>No personal tasks yet.</p>}
            </section>
            <section><header><h3>My teams</h3></header>
                {teams.map(team => <Link key={team.id} to={'/workspaces?section=tasks&workspace=' + detail.workspace.id + '&department=' + team.department + '&team=' + team.id}>{team.name}</Link>)}
                {!teams.length && <p>No teams assigned.</p>}
            </section>
        </div>
    </>;
}

function PeopleDirectory({ detail, invite }: { detail: Detail; invite?: () => void }) {
    const [selected, setSelected] = useState<number>();
    const [query, setQuery] = useState('');
    const teams = detail.departments.flatMap(department => department.teams.map(team => ({ ...team, department })));
    const people = new Map(detail.members.filter(person => person.status !== 'pending').map(person => [person.id, person]));
    for (const team of teams) {
        for (const member of team.members) people.set(member.id, member);
    }
    const person = selected ? people.get(selected) : undefined;
    const matches = Array.from(people.values()).filter(member => (member.first_name + ' ' + member.last_name).toLowerCase().includes(query.trim().toLowerCase()));
    if (person) {
        const name = person.first_name + ' ' + person.last_name;
        const memberships = teams.filter(team => team.members.some(member => member.id === person.id));
        return <section className="workspace-people-directory">
            <button className="btn btn-outline-secondary" onClick={() => setSelected(undefined)}>← People</button>
            <header className="directory-profile"><Avatar name={name} source={person.avatar_url} /><div><h2>{name}</h2><small>{detail.workspace.name}</small></div></header>
            <h3>Teams</h3>
            <ul>{memberships.map(team => <li key={team.id}><Link to={'/workspaces?section=tasks&workspace=' + detail.workspace.id + '&department=' + team.department.id + '&team=' + team.id}>
                <strong>{team.name}</strong><small>{team.department.name}</small>
            </Link></li>)}</ul>
            {!memberships.length && <p>No shared teams.</p>}
        </section>;
    }
    return <section className="workspace-people-directory" aria-label="Workspace people">
        <MyPeopleProfile detail={detail} />
        <header><input className="form-input" type="search" placeholder="Search people" aria-label="Search people" value={query} onChange={event => setQuery(event.target.value)} />
            {invite && <button className="btn btn-primary" type="button" onClick={invite}>Invite people</button>}
        </header>
        <ul>{matches.map(member => {
            const name = member.first_name + ' ' + member.last_name;
            return <li key={member.id}><button type="button" onClick={() => setSelected(member.id)}>
                <Avatar name={name} source={member.avatar_url} />
                <span><strong>{name}</strong><small>{detail.departments.filter(group => group.members.some(item => item.id === member.id)).map(group => group.name).join(' · ') || detail.workspace.name}</small></span>
            </button></li>;
        })}</ul>
        {!matches.length && <p>{query ? 'No matching people.' : 'No people to show yet.'}</p>}
    </section>;
}

type Result<T> = { success: boolean; data?: T; message?: string; errors?: Record<string, string[]> };
type Save = (path: string, data: Record<string, unknown>) => Promise<boolean>;

function TeamHours({ workspace, department, team, scope = 'team', scopeId, selfMemberId, canManage, busy, save }: { workspace: number; department?: number; team?: number; scope?: 'workspace' | 'department' | 'team'; scopeId?: number; selfMemberId?: number | null; canManage: boolean; busy: boolean; save: Save }) {
    const path = `workspaces/${workspace}/schedule/${scope}/${scope === 'team' ? team : scopeId}`;
    const effectivePath = scope === 'team' ? `workspaces/${workspace}/departments/${department}/teams/${team}/schedule` : undefined;
    const memberPath = scope === 'team' && !canManage && selfMemberId ? `workspaces/${workspace}/teams/${team}/members/${selfMemberId}/schedule` : undefined;
    return <WeeklyHours title={memberPath ? 'My working hours' : scope === 'workspace' ? 'Workspace defaults' : scope === 'department' ? 'Department hours' : 'Team hours'} path={memberPath || (!canManage && effectivePath ? effectivePath : path)} effectivePath={canManage ? effectivePath : undefined} canManage={canManage} busy={busy} save={save} policySettings />;
}

function MemberHours({ workspace, team, busy, save }: { workspace: number; team: Team; busy: boolean; save: Save }) {
    const [memberId, setMemberId] = useState('');
    const member = team.members.find(item => String(item.id) === memberId) || team.members[0];
    if (!team.can_manage && !team.can_schedule) return null;
    return <div className="hours-member"><label className="workspace-picker">Team member<SelectField aria-label="Select member for individual hours" value={String(member?.id || '')} onChange={event => setMemberId(event.target.value)}>{team.members.map(item => <option key={item.id} value={String(item.id)}>{item.first_name} {item.last_name}</option>)}</SelectField></label>{member ? <WeeklyHours key={`${team.id}-${member.id}`} title={`${member.first_name} ${member.last_name}'s hours`} path={`workspaces/${workspace}/teams/${team.id}/members/${member.id}/schedule`} canManage busy={busy} save={save} /> : <p>Add team members before setting individual hours.</p>}</div>;
}

function NameForm({ label, onSave, busy, qa = false }: { label: string; onSave: (name: string, isQa: boolean) => Promise<boolean>; busy: boolean; qa?: boolean }) {
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        if (name && await onSave(name, data.has('qa'))) form.reset();
    };
    const kind = qa ? 'team' : label === 'Workspace name' ? 'workspace' : 'department';
    return <form onSubmit={submit} className="workspace-name-form">
        {kind !== 'workspace' && <header>
            <span className="workspace-entry-icon">{qa ? <UsersRound size={19} /> : <Network size={19} />}</span>
            <div><h3>New {kind}</h3><p>{qa ? 'Choose a name for this team and add members next.' : 'Create a department, then choose its people and teams.'}</p></div>
        </header>}
        <label>{label}<input className="form-input" name="name" placeholder={qa ? 'e.g. Frontend' : kind === 'workspace' ? 'e.g. Orbit Studio' : 'e.g. Engineering'} required maxLength={100} disabled={busy} /></label>
        {qa && <label className="workspace-qa-choice">
            <input type="checkbox" name="qa" disabled={busy} />
            <span><strong>QA review team</strong><small>This team checks submitted work</small></span>
        </label>}
        <button className="btn btn-primary" disabled={busy}>Create {kind} <ArrowRight size={16} /></button>
    </form>;
}

function Grants({ title, roster, directory, path, elevated, allowElevated, busy, save }: { title: string; roster: Member[]; directory: Member[]; path: string; elevated: string; allowElevated: boolean; busy: boolean; save: Save }) {
    const [user, setUser] = useState('');
    const [role, setRole] = useState('member');
    return <div className="space-y-3 border-t border-[var(--to-line)] pt-4"><h3 className="font-semibold">{title}</h3>
        {roster.length ? roster.map(member => <div className="flex flex-wrap items-center justify-between gap-2" key={member.id}>
            <span>{member.first_name} {member.last_name} <small>({member.role})</small></span>
            {(allowElevated || member.role !== elevated) && <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={async () => { const confirmation = await Swal.fire({ title: 'Remove from group?', text: `${member.first_name} ${member.last_name} will lose this group access.`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove member', cancelButtonText: 'Keep member', customClass: { popup: 'orbit-destructive' } }); if (confirmation.isConfirmed) void save(`${path}/${member.id}`, { role: 'remove' }); }}>Remove</button>}
        </div>) : <p>No members yet.</p>}
        <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (user) void save(`${path}/${user}`, { role }); }}>
            <label className="min-w-40 flex-1">Member<SelectField aria-label={`${title} member`} value={user} onChange={event => setUser(event.target.value)} disabled={busy}>
                <option value="" disabled>Select member</option>{directory.filter(member => member.status === 'active' && (allowElevated || !roster.some(item => item.id === member.id && item.role === elevated))).map(member => <option key={member.id} value={String(member.id)}>{member.first_name} {member.last_name}</option>)}
            </SelectField></label>
            <label className="min-w-32">Role<SelectField aria-label={`${title} role`} value={role} onChange={event => setRole(event.target.value)} disabled={busy}><option value="member">Member</option>{allowElevated && <option value={elevated}>{elevated === 'manager' ? 'Department manager' : 'Team lead'}</option>}</SelectField></label>
            <button className="btn btn-outline-secondary" disabled={busy || !user}>Save access</button>
        </form>
    </div>;
}

export default function Workspaces() {
    const location = useLocation();
    const navigate = useNavigate();
    const [items, setItems] = useState<Workspace[] | null>(null);
    const [selected, setSelected] = useState<number | null>(() => new URLSearchParams(location.search).has('choose') ? null : Number(new URLSearchParams(location.search).get('workspace')) || Number(window.sessionStorage.getItem('taskorbit.selected-workspace')) || null);
    const [record, setDetail] = useState<Detail | null>(null);
    const detail = record?.workspace.id === selected ? record : null;
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [invite, setInvite] = useState('');
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteTeam, setInviteTeam] = useState('');
    const [inviteError, setInviteError] = useState('');
    const addresses = Array.from(new Set(inviteEmail.split(/[,;\s]+/).filter(Boolean).map(item => item.toLowerCase())));
    useEffect(() => {
        setInviteTeam('');
        setInviteEmail('');
        setInviteError('');
        setInviteDialog(false);
        setInviteSent(null);
    }, [selected]);
    const [inviteDialog, setInviteDialog] = useState(false);
    const [inviteSent, setInviteSent] = useState<{ email: string; code: string } | null>(null);
    useEffect(() => {
        if (!inviteSent) return;
        const timeout = window.setTimeout(() => setInviteSent(null), 7000);
        return () => window.clearTimeout(timeout);
    }, [inviteSent]);
    const [busy, setBusy] = useState(false);
    const publishNavigation = useContext(SetWorkspaceNavigation);
    const query = new URLSearchParams(location.search);
    const section = query.get('section');
    const step = section && Object.prototype.hasOwnProperty.call(sectionNames, section) ? section as keyof typeof sectionNames : 'overview';
    const view = query.get('view');
    const departmentId = query.get('department');
    const teamId = query.get('team');
    const [hoursScope, setHoursScope] = useState<'team' | 'member' | 'workspace' | 'department'>('team');
    useEffect(() => {
        if (step === 'hours') setHoursScope(view === 'department' ? 'department' : 'team');
    }, [step, view, departmentId, teamId]);
    useEffect(() => {
        if (new URLSearchParams(location.search).has('choose')) { setSelected(null); setDetail(null); }
    }, [location.search]);
    useEffect(() => { const requested = Number(new URLSearchParams(location.search).get('workspace')); if (Number.isSafeInteger(requested) && requested > 0) setSelected(requested); }, [location.search]);
    useEffect(() => { if (selected) window.sessionStorage.setItem('taskorbit.selected-workspace', String(selected)); else window.sessionStorage.removeItem('taskorbit.selected-workspace'); }, [selected]);
    const loadSequence = useRef(0);
    const selectionVersion = useRef(0);
    useLayoutEffect(() => () => { selectionVersion.current++; }, [selected]);
    const load = useCallback(async () => {
        const sequence = ++loadSequence.current;
        const response = await get('workspaces') as Result<Workspace[]> | undefined;
        if (sequence !== loadSequence.current) return;
        if (!response?.success || !response.data) { setError('Unable to load workspaces.'); return; }
        setItems(response.data);
        if (selected) {
            if (!response.data.some(item => item.id === selected && item.status === 'active')) {
                setDetail(null);
                setSelected(null);
                setError('');
                setNotice('Your access to this workspace has been removed. You can choose another workspace or ask an admin for a new invitation.');
                return;
            }
            const record = await get(`workspaces/${selected}`) as Result<Detail> | undefined;
            if (sequence !== loadSequence.current) return;
            if (!record?.success || !record.data) { setDetail(null); setSelected(null); setError('Workspace unavailable or access changed.'); return; }
            setDetail(record.data);
        }
        setError('');
    }, [selected]);
    useEffect(() => { setDetail(null); void load(); return () => { loadSequence.current++; }; }, [load]);
    useEffect(() => { const refresh = () => { void load(); }; window.addEventListener('taskorbit:data-changed', refresh); return () => window.removeEventListener('taskorbit:data-changed', refresh); }, [load]);
    const run = async <T,>(path: string, data: Record<string, unknown>): Promise<Result<T> | undefined> => {
        const version = selectionVersion.current;
        setBusy(true); setError(''); setNotice('');
        try {
            const result = await post<Result<T>>(path, data);
            if (version !== selectionVersion.current) return;
            if (!result?.success) { setError(Object.values(result?.errors || {}).flat()[0] || result?.message || 'Unable to save. Please try again.'); return; }
            setNotice('Saved successfully.');
            await load();
            if (version === selectionVersion.current) return result;
        } finally { setBusy(false); }
    };
    const save: Save = async (path, data) => Boolean(await run(path, data));
    const admin = detail && ['owner', 'admin'].includes(detail.role);
    useEffect(() => {
        const query = new URLSearchParams(location.search);
        if (!admin || !query.has("invite") || String(detail?.workspace.id) !== String(selected)) return;
        setInviteDialog(true);
        query.delete("invite");
        navigate({ search: query.toString() }, { replace: true });
    }, [admin, selected, detail?.workspace.id, location.search, navigate]);
    const base = `workspaces/${selected}`;
    const department = departmentId ? detail?.departments.find(item => String(item.id) === departmentId)
        : teamId ? detail?.departments.find(item => item.teams.some(group => String(group.id) === teamId)) : detail?.departments[0];
    const team = teamId ? department?.teams.find(item => String(item.id) === teamId) : department?.teams[0];
    const unavailable = Boolean(detail && ['structure', 'hours', 'tasks', 'workflow', 'task-options'].includes(step) && ((departmentId && !department) || (teamId && !team)));
    const workspacePath = (next: keyof typeof sectionNames, tab = '', dept = department?.id, group: number | null = team?.id ?? null) => {
        const params = new URLSearchParams({ section: next, workspace: String(selected) });
        if (dept) params.set('department', String(dept));
        if (group) params.set('team', String(group));
        if (tab) params.set('view', tab);
        return '/workspaces?' + params;
    };
    const openStep = (next: keyof typeof sectionNames, tab = '') => navigate(workspacePath(next, tab));
    const chooseDepartment = (id: string) => {
        const hasTeams = detail?.departments.find(item => item.id === Number(id))?.teams.length;
        navigate(workspacePath(step, view === 'members' && !hasTeams ? '' : view || '', Number(id), null));
    };
    const chooseTeam = (id: string) => navigate(workspacePath(step, view || '', department?.id, Number(id)));
    const teamView = step === 'tasks' || (step === 'structure' && view === 'members') || (view === 'team' && ['hours', 'workflow', 'task-options'].includes(step));
    const departmentView = !teamView && (step === 'structure' || (step === 'hours' && view === 'department'));
    const pageTitle = teamView && team ? team.name : departmentView && department ? department.name : sectionNames[step];
    useLayoutEffect(() => {
        if (!detail || detail.workspace.id !== selected) return;
        publishNavigation({
            id: detail.workspace.id, name: detail.workspace.name, role: detail.role, department: department?.id, team: team?.id,
            departments: detail.departments.map(({ id, name, teams }) => ({ id, name, teams: teams.map(group => ({ id: group.id, name: group.name })) })),
        });
        return () => publishNavigation(null);
    }, [detail, selected, department, team, publishNavigation]);

    useEffect(() => { if (detail && step === 'roles' && detail.role !== 'owner') navigate(`/workspaces?section=overview&workspace=${detail.workspace.id}`, { replace: true }); }, [detail, step, navigate]);
    useEffect(() => { if (detail && !admin && (step === 'members' || step === 'activity')) { navigate(`/workspaces?section=structure&workspace=${detail.workspace.id}`, { replace: true }); } }, [detail, admin, step, navigate]);
    return <div className="workspace-flow">
        <PageHeading title={detail ? pageTitle : 'Workspaces'} description={detail ?
            <span className="workspace-path"><Link to={`/workspaces?section=overview&workspace=${detail.workspace.id}`}>{detail.workspace.name}</Link>
                {teamView && department && <> / <Link to={workspacePath('structure', '', department.id, null)}>{department.name}</Link></>}
                {' · '}{detail.role} access</span> : 'Work on your own, or create a workspace to collaborate with your team.'}
            actions={<><Link to="/" className="btn btn-outline-secondary">Personal overview</Link>
                {detail && <Link className="btn btn-outline-secondary" to="/workspaces?choose=1" onClick={() => setInvite('')}>Switch workspace</Link>}</>} />
        {error && <LoadError message={error} retry={() => void load()} />}{notice && <p role="status" className="orbit-notice">{notice}</p>}
        {inviteSent && <aside className="workspace-invite-confirmation" role="status"><MailPlus size={20} /><div><strong>Invite sent!</strong><p>Invitation email sent to {inviteSent.email}.</p><div><button type="button" onClick={() => { void navigator.clipboard.writeText(inviteSent.code).then(() => Alerts().coloredToast('success', 'Invitation code copied.')); }}><Copy size={14} /> Copy invite code</button><button type="button" onClick={() => { setInviteSent(null); openStep('members'); }}>View people <ArrowRight size={14} /></button></div></div><button type="button" className="orbit-icon-button" aria-label="Dismiss invitation confirmation" onClick={() => setInviteSent(null)}><X size={16} /></button></aside>}
        <Dialog open={inviteDialog && !!admin} onClose={() => !busy && setInviteDialog(false)} className="workspace-drawer workspace-invite-dialog">
            <div className="workspace-drawer-backdrop" />
            <DialogPanel className="workspace-drawer-panel">
                <header className="workspace-drawer-header">
                    <DialogTitle>Invite people to {detail?.workspace.name}</DialogTitle>
                    <button type="button" className="orbit-icon-button" aria-label="Close invitation" disabled={busy} onClick={() => setInviteDialog(false)}><X size={20} /></button>
                </header>
                <form className="workspace-drawer-body workspace-invite-dialog-body" onSubmit={async event => {
                    event.preventDefault();
                    if (busy || !addresses.length) return;
                    if (addresses.length > 5 || addresses.some(item => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(item))) {
                        setInviteError('Enter up to five valid email addresses.');
                        return;
                    }
                    const version = selectionVersion.current;
                    setBusy(true);
                    setInviteError('');
                    let sent = 0;
                    try {
                        for (const email of addresses) {
                            const result = await post<Result<{ code: string }>>(base + '/invitations/email', { email, team_id: inviteTeam || null });
                            if (version !== selectionVersion.current) return;
                            if (!result?.success || !result.data?.code) throw new Error(result?.message || 'Could not send invitation.');
                            sent++;
                            setInviteEmail(addresses.slice(sent).join(', '));
                            if (addresses.length === 1) setInviteSent({ email, code: result.data.code });
                        }
                        if (sent > 1) Alerts().coloredToast('success', sent + ' invitations sent.');
                        setInviteTeam('');
                        setInviteDialog(false);
                    } catch (reason) {
                        if (version === selectionVersion.current) setInviteError((sent ? sent + ' sent. ' : '') + (reason instanceof Error ? reason.message : 'Please try again.'));
                    } finally { setBusy(false); }
                }}>
                    <label htmlFor="workspace-invite-email">Email addresses</label>
                    <textarea id="workspace-invite-email" className="form-textarea" rows={3} value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="name@example.com, teammate@example.com" required disabled={busy} />
                    <label htmlFor="workspace-invite-team">Add to team after approval</label>
                    <SelectField id="workspace-invite-team" value={inviteTeam} disabled={busy} onChange={event => setInviteTeam(event.target.value)}>
                        <option value="">Workspace only</option>
                        {detail?.departments.flatMap(group => group.teams.map(team => <option key={team.id} value={team.id}>{group.name} / {team.name}</option>))}
                    </SelectField>
                    <p>Invite up to five people. Each invitation expires in seven days.</p>
                    {inviteError && <p role="alert">{inviteError}</p>}
                    <div className="workspace-invite-dialog-actions">
                        <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={() => setInviteDialog(false)}>Cancel</button>
                        <button type="submit" className="btn btn-primary" disabled={busy || !addresses.length}><MailPlus size={16} />{busy ? 'Sending…' : 'Send'}</button>
                    </div>
                </form>
            </DialogPanel>
        </Dialog>
        {!items ? <ScreenLoading /> : !selected ? <div className="workspace-welcome">
            <FormSection title="Your workspaces" description="Choose a workspace to continue.">
                {items.map(item => <div className="workspace-list-item" key={item.id}><span className="workspace-list-icon"><Building2 size={19} /></span><span className="workspace-list-copy"><strong>{item.name}</strong><small>{item.status === 'pending' ? 'Awaiting approval' : item.role}</small></span>{item.status === 'active' && <button type="button" className="btn btn-outline-secondary" onClick={() => { setSelected(item.id); setDetail(null); setInvite(''); const params = new URLSearchParams(location.search); params.delete('choose'); params.set('workspace', String(item.id)); navigate('/workspaces?' + params.toString()); }}>Open</button>}</div>)}
                {!items.length && <p>No workspaces yet. Create one or join with an invitation code.</p>}
            </FormSection>
            <div className="workspace-welcome-grid">
                <section className="workspace-entry">
                    <span className="workspace-entry-icon"><Building2 size={21} /></span>
                    <h2>Create a workspace</h2>
                    <p>Bring your departments and teams together in one place.</p>
                    <NameForm label="Workspace name" busy={busy} onSave={async name => { const response = await run<{ id: number }>('workspaces', { name }); if (response?.data) { setSelected(response.data.id); navigate(`/workspaces?section=members&workspace=${response.data.id}`); } return Boolean(response); }} />
                </section>
                <section className="workspace-entry">
                    <span className="workspace-entry-icon"><KeyRound size={21} /></span>
                    <h2>Join your team</h2>
                    <p>Enter your invitation code. An admin will review your request.</p>
                    <form className="workspace-name-form" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; const code = String(new FormData(form).get('code') || '').trim(); void save('workspaces/join', { code }).then(ok => { if (ok) form.reset(); }); }}>
                        <label>Invitation code<input name="code" className="form-input" placeholder="Paste your invitation code" required maxLength={48} disabled={busy} /></label>
                        <button className="btn btn-outline-secondary" disabled={busy}>Request access <ArrowRight size={16} /></button>
                    </form>
                </section>
            </div>
        </div> : !detail ? <ScreenLoading /> : <div className="workspace-flow-layout">
            <div className="workspace-step-content">
                {unavailable ? <div className="workspace-empty" role="status"><Network size={24} /><strong>Department or team unavailable</strong>
                    <p>Your access may have changed. Choose another department or team.</p>
                    <Link className="btn btn-outline-secondary" to={`/workspaces?workspace=${selected}&section=structure`}>Departments & teams</Link>
                </div> : <>
                {(step === 'structure' || step === 'tasks') && department && (detail.departments.length > 1 || (teamView && department.teams.length > 1)) && (
                    <div className="workspace-scope-switch">
                        {detail.departments.length > 1 && <label className="workspace-picker">Department
                            <SelectField value={String(department.id)} onChange={event => chooseDepartment(event.target.value)}>
                                {detail.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </SelectField>
                        </label>}
                        {teamView && department.teams.length > 1 && <label className="workspace-picker">Team
                            <SelectField value={String(team?.id)} onChange={event => chooseTeam(event.target.value)}>
                                {department.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                            </SelectField>
                        </label>}
                    </div>
                )}
                {departmentView && department && <nav className="workspace-section-tabs" aria-label="Department">
                    <Link aria-current={step === 'structure' && view !== 'people' ? 'page' : undefined} to={workspacePath('structure', '', department.id, null)}>Teams</Link>
                    <Link aria-current={view === 'people' ? 'page' : undefined} to={workspacePath('structure', 'people', department.id, null)}>People</Link>
                    {(department.can_manage || department.can_schedule) && <Link aria-current={step === 'hours' ? 'page' : undefined} to={workspacePath('hours', 'department', department.id, null)}>Working hours</Link>}
                </nav>}
                {teamView && team && <nav className="workspace-section-tabs" aria-label="Team">
                    <Link aria-current={step === 'tasks' ? 'page' : undefined} to={workspacePath('tasks')}>Tasks</Link>
                    <Link aria-current={step === 'structure' ? 'page' : undefined} to={workspacePath('structure', 'members')}>Members</Link>
                    <Link aria-current={step === 'hours' ? 'page' : undefined} to={workspacePath('hours', 'team')}>Availability</Link>
                    <Link aria-current={step === 'workflow' ? 'page' : undefined} to={workspacePath('workflow', 'team')}>Workflow & QA</Link>
                    <Link aria-current={step === 'task-options' ? 'page' : undefined} to={workspacePath('task-options', 'team')}>Request forms</Link>
                </nav>}
                {step === 'overview' && <TeamOverview workspace={detail.workspace.id} departments={detail.departments} activity={detail.activity} onOpenTeam={(department, team) => navigate(workspacePath('tasks', '', department, team))} />}
                {step === 'task-options' && <FormSection title="Request form team" description="Choose the team that will review incoming requests.">{department && <label className="workspace-picker">Department<SelectField value={String(department.id)} onChange={event => { chooseDepartment(event.target.value); }}>{detail.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{department && <label className="workspace-picker">Team<SelectField value={teamId === 'workspace-defaults' ? 'workspace-defaults' : String(team?.id || '')} onChange={event => chooseTeam(event.target.value)}>{department.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}<TaskOptions formsOnly key={`${detail.workspace.id}:${team?.id ?? 'workspace-defaults'}`} workspace={detail.workspace.id} team={teamId === 'workspace-defaults' ? undefined : team?.id} /></FormSection>}
                {step === 'roles' && detail.role === 'owner' && <WorkspaceRoles workspace={selected!} members={detail.members} departments={detail.departments} />}
                {step === 'people' && <PeopleDirectory key={detail.workspace.id} detail={detail} invite={admin ? () => setInviteDialog(true) : undefined} />}
                {step === 'members' && admin && <FormSection title="Members and roles" description="Invite people first, then approve their requests and choose their access.">
                    <div className="workspace-invite-guide"><span className="workspace-guide-icon"><MailPlus size={21} /></span><div><strong>How people join</strong><p>Generate a code and share it with one person. They sign up or log in, open Workspaces, and enter it under Join your team. Approve their request here, then assign their role. Each code is single-use and expires after 7 days. You can share a code or email an invitation directly.</p></div></div>
                    <div><button type="button" className="btn btn-primary" disabled={busy} onClick={() => { setBusy(true); setError(''); void post<Result<{ code: string }>>(`${base}/invitations`, {}).then(result => { if (result?.success && result.data?.code) { setInvite(result.data.code); Alerts().coloredToast('success', 'Invitation code created.'); } else Alerts().coloredToast('danger', result?.message || 'Could not create invitation code.'); }).finally(() => setBusy(false)); }}>Create invitation code</button></div>
                    <button type="button" className="btn btn-outline-secondary workspace-invite-trigger" onClick={() => setInviteDialog(true)}><MailPlus size={17} /> Invite by email</button>
                    {invite && <label className="block">Share this code privately<input className="form-input mt-1 w-full" value={invite} readOnly onFocus={event => event.currentTarget.select()} /></label>}
                    <div className="workspace-subheading"><h3>People</h3><span>{detail.members.length} total</span></div><p className="workspace-muted">Workspace roles control overall access. Manage department managers and team leads in Departments & teams.</p>
                    {!detail.members.length && <p>No members yet. Share an invitation code to get started.</p>}
                    {detail.members.map(member => <div className="workspace-member" key={member.id}><span className="workspace-avatar">{`${member.first_name?.[0] || ''}${member.last_name?.[0] || ''}`.toUpperCase()}</span><span className="workspace-list-copy"><strong>{member.first_name} {member.last_name}</strong><small>{member.status === 'pending' ? 'Awaiting approval' : member.role}</small></span><div className="workspace-member-actions">
                        {member.status === 'pending' && member.invite_team_id && <small>Team on approval · {detail.departments.flatMap(group => group.teams).find(item => item.id === member.invite_team_id)?.name || 'Unavailable'}</small>}
                    {member.status === 'pending' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(`${base}/members/${member.id}`, { action: 'approve' })}>Approve</button>}
                        {member.status === 'active' && (detail.role === 'owner' || member.role !== 'owner') && <SelectField aria-label={`Workspace role for ${member.first_name} ${member.last_name}`} value={member.role} disabled={busy} onChange={event => void save(`${base}/members/${member.id}`, { action: 'role', role: event.target.value })}><option value="member">Member</option><option value="admin">Admin</option>{detail.role === 'owner' && <option value="owner">Owner</option>}</SelectField>}
                        {(detail.role === 'owner' || member.role !== 'owner') && <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={async () => { const confirmation = await Swal.fire({ title: 'Remove workspace access?', text: `${member.first_name} ${member.last_name} will lose workspace access and all department and team grants.`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove access', cancelButtonText: 'Keep member', customClass: { popup: 'orbit-destructive' } }); if (confirmation.isConfirmed) void save(`${base}/members/${member.id}`, { action: 'revoke' }); }}>Remove</button>}
                    </div></div>)}
                </FormSection>}
                {step === 'structure' && <>
                    {!teamView && (admin || (department?.can_manage && view !== 'people')) && <div className="workspace-create-actions">
                        {admin && <details className="workspace-create" open={!department}>
                            <summary><Plus size={15} />New department</summary>
                            <NameForm label="New department name" busy={busy} onSave={async name => {
                                const result = await run<{ id: number }>(`${base}/departments`, { name });
                                if (result?.data?.id) navigate(workspacePath('structure', 'people', result.data.id, null));
                                return Boolean(result);
                            }} />
                        </details>}
                        {department?.can_manage && view !== 'people' && <details key={department.id} className="workspace-create" open={!department.teams.length}>
                            <summary><Plus size={15} />New team</summary>
                            <NameForm label="New team name" qa busy={busy} onSave={async (name, is_qa) => {
                                const result = await run<{ id: number }>(`${base}/departments/${department.id}/teams`, { name, is_qa });
                                if (result?.data?.id) navigate(workspacePath('structure', 'members', department.id, result.data.id));
                                return Boolean(result);
                            }} />
                        </details>}
                    </div>}
                    {!department ? <div className="workspace-empty"><Network size={24} /><strong>{admin ? 'Create your first department' : 'No departments yet'}</strong>
                        <p>{admin ? 'Group related teams in a department.' : 'Your workspace admin will add you to a department and team.'}</p></div> :
                    teamView && team ? <FormSection title="Team members" description="Manage membership and team leads within this department."
                        action={<Link className="btn btn-outline-secondary" to={workspacePath('structure', 'people', department.id, null)}>Department people</Link>}>
                        {team.can_manage || team.can_grant_members ?
                            <Grants key={team.id} title={`${team.name} members`} roster={team.members} directory={detail.members} path={`${base}/grants/team/${team.id}`} elevated="lead" allowElevated={team.can_grant_lead} busy={busy} save={save} />
                            : <p>{team.members.map(member => `${member.first_name} ${member.last_name}`).join(', ') || 'No team members yet.'}</p>}
                    </FormSection> : view === 'people' ? <FormSection title="Department people" description="Add approved workspace members and choose department managers.">
                        {department.can_manage || department.can_grant_members ?
                            <Grants key={department.id} title="Department members" roster={department.members} directory={detail.members} path={`${base}/grants/department/${department.id}`} elevated="manager" allowElevated={Boolean(admin)} busy={busy} save={save} />
                            : <p>{department.members.map(item => `${item.first_name} ${item.last_name}`).join(', ') || 'Your department membership is managed by an administrator.'}</p>}
                    </FormSection> : <>
                        <div className="workspace-subheading"><h3>Teams ({department.teams.length})</h3>
                            <Link className="btn btn-outline-secondary" to={workspacePath('structure', 'people', department.id, null)}><UsersRound size={16} />Department people ({department.members.length})</Link>
                        </div>
                        {department.teams.length ? <div className="workspace-team-grid">{department.teams.map(group => {
                            const leads = group.members.filter(person => person.role === 'lead');
                            return <article key={group.id} className="workspace-team-card">
                                <Link to={workspacePath('tasks', '', department.id, group.id)}>
                                    <span className="workspace-avatar">{group.name.slice(0, 2).toUpperCase()}</span>
                                    <strong>{group.name}</strong><ArrowRight size={17} />
                                </Link>
                                <p>{group.is_qa ? 'QA review team · ' : ''}{group.members.length} {group.members.length === 1 ? 'member' : 'members'}</p>
                                <footer><span>{leads.length ? 'Lead · ' + leads.map(person => `${person.first_name} ${person.last_name}`).join(', ') : department.name}</span>
                                    <Link to={workspacePath('structure', 'members', department.id, group.id)}>Members</Link>
                                </footer>
                            </article>;
                        })}</div> : <div className="workspace-empty"><UsersRound size={24} /><strong>No teams in this department yet</strong><p>{department.can_manage ? 'Create a team to start assigning work.' : 'Your manager can add teams here.'}</p></div>}
                    </>}
                </>}
                {step === 'hours' && <FormSection title="Working hours" description="Team hours apply unless a member has an individual schedule."
                    action={<WorkspaceLink className="hours-personal-link" to="/slotsetting">My personal working hours <ArrowRight size={14} /></WorkspaceLink>}>
                    <div className="hours-scope" role="group" aria-label="Working hours scope">
                        <button type="button" aria-pressed={hoursScope === 'team'} className={hoursScope === 'team' ? 'is-active' : ''} onClick={() => setHoursScope('team')}>{team?.self_member_id && !team.can_manage ? 'My working hours' : 'Team schedule'}</button>
                        {(team?.can_manage || team?.can_schedule) && <button type="button" aria-pressed={hoursScope === 'member'} className={hoursScope === 'member' ? 'is-active' : ''} onClick={() => setHoursScope('member')}>Individual hours</button>}
                        {(admin || detail.can_schedule) && <button type="button" aria-pressed={hoursScope === 'workspace'} className={hoursScope === 'workspace' ? 'is-active' : ''} onClick={() => setHoursScope('workspace')}>Workspace defaults</button>}
                        {(department?.can_manage || department?.can_schedule) && <button type="button" aria-pressed={hoursScope === 'department'} className={hoursScope === 'department' ? 'is-active' : ''} onClick={() => setHoursScope('department')}>Department defaults</button>}
                    </div>
                    <div className="hours-fields">
                        {hoursScope !== 'workspace' && detail.departments.length > 0 && <label className="workspace-picker">Department<SelectField aria-label="Select department for working hours" value={String(department?.id || '')} onChange={event => { chooseDepartment(event.target.value); setHoursScope('team'); }}>{detail.departments.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                        {(hoursScope === 'team' || hoursScope === 'member') && department && department.teams.length > 0 && <label className="workspace-picker">Team<SelectField aria-label="Select team for working hours" value={String(team?.id || '')} onChange={event => { chooseTeam(event.target.value); setHoursScope('team'); }}>{department.teams.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                        {hoursScope === 'workspace' && (admin || detail.can_schedule) && <TeamHours key={`workspace-${detail.workspace.id}`} workspace={detail.workspace.id} scope="workspace" scopeId={detail.workspace.id} canManage busy={busy} save={save} />}
                        {hoursScope === 'department' && department && (department.can_manage || department.can_schedule) && <TeamHours key={`department-${department.id}`} workspace={detail.workspace.id} scope="department" scopeId={department.id} canManage busy={busy} save={save} />}
                        {hoursScope === 'team' && department && team && <TeamHours key={`team-${team.id}`} workspace={detail.workspace.id} department={department.id} team={team.id} selfMemberId={team.self_member_id} canManage={Boolean(team.can_manage || team.can_schedule)} busy={busy} save={save} />}
                        {hoursScope === 'member' && team && (team.can_manage || team.can_schedule) && <MemberHours key={team.id} workspace={detail.workspace.id} team={team} busy={busy} save={save} />}
                    </div>
                    {(hoursScope === 'team' || hoursScope === 'member') && !team && <div className="workspace-empty"><UsersRound size={24} /><strong>No team available</strong><p>Ask a workspace admin to add you to a team, or create a team in Departments & Teams.</p></div>}
                </FormSection>}
                {step === 'tasks' && <>
                    {team ? <TeamTasks creationError={error} key={team.id} workspace={detail.workspace.id} team={team} busy={busy} save={save} create={async (path, data) => (await run<{ id: number }>(path, data))?.data?.id ?? null} onManageMembers={() => openStep('structure', 'members')} /> : <div className="workspace-empty"><ClipboardList size={24} /><strong>No team selected</strong><p>Ask a workspace admin to add you to a team, or create one in Departments & Teams.</p><button type="button" className="btn btn-outline-secondary" onClick={() => openStep('structure')}>Open departments & teams</button></div>}
                </>}
                {step === 'qa' && <QAQueue workspace={detail.workspace.id} />}
                {step === 'notifications' && <FormSection title="Notification preferences" description="Choose your updates and delivery channels for this workspace."><NotificationPreferences workspace={detail.workspace.id} /></FormSection>}
                {step === 'workflow' && <FormSection title="Team workflows" description="Publish versioned QA routing and completion rules.">{detail.departments.length > 0 && <label className="workspace-picker">Department<SelectField aria-label="Workflow department" value={String(department?.id || '')} onChange={event => { chooseDepartment(event.target.value); }}>{detail.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{department && department.teams.length > 0 && <label className="workspace-picker">Team<SelectField aria-label="Workflow team" value={String(team?.id || '')} onChange={event => chooseTeam(event.target.value)}>{department.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{team ? <WorkflowSettings key={team.id} workspace={detail.workspace.id} team={team.id} /> : <div className="qa-empty"><Network size={25} /><strong>No team available</strong><p>Create or join a team before setting up QA routing.</p></div>}</FormSection>}
                {step === 'activity' && admin && <FormSection title="Recent access activity" description="Review recent changes in this workspace.">{detail.activity?.length ? detail.activity.map(item => <div className="workspace-activity" key={item.id}><CheckCircle2 size={17} /><span>{item.first_name} {item.last_name} — {item.action.replace(/_/g, ' ')}<small>{item.created_at}</small></span></div>) : <p>No activity yet.</p>}</FormSection>}
                </>}
            </div>
        </div>}
    </div>;
}
