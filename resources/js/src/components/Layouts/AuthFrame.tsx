import type { PropsWithChildren, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import TaskOrbitMark from '../TaskOrbitMark';

export default function AuthFrame({ title, description, footer, children }: PropsWithChildren<{ title: string; description: ReactNode; footer: ReactNode }>) {
    return (
        <main className="orbit-auth">
            <div className="orbit-auth-art" aria-hidden="true">
                <div className="orbit-auth-radar"><span /><span /><span /><span /><i /><i /><i /></div>
            </div>
            <div className="orbit-auth-main">
                <Link to="/auth/login" className="orbit-brand"><TaskOrbitMark /><span><strong>TaskOrbit</strong><small>Intelligent Workspace</small></span></Link>
                <section className="orbit-auth-card" aria-labelledby="auth-title">
                    <header><h1 id="auth-title">{title}</h1><p>{description}</p></header>
                    {children}
                    <footer className="orbit-auth-footer">{footer}</footer>
                </section>
            </div>
        </main>
    );
}
