import Swal from 'sweetalert2';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ShieldCheck, Plus, Archive, UsersRound, X, Check } from '../components/Icons';
import { Dialog, DialogPanel, DialogTitle } from '@headlessui/react';
import { FormSection, ScreenLoading, useRealtimeForm } from '../components/Workspace';
import SelectField from '../components/SelectField';
import { get, post } from './api/ApiCalls';
import './workspace-roles.css';

type Role = { id: number; name: string; scope_type: string; permissions: string[]; version: number; archived_at: string | null };
type Grant = { id: number; role_id: number; user_id: number; scope_id: number; first_name: string; last_name: string };
type Member = { id: number; first_name: string; last_name: string; status?: string };
type Department = { id: number; name: string; teams: { id: number; name: string }[] };
type Data = { roles: Role[]; grants: Grant[]; permissions: Record<string, string> };

export default function WorkspaceRoles({ workspace, members, departments }: { workspace: number; members: Member[]; departments: Department[] }) {
    const [data, setData] = useState<Data | null>(null);
    const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState<Role | null | undefined>();
    const [name, setName] = useState(''); const [scope, setScope] = useState('team'); const [permissions, setPermissions] = useState<string[]>(['tasks.view']);
    const [grantRole, setGrantRole] = useState(''); const [person, setPerson] = useState(''); const [scopeId, setScopeId] = useState('');
    const sequence = useRef(0);
    const load = useCallback(async () => {
        const request = ++sequence.current;
        const result = await get(`workspaces/${workspace}/roles`) as { success: boolean; data?: Data; message?: string } | undefined;
        if (request !== sequence.current) return;
        if (!result?.success || !result.data) { setData(null); setError(result?.message || 'Unable to load custom roles.'); return; }
        setData(result.data); setError('');
    }, [workspace]);
    const realtime = useRealtimeForm(load, `roles:${workspace}`);
    useEffect(() => { setData(null); setEditing(undefined); void load(); return () => { sequence.current++; }; }, [load]);
    const mutate = async (path: string, payload: Record<string, unknown>) => {
        setBusy(true); setError(''); setNotice('');
        try {
            const result = await post(path, payload) as { success?: boolean; message?: string; errors?: Record<string, string[]> } | undefined;
            if (!result?.success) { setError(Object.values(result?.errors || {}).flat()[0] || result?.message || 'Unable to save role changes.'); return false; }
            realtime.markSaved(); setNotice('Role access updated.'); await load(); return true;
        } finally { setBusy(false); }
    };
    const open = (role: Role | null) => { setEditing(role); setName(role?.name || ''); setScope(role?.scope_type || 'team'); setPermissions(role?.permissions || ['tasks.view']); setError(''); };
    const saveRole = async (event: FormEvent) => {
        event.preventDefault();
        if (await mutate(`workspaces/${workspace}/roles`, { id: editing?.id, expected_version: editing?.version || 0, name, scope_type: scope, permissions })) setEditing(undefined);
    };
    const selectedRole = data?.roles.find(role => String(role.id) === grantRole && !role.archived_at);
    const scopes = selectedRole?.scope_type === 'workspace' ? [{ id: workspace, name: 'Entire workspace' }] : selectedRole?.scope_type === 'department' ? departments : departments.flatMap(department => department.teams.map(team => ({ id: team.id, name: `${department.name} / ${team.name}` })));
    const scopeName = (role: Role, id: number) => role.scope_type === 'workspace' ? 'Entire workspace' : role.scope_type === 'department' ? departments.find(item => item.id === id)?.name || 'Unavailable department' : departments.flatMap(item => item.teams).find(item => item.id === id)?.name || 'Unavailable team';
    const close = () => { if (!busy) { setEditing(undefined); realtime.markSaved(); } };
    if (!data && !error) return <ScreenLoading />;
    return <div className="workspace-role-builder">{realtime.notice}{error && <div className="qa-message is-error" role="alert">{error}<button className="btn btn-outline-secondary" onClick={() => void load()}>Reload roles</button></div>}{notice && <div className="orbit-notice" role="status">{notice}</div>}
        <FormSection title="Custom roles" description="Choose actions once, then grant the role to a person within a specific team, department or workspace." action={<button className="btn btn-primary" disabled={!data || busy} onClick={() => open(null)}><Plus size={16} /> Create role</button>}>
            <div className="role-builtins"><ShieldCheck size={18} /><span>Owner, Admin, Department Manager, Team Lead and Member are protected built-in roles. Custom grants add permissions; they never grant Owner or Admin access.</span></div>
            {!data?.roles.length ? <div className="workspace-empty"><ShieldCheck size={26} /><strong>No custom roles yet</strong><p>Create an Observer, Coordinator or specialist role for your workflow.</p></div> : <div className="role-cards">{data.roles.map(role => <section className="role-card" key={role.id}><header><span className="workspace-guide-icon"><ShieldCheck size={18} /></span><div><h3>{role.name}</h3><small>{role.scope_type} scope{role.archived_at ? ' · Archived' : ''}</small></div></header><p>{role.permissions.length} permissions · {data.grants.filter(grant => grant.role_id === role.id).length} grants</p><div className="role-permission-summary">{role.permissions.map(permission => <span key={permission}>{data.permissions[permission] || permission}</span>)}</div>{!role.archived_at && <div className="role-card-actions"><button className="btn btn-outline-secondary" disabled={busy} onClick={() => open(role)}>Edit permissions</button><button className="btn btn-outline-secondary" disabled={busy} onClick={async () => { const affected = data.grants.filter(grant => grant.role_id === role.id); const count = affected.length; const confirmation = await Swal.fire({ title: `Archive ${role.name}?`, text: `Its ${count} grants will be revoked. ${affected.map(grant => `${grant.first_name} ${grant.last_name} (${scopeName(role, grant.scope_id)})`).join('; ')} Built-in membership is unchanged.`, icon: 'warning', showCancelButton: true, confirmButtonText: 'Archive role', cancelButtonText: 'Cancel' }); if (confirmation.isConfirmed) void mutate(`workspaces/${workspace}/roles/${role.id}/archive`, { expected_version: role.version }); }}><Archive size={15} /> Archive</button></div>}</section>)}</div>}
        </FormSection>
        <FormSection title="People and scoped grants" description="Grant access only to approved workspace members. Team grants never apply to sibling teams.">
            <form className="role-grant-form" onSubmit={event => { event.preventDefault(); if (selectedRole) void mutate(`workspaces/${workspace}/roles/${selectedRole.id}/grants`, { user_id: Number(person), scope_id: Number(scopeId), expected_version: selectedRole.version }); }}>
                <label>Person<SelectField aria-label="Role grant person" value={person} disabled={busy} onChange={event => { realtime.markDirty(); setPerson(event.target.value); }}><option value="">Select member</option>{members.filter(member => member.status === 'active').map(member => <option key={member.id} value={member.id}>{member.first_name} {member.last_name}</option>)}</SelectField></label>
                <label>Role<SelectField aria-label="Custom role" value={grantRole} disabled={busy} onChange={event => { realtime.markDirty(); setGrantRole(event.target.value); setScopeId(''); }}><option value="">Select role</option>{data?.roles.filter(role => !role.archived_at).map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</SelectField></label>
                <label>Applies to<SelectField aria-label="Role grant scope" value={scopeId} disabled={!selectedRole || busy} onChange={event => { realtime.markDirty(); setScopeId(event.target.value); }}><option value="">Select scope</option>{scopes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</SelectField></label>
                <button className="btn btn-primary" disabled={busy || !selectedRole || !person || !scopeId}>Grant role</button>
            </form>
            <div className="role-grants">{data?.grants.map(grant => { const role = data.roles.find(item => item.id === grant.role_id); return role && <div className="role-grant" key={grant.id}><UsersRound size={18} /><div><strong>{grant.first_name} {grant.last_name}</strong><small>{role.name} · {scopeName(role, grant.scope_id)}</small></div><button className="btn btn-outline-secondary" disabled={busy} onClick={() => void mutate(`workspaces/${workspace}/roles/${role.id}/grants`, { user_id: grant.user_id, scope_id: grant.scope_id, expected_version: role.version, revoke: true })}>Revoke</button></div>; })}{!data?.grants.length && <p className="workspace-muted">No custom access grants yet.</p>}</div>
        </FormSection>
        <Dialog transition open={editing !== undefined} onClose={close} className="workspace-drawer"><div className="workspace-drawer-backdrop" /><DialogPanel className="workspace-drawer-panel"><header className="workspace-drawer-header"><div className="workspace-drawer-heading"><span className="workspace-drawer-heading-icon"><ShieldCheck size={20} /></span><DialogTitle>{editing ? 'Edit role' : 'Create role'}</DialogTitle></div><button className="orbit-icon-button" aria-label="Close role editor" onClick={close} disabled={busy}><X size={18} /></button></header><form onSubmit={saveRole} onChange={realtime.markDirty} className="drawer-form"><div className="workspace-drawer-body role-editor">{realtime.notice}{error && <div className="qa-message is-error" role="alert">{error}</div>}<label>Role name<input id="custom-role-name" className="form-input" value={name} required maxLength={80} disabled={busy} onChange={event => setName(event.target.value)} placeholder="e.g. Project Observer" /></label><label>Scope type<SelectField aria-label="Role scope type" value={scope} disabled={busy || Boolean(editing)} onChange={event => { realtime.markDirty(); setScope(event.target.value); }}><option value="team">Team</option><option value="department">Department</option><option value="workspace">Workspace</option></SelectField></label><h3>Supported permissions</h3><p className="workspace-muted">Task actions require task visibility. Report-only roles can view capacity without task details. Permissions apply within each grant’s scope.</p><div className="role-permission-grid">{Object.entries(data?.permissions || {}).map(([key, label]) => <button type="button" key={key} aria-pressed={permissions.includes(key)} className={`role-permission ${permissions.includes(key) ? 'is-selected' : ''}`} disabled={busy} onClick={() => { realtime.markDirty(); setPermissions(current => current.includes(key) ? current.filter(item => item !== key) : [...current, key]); }}><span className="role-permission-check">{permissions.includes(key) && <Check size={13} />}</span>{label}</button>)}</div><section className="role-impact"><h3>Access preview</h3><p>{name || 'This role'} grants {permissions.length} supported actions within the selected {scope}. It cannot change workspace ownership.</p>{editing && <><p>{data?.grants.filter(grant => grant.role_id === editing.id).length} existing grants will receive the updated permissions immediately.</p>{data?.grants.filter(grant => grant.role_id === editing.id).map(grant => <small key={grant.id}>{grant.first_name} {grant.last_name} — {scopeName(editing, grant.scope_id)}</small>)}</>}</section></div><footer className="drawer-form-footer"><button type="button" className="btn btn-outline-secondary" onClick={close} disabled={busy}>Cancel</button><button className="btn btn-primary" disabled={busy || !name.trim()}>{busy ? 'Saving…' : 'Save role'}</button></footer></form></DialogPanel></Dialog>
    </div>;
}
