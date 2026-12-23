import TaskOptions from './TaskOptions';
import WorkspaceRoles from './WorkspaceRoles';
import { useCallback, useEffect, useState, useRef, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, LayoutDashboard, Bell, Building2, CalendarClock, CheckCircle2, ClipboardList, History, MailPlus, Network, UsersRound, X, Copy } from 'lucide-react';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import Swal from 'sweetalert2';
import Alerts from '../components/Alerts';
import SelectField from '../components/SelectField';
import { FormSection, LoadError, PageHeading, ScreenLoading } from '../components/Workspace';
import { get, post } from './api/ApiCalls';
import WeeklyHours from './WeeklyHours';
import TeamTasks from './TeamTasks';
import TeamOverview from './TeamOverview';
import WorkspaceLink from '../components/WorkspaceLink';
import { QAQueue, WorkflowSettings } from '../components/TaskWorkflow';
import { NotificationPreferences } from './Notifications';
import './workspaces.css';

type Member = { id: number; first_name: string; last_name: string; role: string; status?: string };
type Team = { id: number; name: string; is_qa: boolean; can_manage: boolean; can_grant_members?: boolean; can_schedule?: boolean; can_assign?: boolean; can_view_all?: boolean; can_report?: boolean; permissions?: string[]; can_grant_lead: boolean; self_member_id?: number | null; members: Member[] };
type Department = { id: number; name: string; can_manage: boolean; can_grant_members?: boolean; can_schedule?: boolean; members: Member[]; teams: Team[] };
type Workspace = { id: number; name: string; role: string; status: string };
type Detail = { workspace: Workspace; role: string; can_schedule?: boolean; departments: Department[]; members: Member[]; activity?: { id: number; action: string; created_at: string; first_name: string; last_name: string }[] };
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
    return <div className="space-y-3"><label className="workspace-picker">Customize an individual member<SelectField aria-label="Select member for individual hours" value={String(member?.id || '')} onChange={event => setMemberId(event.target.value)}>{team.members.map(item => <option key={item.id} value={String(item.id)}>{item.first_name} {item.last_name}</option>)}</SelectField></label>{member ? <WeeklyHours key={`${team.id}-${member.id}`} title={`${member.first_name} ${member.last_name}'s hours`} path={`workspaces/${workspace}/teams/${team.id}/members/${member.id}/schedule`} canManage busy={busy} save={save} /> : <p>Add team members before setting individual hours.</p>}</div>;
}

