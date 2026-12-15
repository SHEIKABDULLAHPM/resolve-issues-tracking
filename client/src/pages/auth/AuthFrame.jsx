import { Link } from 'react-router-dom';

export default function AuthFrame({ children, eyebrow, heading, description, footer }) {
  return (
    <div className="auth-page">
      <aside className="auth-side">
        <Link to="/" className="brand">
          <span className="brand-mark">R</span>
          <span><strong>ResolveIQ</strong><small>Issue workspace</small></span>
        </Link>
        <div className="auth-side-copy">
          <span className="eyebrow">A clearer way to resolve</span>
          <h2>Make every issue easier to move forward.</h2>
          <p>Keep reports, ownership and decisions in one dependable workspace.</p>
        </div>
        <p className="auth-side-foot">ResolveIQ · Issue tracking and resolution management</p>
      </aside>
      <main className="auth-main">
        <section className="auth-card">
          <span className="eyebrow">{eyebrow}</span>
          <h1>{heading}</h1>
          <p>{description}</p>
          {children}
          <div className="auth-footnote">{footer}</div>
        </section>
      </main>
    </div>
  );
}
