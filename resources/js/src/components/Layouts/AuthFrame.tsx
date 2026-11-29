import type { PropsWithChildren, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import TaskOrbitMark from '../TaskOrbitMark';
import '../../pages/Auth/registration.css';

export default function AuthFrame({ title, description, footer, children }: PropsWithChildren<{ title: string; description: ReactNode; footer: ReactNode }>) {
    return (
        <main className="access-frame">
            <aside className="access-brand-panel">
                <Link className="access-wordmark" to="/auth/login"><TaskOrbitMark />TaskOrbit</Link>
                <div className="access-orbits" aria-hidden="true">
                    <span /><span /><span />
                </div>
                <div className="access-story"><p>Your time. Your orbit.</p><h2>Make room<br />for <em>meaningful work.</em></h2><span>Plan your tasks. Find your focus.<br />Build a day that works for you.</span></div>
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
