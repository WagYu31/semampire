import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import '../styles/ui-feedback.css';
import { IconCheck, IconClose, IconTrash } from './Icons';

const UiFeedbackContext = createContext(null);

let toastSeq = 1;

function AlertTriangleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

function InfoCircleIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="16" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12.01" y2="8" />
    </svg>
  );
}

export function UiFeedbackProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [confirmState, setConfirmState] = useState(null);
  const resolverRef = useRef(null);
  const dialogRef = useRef(null);
  const cancelBtnRef = useRef(null);
  const toastHostRef = useRef(null);
  const timersRef = useRef(new Map());

  const dismissToast = useCallback((id) => {
    const t = timersRef.current.get(id);
    if (t) {
      clearTimeout(t);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = useCallback(
    (tone, title, detail = '', duration = 3600) => {
      const id = toastSeq++;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title: String(title || ''), detail: String(detail || '') }]);
      if (duration > 0) {
        const timer = setTimeout(() => dismissToast(id), duration);
        timersRef.current.set(id, timer);
      }
      return id;
    },
    [dismissToast]
  );

  // Keep toast container in browser Top Layer (via Popover API) so it stays visible above <dialog> modals
  useEffect(() => {
    const el = toastHostRef.current;
    if (!el || typeof el.showPopover !== 'function') return;
    try {
      if (toasts.length > 0 && !el.matches(':popover-open')) el.showPopover();
      else if (toasts.length === 0 && el.matches(':popover-open')) el.hidePopover();
    } catch {
      // Fallback CSS fixed positioning handles browsers without Popover API
    }
  }, [toasts.length]);

  useEffect(
    () => () => {
      timersRef.current.forEach((t) => clearTimeout(t));
      timersRef.current.clear();
    },
    []
  );

  const settleConfirm = useCallback((result) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setConfirmState(null);
    if (resolve) resolve(Boolean(result));
  }, []);

  const confirm = useCallback((options = {}) => {
    // Cancel any previously unresolved prompt safely
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
    return new Promise((resolve) => {
      resolverRef.current = resolve;
      setConfirmState({
        title: options.title || 'Konfirmasi Tindakan',
        message: options.message || 'Apakah Anda yakin ingin melanjutkan?',
        detail: options.detail || '',
        confirmLabel: options.confirmLabel || 'Ya, Lanjutkan',
        cancelLabel: options.cancelLabel || 'Batal',
        tone: options.tone || 'danger', // 'danger' | 'warning' | 'primary'
      });
    });
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (confirmState && !dlg.open) {
      dlg.showModal();
      // On destructive alerts, focus Cancel by default per Apple HIG so accidental Enter never deletes
      if (confirmState.tone === 'danger') {
        requestAnimationFrame(() => cancelBtnRef.current?.focus());
      }
    } else if (!confirmState && dlg.open) {
      dlg.close();
    }
  }, [confirmState]);

  // Light-dismiss backdrop fallback for Safari / browsers without closedby="any"
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || 'closedBy' in HTMLDialogElement.prototype) return undefined;
    let downOutside = false;
    const isOutside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e) => {
      downOutside = isOutside(e);
    };
    const onUp = (e) => {
      if (downOutside && isOutside(e)) dlg.close();
    };
    dlg.addEventListener('pointerdown', onDown);
    dlg.addEventListener('pointerup', onUp);
    return () => {
      dlg.removeEventListener('pointerdown', onDown);
      dlg.removeEventListener('pointerup', onUp);
    };
  }, []);

  const api = useMemo(
    () => ({
      confirm,
      toast: {
        success: (title, detail) => pushToast('success', title, detail, 3400),
        error: (title, detail) => pushToast('error', title, detail, 4800),
        info: (title, detail) => pushToast('info', title, detail, 3400),
      },
    }),
    [confirm, pushToast]
  );

  return (
    <UiFeedbackContext.Provider value={api}>
      {children}

      {/* Apple HIG Confirmation Alert Dialog */}
      <dialog
        ref={dialogRef}
        className="sm-confirm-dialog"
        aria-labelledby="sm-confirm-title"
        aria-describedby="sm-confirm-msg"
        {...{ closedby: 'any' }}
        onCancel={(e) => {
          e.preventDefault();
          settleConfirm(false);
        }}
        onClose={() => {
          if (resolverRef.current) settleConfirm(false);
        }}
      >
        {confirmState && (
          <div className="sm-confirm-card">
            <div className={`sm-confirm-icon sm-confirm-icon--${confirmState.tone}`} aria-hidden="true">
              {confirmState.tone === 'danger' ? (
                <IconTrash size={19} />
              ) : confirmState.tone === 'warning' ? (
                <AlertTriangleIcon />
              ) : (
                <IconCheck size={19} />
              )}
            </div>

            <h2 id="sm-confirm-title" className="sm-confirm-title">
              {confirmState.title}
            </h2>
            <p id="sm-confirm-msg" className="sm-confirm-msg">
              {confirmState.message}
            </p>

            {confirmState.detail && (
              <div className="sm-confirm-detail">{confirmState.detail}</div>
            )}

            <div className="sm-confirm-actions">
              <button
                ref={cancelBtnRef}
                type="button"
                className="sm-confirm-btn sm-confirm-btn--cancel"
                onClick={() => settleConfirm(false)}
              >
                {confirmState.cancelLabel}
              </button>
              <button
                type="button"
                className={`sm-confirm-btn sm-confirm-btn--${confirmState.tone}`}
                onClick={() => settleConfirm(true)}
              >
                {confirmState.confirmLabel}
              </button>
            </div>
          </div>
        )}
      </dialog>

      {/* Top-Layer Floating Apple Notification Toasts */}
      <div
        ref={toastHostRef}
        className="sm-toast-stack"
        role="region"
        aria-label="Notifikasi sistem"
        aria-live="polite"
        {...{ popover: 'manual' }}
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`sm-toast-pill sm-toast-pill--${t.tone}`}
            role={t.tone === 'error' ? 'alert' : 'status'}
          >
            <span className={`sm-toast-pill__badge sm-toast-pill__badge--${t.tone}`} aria-hidden="true">
              {t.tone === 'success' ? (
                <IconCheck size={13} />
              ) : t.tone === 'error' ? (
                <AlertTriangleIcon />
              ) : (
                <InfoCircleIcon />
              )}
            </span>
            <div className="sm-toast-pill__copy">
              <strong>{t.title}</strong>
              {t.detail && <span>{t.detail}</span>}
            </div>
            <button
              type="button"
              className="sm-toast-pill__close"
              aria-label="Tutup notifikasi"
              onClick={() => dismissToast(t.id)}
            >
              <IconClose size={13} />
            </button>
          </div>
        ))}
      </div>
    </UiFeedbackContext.Provider>
  );
}

export function useUiFeedback() {
  const ctx = useContext(UiFeedbackContext);
  if (ctx) return ctx;
  // Safe fallback if a component ever mounts outside provider
  return {
    confirm: async (opts) => window.confirm(opts?.message || opts?.title || 'Lanjutkan?'),
    toast: {
      success: () => {},
      error: () => {},
      info: () => {},
    },
  };
}
