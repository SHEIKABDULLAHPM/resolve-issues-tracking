import { LoaderCircle, Search } from 'lucide-react';

export function Button({ children, variant = 'primary', size = '', className = '', ...props }) {
  return (
    <button className={`button button-${variant} ${size ? `button-${size}` : ''} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Field({ label, id, error, className = '', ...props }) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <input id={id} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} {...props} />
      {error && <span className="field-error" id={`${id}-error`}>{error}</span>}
    </div>
  );
}

export function SelectField({ label, id, error, children, className = '', ...props }) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <select id={id} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} {...props}>
        {children}
      </select>
      {error && <span className="field-error" id={`${id}-error`}>{error}</span>}
    </div>
  );
}

export function TextAreaField({ label, id, error, className = '', ...props }) {
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>{label}</label>
      <textarea id={id} aria-invalid={Boolean(error)} aria-describedby={error ? `${id}-error` : undefined} {...props} />
      {error && <span className="field-error" id={`${id}-error`}>{error}</span>}
    </div>
  );
}

export function StatusBadge({ status }) {
  return <span className={`badge badge-status badge-${String(status || 'OPEN').toLowerCase()}`}>{String(status || 'OPEN').replace('_', ' ')}</span>;
}

export function PriorityBadge({ priority }) {
  return <span className={`badge badge-priority badge-${String(priority || 'MEDIUM').toLowerCase()}`}>{priority || 'MEDIUM'}</span>;
}

export function Spinner({ label = 'Loading' }) {
  return <div className="spinner-wrap" role="status"><LoaderCircle className="spinner" size={22} /><span className="sr-only">{label}</span></div>;
}

export function LoadingPage({ label = 'Loading your workspace' }) {
  return <div className="loading-page"><Spinner label={label} /><span>{label}</span></div>;
}

export function EmptyState({ icon: Icon = Search, title, description, action }) {
  return (
    <div className="empty-state">
      <span className="empty-icon"><Icon size={23} /></span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <div className="error-state" role="alert">
      <div><strong>We couldn’t load this information.</strong><p>{message}</p></div>
      {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

export function Pagination({ page, totalPages, onPageChange, label = 'Pages' }) {
  if (totalPages <= 1) return null;
  return (
    <nav className="pagination" aria-label={label}>
      <span>Page {page} of {totalPages}</span>
      <div>
        <Button variant="secondary" size="small" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</Button>
        <Button variant="secondary" size="small" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}
