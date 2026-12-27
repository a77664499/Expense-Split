import React, { useEffect } from 'react';
import { ShieldAlert, X } from 'lucide-react';
import { t } from '../i18n/translations.js';

export default function ConfirmWarningModal({
  open,
  lang = 'zh-HK',
  tone = 'warning',
  title,
  summaryLines = [],
  warnings = [],
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="confirm-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel?.();
      }}
    >
      <div
        id="confirm-warning-modal"
        className="confirm-modal-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-warning-title"
      >
        <div className={`confirm-modal-header tone-${tone}`}>
          <div className="confirm-modal-title-wrap">
            <ShieldAlert size={19} style={{ flexShrink: 0 }} />
            <h2 id="confirm-warning-title">{title}</h2>
          </div>
          <button
            type="button"
            className="confirm-modal-close-btn"
            onClick={onCancel}
            aria-label={t(lang, 'close')}
          >
            <X size={17} />
          </button>
        </div>

        <div className="confirm-modal-body">
          {summaryLines.length > 0 && (
            <div className="confirm-summary-box">
              {summaryLines.map((line, idx) => {
                if (typeof line === 'string') {
                  return (
                    <div key={idx} className="confirm-summary-text">
                      {line}
                    </div>
                  );
                }
                return (
                  <div key={idx} className="confirm-summary-row">
                    <span className="confirm-summary-label">{line.label}</span>
                    <span className="confirm-summary-value num">{line.value}</span>
                  </div>
                );
              })}
            </div>
          )}

          {warnings.length > 0 && (
            <ul className="confirm-warning-list">
              {warnings.filter(Boolean).map((msg, idx) => (
                <li key={idx}>{msg}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="confirm-modal-footer">
          <button
            id="btn-confirm-cancel"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onCancel}
          >
            {cancelLabel || t(lang, 'cancel')}
          </button>
          <button
            id="btn-confirm-proceed"
            type="button"
            className={`btn btn-sm ${tone === 'danger' ? 'btn-danger' : 'btn-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel || t(lang, 'confirmProceed')}
          </button>
        </div>
      </div>
    </div>
  );
}
