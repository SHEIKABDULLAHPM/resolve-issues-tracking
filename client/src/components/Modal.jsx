import { useEffect } from 'react';
import { X } from 'lucide-react';

export function Modal({ title, onClose, children, size = 'medium' }) {
  useEffect(() => {
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-labelledby="modal-heading">
        <header className="modal-header">
          <h2 id="modal-heading">{title}</h2>
          <button type="button" className="icon-button" aria-label="Close dialog" onClick={onClose}><X size={18} /></button>
        </header>
        {children}
      </section>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', onConfirm, onClose, destructive = false, busy = false }) {
  return (
    <Modal title={title} onClose={onClose} size="small">
      <div className="modal-body"><p>{message}</p></div>
      <footer className="modal-footer">
        <button type="button" className="button button-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className={`button ${destructive ? 'button-danger' : 'button-primary'}`} disabled={busy} onClick={onConfirm}>
          {busy ? 'Working…' : confirmLabel}
        </button>
      </footer>
    </Modal>
  );
}