function NameForm({ label, onSave, busy, qa = false }: { label: string; onSave: (name: string, isQa: boolean) => Promise<boolean>; busy: boolean; qa?: boolean }) {
    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        const name = String(data.get('name') || '').trim();
        if (name && await onSave(name, data.has('qa'))) form.reset();
    };
    return <form onSubmit={submit} className="workspace-name-form flex flex-wrap items-end gap-2"><label className="flex-1">{label}<input className="form-input mt-1 w-full" name="name" required maxLength={100} disabled={busy} /></label>{qa && <label className="workspace-qa-choice"><input type="checkbox" name="qa" disabled={busy} /><span><strong>QA review team</strong><small>This team checks submitted work</small></span></label>}<button className="btn btn-outline-secondary" disabled={busy}>{label === 'Workspace name' ? 'Create workspace' : label === 'New department name' ? 'Create department' : 'Create team'}</button></form>;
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
    const [detail, setDetail] = useState<Detail | null>(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [invite, setInvite] = useState('');
    const [inviteEmail, setInviteEmail] = useState('');
    const [inviteDialog, setInviteDialog] = useState(false);
    const [inviteSent, setInviteSent] = useState<{ email: string; code: string } | null>(null);
    useEffect(() => {
        if (!inviteSent) return;
        const timeout = window.setTimeout(() => setInviteSent(null), 7000);
        return () => window.clearTimeout(timeout);
    }, [inviteSent]);
    const [busy, setBusy] = useState(false);
    const [step, setStep] = useState<'overview' | 'members' | 'structure' | 'hours' | 'tasks' | 'activity' | 'qa' | 'workflow' | 'notifications' | 'roles' | 'task-options'>('overview');
    const [departmentId, setDepartmentId] = useState('');
    const [teamId, setTeamId] = useState('');
    const restoredTeamLocation = useRef('');
    useEffect(() => {
        if (!detail || restoredTeamLocation.current === location.key) return;
        const requested = new URLSearchParams(location.search).get('team');
        restoredTeamLocation.current = location.key;
        if (!requested) return;
        const department = detail.departments.find(item => item.teams.some(team => String(team.id) === requested));
        if (department) { setDepartmentId(String(department.id)); setTeamId(requested); }
    }, [detail, location.key, location.search]);
    const [structureView, setStructureView] = useState<'departments' | 'teams'>('departments');
    const [hoursScope, setHoursScope] = useState<'team' | 'member' | 'workspace' | 'department'>('team');
    useEffect(() => { const value = new URLSearchParams(location.search).get('section'); if (new URLSearchParams(location.search).has('choose')) { setSelected(null); setDetail(null); } if (value && ['overview', 'members', 'structure', 'hours', 'tasks', 'activity', 'qa', 'workflow', 'notifications', 'roles', 'task-options'].includes(value)) setStep(value as typeof step); else if (!value) setStep('overview'); }, [location.search]);
    useEffect(() => { const requested = Number(new URLSearchParams(location.search).get('workspace')); if (Number.isSafeInteger(requested) && requested > 0) setSelected(requested); }, [location.search]);
    useEffect(() => { if (selected) window.sessionStorage.setItem('taskorbit.selected-workspace', String(selected)); else window.sessionStorage.removeItem('taskorbit.selected-workspace'); }, [selected]);
    const loadSequence = useRef(0);
    const load = useCallback(async () => {
        const sequence = ++loadSequence.current;
        const response = await get('workspaces') as Result<Workspace[]> | undefined;
        if (sequence !== loadSequence.current) return;
        if (!response?.success || !response.data) { setError('Unable to load workspaces.'); return; }
        setItems(response.data);
        if (selected) {
            if (!response.data.some(item => item.id === selected)) {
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
        setBusy(true); setError(''); setNotice('');
        try {
            const result = await post<Result<T>>(path, data);
            if (!result?.success) { setError(Object.values(result?.errors || {}).flat()[0] || result?.message || 'Unable to save. Please try again.'); return; }
            setNotice('Saved successfully.');
            await load();
            return result;
        } finally { setBusy(false); }
    };
    const save: Save = async (path, data) => Boolean(await run(path, data));
    const admin = detail && ['owner', 'admin'].includes(detail.role);
    useEffect(() => { if (selected) window.dispatchEvent(new CustomEvent('taskorbit:workspace-access', { detail: { workspace: selected, role: detail?.role || '' } })); }, [selected, detail]);
    const base = `workspaces/${selected}`;
    const department = detail?.departments.find(item => String(item.id) === departmentId) || detail?.departments[0];
    const team = department?.teams.find(item => String(item.id) === teamId) || department?.teams[0];
    const steps = [
        { id: 'overview' as const, label: 'Overview', icon: LayoutDashboard, hint: 'Your workspace at a glance' },
        ...(admin ? [{ id: 'members' as const, label: 'People & roles', icon: UsersRound, hint: 'Invite and approve' }] : []),
        ...(detail?.role === 'owner' ? [{ id: 'roles' as const, label: 'Custom roles', icon: UsersRound, hint: 'Define scoped permissions' }] : []),
        { id: 'structure' as const, label: 'Departments & teams', icon: Network, hint: 'Organize your people' },
        { id: 'hours' as const, label: 'Scheduling & availability', icon: CalendarClock, hint: 'Set availability' },
        { id: 'task-options' as const, label: 'Request forms', icon: ClipboardList, hint: 'Collect and review requests' },
        { id: 'workflow' as const, label: 'Workflow & QA rules', icon: Network, hint: 'Choose how QA works' },
        { id: 'tasks' as const, label: 'Team tasks', icon: ClipboardList, hint: 'Assign work' },
        { id: 'qa' as const, label: 'QA queue', icon: CheckCircle2, hint: 'Review and hand over' },
        { id: 'notifications' as const, label: 'Notifications', icon: Bell, hint: 'Updates and delivery' },
        ...(admin ? [{ id: 'activity' as const, label: 'Activity', icon: History, hint: 'Review changes' }] : []),
    ];
    const guide: Record<string, { title: string; description: string; flow: string }> = {
        overview: { title: 'Workspace overview', description: 'Assignments, team structure and workload within your permitted scope.', flow: '' },
        members: { title: 'Bring your people into this workspace', description: 'Share an invitation code, approve the request, then choose Member or Admin access.', flow: 'Invite → Approve → Add to a team' },
        'task-options': { title: 'Request intake', description: 'Collect and review team requests. Fields and templates are configured directly inside task drawers.', flow: 'Choose team → Publish form → Review requests' },
        roles: { title: 'Build roles around your workflow', description: 'Define supported permissions and grant them within a team or department.', flow: 'Create role → Preview permissions → Grant scope' },
        structure: { title: 'Put people in the right team', description: 'A department groups related teams. Add approved people to a department, then to a team.', flow: 'Workspace → Department → Team → Person' },
        hours: { title: 'Choose when work can be scheduled', description: 'Set shared hours once. Keep teams on Inherit, and only add an individual override when someone works different hours.', flow: 'Shared hours → Team hours → Individual exceptions' },
        workflow: { title: 'Decide how a task gets reviewed', description: 'Choose the team doing the work, its QA team, and whether approval should complete the task.', flow: 'Developer → QA review → Approval → Completion' },
        tasks: { title: 'Give someone a clear piece of work', description: 'Choose a team, create a task and pick its assignee. Automatic scheduling finds free time within their working hours.', flow: 'Choose team → Create task → Assign person' },
        qa: { title: 'Move work through review', description: 'Developers submit ready work. QA assigns a reviewer, requests changes or approves. The original developer stays assigned.', flow: 'Ready → In review → Changes or approval → Complete' },
        activity: { title: 'See who changed what', description: 'Review workspace changes and task handovers with the person and time recorded.', flow: 'Action → Person → Time' },
        notifications: { title: 'Notifications', description: 'Choose assignment, deadline and review updates for this workspace.', flow: 'Bell → Settings → Your workspace' },
    };
    const setupSteps = steps.filter(item => ['members', 'roles', 'task-options', 'structure', 'hours', 'workflow', 'notifications'].includes(item.id));
    const workSteps = steps.filter(item => ['overview', 'tasks', 'qa', 'activity'].includes(item.id));
    useEffect(() => { if (detail && step === 'roles' && detail.role !== 'owner') navigate(`/workspaces?section=overview&workspace=${detail.workspace.id}`, { replace: true }); }, [detail, step, navigate]);
    useEffect(() => { if (detail && !admin && (step === 'members' || step === 'activity')) { setStep('structure'); navigate(`/workspaces?section=structure&workspace=${detail.workspace.id}`, { replace: true }); } }, [detail, admin, step, navigate]);
    const openStep = (next: typeof step) => { setStep(next); navigate(`/workspaces?section=${next}${selected ? `&workspace=${selected}` : ''}`); };
    return <div className="workspace-flow">
        <PageHeading title={detail ? detail.workspace.name : 'Workspaces'} description={detail ? `${detail.role.charAt(0).toUpperCase() + detail.role.slice(1)} access · Manage work and team settings in one place.` : 'Work on your own, or create a workspace to collaborate with your team.'} actions={<><Link to="/" className="btn btn-outline-secondary">My tasks & overview</Link>{detail && <button type="button" className="btn btn-outline-secondary" onClick={() => { setSelected(null); setDetail(null); setInvite(''); navigate('/workspaces?choose=1'); }}>Switch workspace</button>}</>} />
        {error && <LoadError message={error} retry={() => void load()} />}{notice && <p role="status" className="orbit-notice">{notice}</p>}
        {inviteSent && <aside className="workspace-invite-confirmation" role="status"><MailPlus size={20} /><div><strong>Invite sent!</strong><p>Invitation email sent to {inviteSent.email}.</p><div><button type="button" onClick={() => { void navigator.clipboard.writeText(inviteSent.code).then(() => Alerts().coloredToast('success', 'Invitation code copied.')); }}><Copy size={14} /> Copy invite code</button><button type="button" onClick={() => { setInviteSent(null); openStep('members'); }}>View people <ArrowRight size={14} /></button></div></div><button type="button" className="orbit-icon-button" aria-label="Dismiss invitation confirmation" onClick={() => setInviteSent(null)}><X size={16} /></button></aside>}
        <Dialog transition open={inviteDialog} onClose={() => !busy && setInviteDialog(false)} className="workspace-drawer workspace-invite-dialog"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><MailPlus size={19} /></span><DialogTitle>Invite a teammate</DialogTitle></div><button type="button" className="orbit-icon-button" aria-label="Close invitation" onClick={() => setInviteDialog(false)}><X size={20} /></button></header><form className="workspace-drawer-body workspace-invite-dialog-body" onSubmit={async event => { event.preventDefault(); const recipient = inviteEmail.trim(); setBusy(true); setError(''); try { const result = await post<Result<{ code: string }>>(`${base}/invitations/email`, { email: recipient }); if (!result?.success || !result.data?.code) { Alerts().coloredToast('danger', result?.message || 'Could not send invitation.'); return; } setInviteDialog(false); setInviteSent({ email: recipient, code: result.data.code }); setInviteEmail(''); } catch { Alerts().coloredToast('danger', 'Could not send invitation. Please try again.'); } finally { setBusy(false); } }}><p>Send a one-time invitation code to join {detail?.workspace.name || 'your workspace'}.</p><label htmlFor="workspace-invite-email">Email address</label><input id="workspace-invite-email" className="form-input" type="email" value={inviteEmail} onChange={event => setInviteEmail(event.target.value)} placeholder="teammate@example.com" required disabled={busy} /><p className="workspace-muted">This invite expires in 7 days. You’ll approve their request before they join.</p><div className="workspace-invite-dialog-actions"><button type="button" className="btn btn-outline-secondary" onClick={() => setInviteDialog(false)}>Cancel</button><button type="submit" className="btn btn-primary" disabled={busy || !inviteEmail.trim()}><MailPlus size={16} />{busy ? 'Sending…' : 'Send invitation'}</button></div></form></DialogPanel></Dialog>
        {!items ? <ScreenLoading /> : !selected ? <div className="workspace-welcome">
            <FormSection title="Your workspaces" description="Choose a workspace to continue.">
                {items.map(item => <div className="workspace-list-item" key={item.id}><span className="workspace-list-icon"><Building2 size={19} /></span><span className="workspace-list-copy"><strong>{item.name}</strong><small>{item.status === 'pending' ? 'Awaiting approval' : item.role}</small></span>{item.status === 'active' && <button type="button" className="btn btn-outline-secondary" onClick={() => { setSelected(item.id); setDetail(null); setInvite(''); const requested = new URLSearchParams(location.search).get('section'); navigate(`/workspaces?section=${requested || 'overview'}&workspace=${item.id}`); }}>Open</button>}</div>)}
                {!items.length && <p>No workspaces yet. Create one or join with an invitation code.</p>}
            </FormSection>
            <div className="workspace-welcome-grid"><FormSection title="Create a workspace" description="Start a shared space for your organization."><NameForm label="Workspace name" busy={busy} onSave={async name => { const response = await run<{ id: number }>('workspaces', { name }); if (response?.data) { setSelected(response.data.id); navigate(`/workspaces?section=members&workspace=${response.data.id}`); } return Boolean(response); }} /></FormSection>
            <FormSection title="Join your team" description="Ask your workspace admin for an invitation code."><form className="space-y-3" onSubmit={event => { event.preventDefault(); const form = event.currentTarget; const code = String(new FormData(form).get('code') || '').trim(); void save('workspaces/join', { code }).then(ok => { if (ok) form.reset(); }); }}><label className="block">Invitation code<input name="code" className="form-input mt-1 w-full" required maxLength={48} disabled={busy} /></label><button className="btn btn-outline-secondary" disabled={busy}>Request access</button><p className="workspace-muted">After you request access, an admin must approve you.</p></form></FormSection></div>
        </div> : !detail ? <ScreenLoading /> : <div className="workspace-flow-layout">
            <section className="workspace-step-guide"><div><span className="workspace-kicker">{setupSteps.some(item => item.id === step) ? 'TEAM SETTINGS' : 'WORKSPACE'}</span><h2>{guide[step]?.title}</h2><p>{guide[step]?.description}</p></div></section>
            <main className="workspace-step-content">
                {step === 'overview' && <TeamOverview workspace={detail.workspace.id} departments={detail.departments} activity={detail.activity} onOpenTeam={(department, team) => { setDepartmentId(String(department)); setTeamId(String(team)); openStep('tasks'); }} />}
                {step === 'task-options' && <FormSection title="Request form team" description="Choose the team that will review incoming requests.">{department && <label className="workspace-picker">Department<SelectField value={String(department.id)} onChange={event => { setDepartmentId(event.target.value); setTeamId(''); }}>{detail.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{department && <label className="workspace-picker">Team<SelectField value={teamId === 'workspace-defaults' ? 'workspace-defaults' : String(team?.id || '')} onChange={event => setTeamId(event.target.value)}>{department.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}<TaskOptions formsOnly key={`${detail.workspace.id}:${teamId}`} workspace={detail.workspace.id} team={teamId === 'workspace-defaults' ? undefined : team?.id} /></FormSection>}
                {step === 'roles' && detail.role === 'owner' && <WorkspaceRoles workspace={selected!} members={detail.members} departments={detail.departments} />}
                {step === 'members' && admin && <FormSection title="Members and roles" description="Invite people first, then approve their requests and choose their access.">
                    <div className="workspace-invite-guide"><span className="workspace-guide-icon"><MailPlus size={21} /></span><div><strong>How people join</strong><p>Generate a code and share it with one person. They sign up or log in, open Workspaces, and enter it under Join your team. Approve their request here, then assign their role. Each code is single-use and expires after 7 days. You can share a code or email an invitation directly.</p></div></div>
                    <div><button type="button" className="btn btn-primary" disabled={busy} onClick={() => { setBusy(true); setError(''); void post<Result<{ code: string }>>(`${base}/invitations`, {}).then(result => { if (result?.success && result.data?.code) { setInvite(result.data.code); Alerts().coloredToast('success', 'Invitation code created.'); } else Alerts().coloredToast('danger', result?.message || 'Could not create invitation code.'); }).finally(() => setBusy(false)); }}>Create invitation code</button></div>
                    <button type="button" className="btn btn-outline-secondary workspace-invite-trigger" onClick={() => setInviteDialog(true)}><MailPlus size={17} /> Invite by email</button>
                    {invite && <label className="block">Share this code privately<input className="form-input mt-1 w-full" value={invite} readOnly onFocus={event => event.currentTarget.select()} /></label>}
                    <div className="workspace-subheading"><h3>People</h3><span>{detail.members.length} total</span></div><p className="workspace-muted">Workspace roles control overall access. Department managers and team leads are assigned in the next step.</p>
                    {!detail.members.length && <p>No members yet. Share an invitation code to get started.</p>}
                    {detail.members.map(member => <div className="workspace-member" key={member.id}><span className="workspace-avatar">{`${member.first_name?.[0] || ''}${member.last_name?.[0] || ''}`.toUpperCase()}</span><span className="workspace-list-copy"><strong>{member.first_name} {member.last_name}</strong><small>{member.status === 'pending' ? 'Awaiting approval' : member.role}</small></span><div className="workspace-member-actions">
                        {member.status === 'pending' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void save(`${base}/members/${member.id}`, { action: 'approve' })}>Approve</button>}
                        {member.status === 'active' && (detail.role === 'owner' || member.role !== 'owner') && <SelectField aria-label={`Workspace role for ${member.first_name} ${member.last_name}`} value={member.role} disabled={busy} onChange={event => void save(`${base}/members/${member.id}`, { action: 'role', role: event.target.value })}><option value="member">Member</option><option value="admin">Admin</option>{detail.role === 'owner' && <option value="owner">Owner</option>}</SelectField>}
                        {(detail.role === 'owner' || member.role !== 'owner') && <button type="button" className="btn btn-outline-secondary" disabled={busy} onClick={async () => { const confirmation = await Swal.fire({ title: 'Remove workspace access?', text: `${member.first_name} ${member.last_name} will lose workspace access and all department and team grants.`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Remove access', cancelButtonText: 'Keep member', customClass: { popup: 'orbit-destructive' } }); if (confirmation.isConfirmed) void save(`${base}/members/${member.id}`, { action: 'revoke' }); }}>Remove</button>}
                    </div></div>)}
                </FormSection>}
                {step === 'structure' && <FormSection title="Departments and teams" description="Work through one part at a time.">
                    <div className="workspace-section-tabs" role="tablist" aria-label="Organize your people"><button type="button" role="tab" aria-selected={structureView === 'departments'} onClick={() => setStructureView('departments')}>1 · Departments</button><button type="button" role="tab" aria-selected={structureView === 'teams'} onClick={() => setStructureView('teams')}>2 · Teams & members</button></div>
                    {structureView === 'departments' && admin && <NameForm label="New department name" busy={busy} onSave={name => save(`${base}/departments`, { name })} />}
                    {!detail.departments.length ? <div className="workspace-empty"><Network size={24} /><strong>Create your first department</strong><p>{admin ? 'For example: Engineering, Design or Operations. You can add teams next.' : 'Your workspace admin will add you to a department and team.'}</p>{structureView === 'teams' && admin && <button type="button" className="btn btn-primary" onClick={() => setStructureView('departments')}>Create a department</button>}</div> : <>
                        <label className="workspace-picker">Department<SelectField aria-label="Select department" value={String(department?.id || '')} onChange={event => { setDepartmentId(event.target.value); setTeamId(''); }}>{detail.departments.map(item => <option value={String(item.id)} key={item.id}>{item.name}</option>)}</SelectField></label>
                        {department && <><div className="workspace-context"><Building2 size={18} /><div><strong>{department.name}</strong><p>{department.teams.length} teams · {department.members.length} people</p></div></div>
                        {structureView === 'departments' ? <>{(department.can_manage || department.can_grant_members) ? <Grants title="Department members" roster={department.members} directory={detail.members} path={`${base}/grants/department/${department.id}`} elevated="manager" allowElevated={Boolean(admin)} busy={busy} save={save} /> : <p>{department.members.map(item => `${item.first_name} ${item.last_name}`).join(', ') || 'Your department membership is managed by an administrator.'}</p>}<div className="workspace-next-hint"><p>Department members are ready to be added to a team.</p><button type="button" className="btn btn-primary" onClick={() => setStructureView('teams')}>Next: Teams & members <ArrowRight size={14} /></button></div></> : <>
                        {department.can_manage && <NameForm label="New team name" qa busy={busy} onSave={(name, is_qa) => save(`${base}/departments/${department.id}/teams`, { name, is_qa })} />}
                        {!department.teams.length ? <div className="workspace-empty"><UsersRound size={22} /><strong>No teams in this department yet</strong><p>Create a team above, then add the people who will work together.</p></div> : <><label className="workspace-picker">Team<SelectField aria-label="Select team" value={String(team?.id || '')} onChange={event => setTeamId(event.target.value)}>{department.teams.map(item => <option key={item.id} value={String(item.id)}>{item.name}{item.is_qa ? ' (QA)' : ''}</option>)}</SelectField></label>{team && ((team.can_manage || team.can_grant_members) ? <Grants title={`${team.name} members`} roster={team.members} directory={detail.members} path={`${base}/grants/team/${team.id}`} elevated="lead" allowElevated={team.can_grant_lead} busy={busy} save={save} /> : <p>{team.members.map(member => `${member.first_name} ${member.last_name}`).join(', ') || 'No team members yet.'}</p>)}</>}
                        </>}</>}
                    </>}
                </FormSection>}
                {step === 'hours' && <FormSection title="Working hours" description="Choose whose schedule you want to manage. Team hours are shared unless an individual override is set.">
                    <div className="hours-scope" role="group" aria-label="Working hours scope">
                        <button type="button" className={hoursScope === 'team' ? 'is-active' : ''} onClick={() => setHoursScope('team')}>{team?.self_member_id && !team.can_manage ? 'My working hours' : 'Team schedule'}</button>
                        {(team?.can_manage || team?.can_schedule) && <button type="button" className={hoursScope === 'member' ? 'is-active' : ''} onClick={() => setHoursScope('member')}>Individual hours</button>}
                        {(admin || detail.can_schedule) && <button type="button" className={hoursScope === 'workspace' ? 'is-active' : ''} onClick={() => setHoursScope('workspace')}>Workspace defaults</button>}
                        {(department?.can_manage || department?.can_schedule) && <button type="button" className={hoursScope === 'department' ? 'is-active' : ''} onClick={() => setHoursScope('department')}>Department defaults</button>}
                    </div>
                    <p className="workspace-muted">Your own availability stays in <WorkspaceLink to="/slotsetting">Working hours</WorkspaceLink>. Workspace policies apply to team scheduling.</p>
                    {hoursScope !== 'workspace' && detail.departments.length > 0 && <label className="workspace-picker">Department<SelectField aria-label="Select department for working hours" value={String(department?.id || '')} onChange={event => { setDepartmentId(event.target.value); setTeamId(''); setHoursScope('team'); }}>{detail.departments.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                    {(hoursScope === 'team' || hoursScope === 'member') && department && department.teams.length > 0 && <label className="workspace-picker">Team<SelectField aria-label="Select team for working hours" value={String(team?.id || '')} onChange={event => { setTeamId(event.target.value); setHoursScope('team'); }}>{department.teams.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                    {hoursScope === 'workspace' && (admin || detail.can_schedule) && <TeamHours key={`workspace-${detail.workspace.id}`} workspace={detail.workspace.id} scope="workspace" scopeId={detail.workspace.id} canManage busy={busy} save={save} />}
                    {hoursScope === 'department' && department && (department.can_manage || department.can_schedule) && <TeamHours key={`department-${department.id}`} workspace={detail.workspace.id} scope="department" scopeId={department.id} canManage busy={busy} save={save} />}
                    {hoursScope === 'team' && department && team && <TeamHours key={`team-${team.id}`} workspace={detail.workspace.id} department={department.id} team={team.id} selfMemberId={team.self_member_id} canManage={Boolean(team.can_manage || team.can_schedule)} busy={busy} save={save} />}
                    {hoursScope === 'member' && team && (team.can_manage || team.can_schedule) && <MemberHours key={team.id} workspace={detail.workspace.id} team={team} busy={busy} save={save} />}
                    {(hoursScope === 'team' || hoursScope === 'member') && !team && <div className="workspace-empty"><UsersRound size={24} /><strong>No team available</strong><p>Ask a workspace admin to add you to a team, or create a team in Departments & Teams.</p></div>}
                </FormSection>}
                {step === 'tasks' && <FormSection title="Team tasks" description="Choose a team to view or assign its work.">
                    {detail.departments.length > 0 && <label className="workspace-picker">Department<SelectField aria-label="Select department for tasks" value={String(department?.id || '')} onChange={event => { setDepartmentId(event.target.value); setTeamId(''); }}>{detail.departments.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                    {department && department.teams.length > 0 && <label className="workspace-picker">Team<SelectField aria-label="Select team for tasks" value={String(team?.id || '')} onChange={event => setTeamId(event.target.value)}>{department.teams.map(item => <option key={item.id} value={String(item.id)}>{item.name}</option>)}</SelectField></label>}
                    {team ? <TeamTasks creationError={error} key={team.id} workspace={detail.workspace.id} team={team} busy={busy} save={save} create={async (path, data) => (await run<{ id: number }>(path, data))?.data?.id ?? null} onManageMembers={() => openStep('structure')} /> : <div className="workspace-empty"><ClipboardList size={24} /><strong>No team selected</strong><p>Ask a workspace admin to add you to a team, or create one in Departments & Teams.</p><button type="button" className="btn btn-outline-secondary" onClick={() => openStep('structure')}>Open departments & teams</button></div>}
                </FormSection>}
                {step === 'qa' && <FormSection title="QA queue" description="Development stages, review handovers and decisions in your authorized scope."><QAQueue workspace={detail.workspace.id} /></FormSection>}
                {step === 'notifications' && <FormSection title="Notification preferences" description="Choose your updates and delivery channels for this workspace."><NotificationPreferences workspace={detail.workspace.id} /></FormSection>}
                {step === 'workflow' && <FormSection title="Team workflows" description="Publish versioned QA routing and completion rules.">{detail.departments.length > 0 && <label className="workspace-picker">Department<SelectField aria-label="Workflow department" value={String(department?.id || '')} onChange={event => { setDepartmentId(event.target.value); setTeamId(''); }}>{detail.departments.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{department && department.teams.length > 0 && <label className="workspace-picker">Team<SelectField aria-label="Workflow team" value={String(team?.id || '')} onChange={event => setTeamId(event.target.value)}>{department.teams.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>}{team ? <WorkflowSettings key={team.id} workspace={detail.workspace.id} team={team.id} /> : <div className="qa-empty"><Network size={25} /><strong>No team available</strong><p>Create or join a team before setting up QA routing.</p></div>}</FormSection>}
                {step === 'activity' && admin && <FormSection title="Recent access activity" description="Review recent changes in this workspace.">{detail.activity?.length ? detail.activity.map(item => <div className="workspace-activity" key={item.id}><CheckCircle2 size={17} /><span>{item.first_name} {item.last_name} — {item.action.replace(/_/g, ' ')}<small>{item.created_at}</small></span></div>) : <p>No activity yet.</p>}</FormSection>}
            </main>
        </div>}
    </div>;
}
