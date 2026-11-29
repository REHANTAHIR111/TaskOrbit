import type { PropsWithChildren, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import TaskOrbitMark from '../TaskOrbitMark';
import '../../pages/Auth/registration.css';

export default function AuthFrame({ title, description, footer, children }: PropsWithChildren<{ title: string; description: ReactNode; footer: ReactNode }>) {
    return (
        <main className="access-frame">
            <aside className="access-brand-panel">
                <Link className="access-wordmark" to="/auth/login"><TaskOrbitMark />TaskOrbit</Link>
                <div className="access-orbits" aria-hidden="true"><span /><span /><span /><i /><i /></div>
            </aside>
            <section className="access-content" aria-labelledby="auth-title">
                <div className="access-card">
                    <header><h1 id="auth-title">{title}</h1><p>{description}</p></header>
                    {children}
                    <footer>{footer}</footer>
                </div>
            </section>
        </main>
    );
}
