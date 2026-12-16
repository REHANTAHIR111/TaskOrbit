import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { ShieldCheck, Building2 } from 'lucide-react';
import { get } from '../pages/api/ApiCalls';
import './MyRoles.css';

type Access = { id: number; name: string; role: string; assigned_roles: { name: string; scope_name: string; scope_type: string; custom: boolean }[] };
const roleLabel = (role: string) => ({ owner: 'Owner', admin: 'Admin', member: 'Member' }[role] || role);

export default function MyRoles({ compact = false, sidebar = false }: { compact?: boolean; sidebar?: boolean }) {
    const location = useLocation();
    const selected = new URLSearchParams(location.search).get('workspace') || sessionStorage.getItem('taskorbit.selected-workspace');
    const [data, setData] = useState<Access[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        let active = true;
        void get('workspaces/my-access').then((result: any) => {
            if (!active) return;
            if (!result?.success || !Array.isArray(result.data)) { setData(null); setFailed(true); return; }
            setData(result.data); setFailed(false);
        }).catch(() => { if (active) { setData(null); setFailed(true); } });
        const refresh = () => setRevision(value => value + 1);
        window.addEventListener('taskorbit:data-changed', refresh);
        return () => { active = false; window.removeEventListener('taskorbit:data-changed', refresh); };
    }, [revision]);
    if (failed) return (compact || sidebar) ? <small>Roles unavailable</small> : <div className="orbit-notice" role="alert">Unable to load your roles.<button className="btn btn-outline-secondary" onClick={() => setRevision(value => value + 1)}>Retry</button></div>;
    if (!data) return <small className="my-roles-loading" role="status">Loading roles…</small>;
    if (sidebar) {
        const workspace = data.find(item => String(item.id) === selected);
        const extra = workspace ? [...new Set(workspace.assigned_roles.filter(role => role.custom || ['Team Lead', 'Department Manager'].includes(role.name)).map(role => role.name))] : [];
        const label = workspace ? [roleLabel(workspace.role), ...extra].join(' · ') : selected ? 'No workspace access' : 'Personal account';
        const detail = workspace ? `${workspace.name}: ${roleLabel(workspace.role)}${workspace.assigned_roles.map(role => `; ${role.name} — ${role.scope_name}`).join('')}` : label;
        return <small className="my-role-rail" title={detail}><ShieldCheck size={12} aria-hidden="true" /><span>{label}</span></small>;
    }
    if (compact) {
        const workspace = data.find(item => String(item.id) === selected);
        return <div className="my-role-compact"><span><ShieldCheck size={13} />{workspace ? `${roleLabel(workspace.role)} · ${workspace.name}` : 'Personal account'}</span>{workspace && workspace.assigned_roles.slice(0, 3).map((role, index) => <small key={index}>{role.name} · {role.scope_name}</small>)}{workspace && workspace.assigned_roles.length > 3 && <small>+{workspace.assigned_roles.length - 3} more scopes in Profile</small>}</div>;
    }
    return <div className="my-roles">{!data.length ? <p className="workspace-muted">Personal account. You have no active workspace memberships.</p> : data.map(workspace => <section className="my-role-workspace" key={workspace.id}><header><span className="my-role-icon"><Building2 size={18} /></span><div><strong>{workspace.name}</strong><small>Workspace access</small></div><span className="my-role-badge">{roleLabel(workspace.role)}</span></header>{workspace.assigned_roles.length > 0 && <ul>{workspace.assigned_roles.map((role, index) => <li key={index}><ShieldCheck size={15} /><div><strong>{role.name}</strong><small>{role.scope_type === 'workspace' ? 'Workspace' : role.scope_type === 'department' ? 'Department' : 'Team'}: {role.scope_name}</small></div>{role.custom && <span className="my-role-custom">Custom role</span>}</li>)}</ul>}</section>)}<p className="my-role-help">Roles apply within the workspace, department or team shown. Contact your workspace Owner to request access changes.</p></div>;
}
