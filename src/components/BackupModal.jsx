import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, FileJson, Lock, ShieldAlert, X } from 'lucide-react';
import { t } from '../i18n/translations.js';
import { formatMoney } from '../core/currencies.js';
import { exportActivityJson, parseActivityJson, triggerTextDownload } from '../core/export.js';
import { getLocalIsoDate } from '../core/utils.js';
import { decryptJsonBackup, encryptJsonBackup } from '../sync/crypto.js';

export function ExportBackupModal({ open, lang, model, report, onClose }) {
  const [mode, setMode] = useState('encrypted');
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    setMode('encrypted');
    setPassphrase('');
    setConfirmPassphrase('');
    setShowPass(false);
    setBusy(false);
    setError('');
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const baseCurrency = report?.summary?.baseCurrency || model?.activity?.baseCurrency || 'HKD';
  const totalMinor = report?.summary?.totalBaseMinor ?? 0;

  const handleEncryptedExport = async (e) => {
    e.preventDefault();
    if (passphrase.length < 8) {
      setError(t(lang, 'backupPassphraseTooShort'));
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError(t(lang, 'backupPassphraseMismatch'));
      return;
    }
    setError('');
    setBusy(true);
    try {
      const plainJson = exportActivityJson(model);
      const encrypted = await encryptJsonBackup(plainJson, passphrase);
      const dateStr = getLocalIsoDate() || 'backup';
      triggerTextDownload(
        `splitledger-backup-${dateStr}.enc.json`,
        encrypted,
        'application/json;charset=utf-8',
      );
      setPassphrase('');
      setConfirmPassphrase('');
      onClose?.();
    } catch {
      setError(t(lang, 'backupPassphraseTooShort'));
    } finally {
      setBusy(false);
    }
  };

  const handlePlaintextExport = () => {
    const json = exportActivityJson(model);
    const safeName = (model?.activity?.name || 'splitledger').replace(/[^\w\u4e00-\u9fa5-]+/g, '_');
    triggerTextDownload(`${safeName}_backup.json`, json, 'application/json;charset=utf-8');
    onClose?.();
  };

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 75 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="modal-panel" id="export-backup-modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>{t(lang, 'backupModalTitle')}</h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={t(lang, 'close')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="confirm-summary-box">
            <div className="confirm-summary-row">
              <span className="confirm-summary-label">{t(lang, 'summaryActivity')}</span>
              <span className="confirm-summary-value">{report?.summary?.name || model?.activity?.name}</span>
            </div>
            <div className="confirm-summary-row">
              <span className="confirm-summary-label">{t(lang, 'summaryTotal')}</span>
              <span className="confirm-summary-value num">{formatMoney(totalMinor, baseCurrency)}</span>
            </div>
          </div>

          <div className="segmented-control backup-mode-tabs">
            <button
              id="btn-backup-mode-encrypted"
              type="button"
              className={mode === 'encrypted' ? 'active' : ''}
              onClick={() => {
                setMode('encrypted');
                setError('');
              }}
            >
              {t(lang, 'backupModeEncrypted')}
            </button>
            <button
              id="btn-backup-mode-plaintext"
              type="button"
              className={mode === 'plaintext' ? 'active' : ''}
              onClick={() => {
                setMode('plaintext');
                setError('');
              }}
            >
              {t(lang, 'backupModePlaintext')}
            </button>
          </div>

          {mode === 'encrypted' ? (
            <form id="form-export-encrypted" onSubmit={handleEncryptedExport} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="security-notice-banner tone-warning">
                <Lock size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{t(lang, 'backupEncryptedWarning')}</span>
              </div>

              {error && (
                <div id="export-backup-error" className="error-box">
                  {error}
                </div>
              )}

              <div className="field">
                <label htmlFor="input-backup-passphrase">{t(lang, 'backupPassphraseLabel')}</label>
                <div className="password-input-wrap">
                  <input
                    id="input-backup-passphrase"
                    type={showPass ? 'text' : 'password'}
                    className="input"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder={t(lang, 'backupPassphrasePlaceholder')}
                    autoComplete="new-password"
                    autoFocus
                  />
                  <button
                    type="button"
                    className="password-toggle-btn"
                    onClick={() => setShowPass((v) => !v)}
                    aria-label={showPass ? t(lang, 'backupHidePassword') : t(lang, 'backupShowPassword')}
                    title={showPass ? t(lang, 'backupHidePassword') : t(lang, 'backupShowPassword')}
                  >
                    {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="input-backup-passphrase-confirm">{t(lang, 'backupPassphraseConfirmLabel')}</label>
                <div className="password-input-wrap">
                  <input
                    id="input-backup-passphrase-confirm"
                    type={showPass ? 'text' : 'password'}
                    className="input"
                    value={confirmPassphrase}
                    onChange={(e) => setConfirmPassphrase(e.target.value)}
                    placeholder={t(lang, 'backupPassphraseConfirmPlaceholder')}
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <p className="whatsapp-safe-note">{t(lang, 'backupPassphraseHint')}</p>

              <div className="modal-footer" style={{ padding: '10px 0 0', borderTop: '1px solid #e8eef4', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  {t(lang, 'cancel')}
                </button>
                <button
                  id="btn-download-encrypted-backup"
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  <Lock size={15} />
                  {t(lang, 'backupDownloadEncryptedBtn')}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="security-notice-banner tone-danger" id="plaintext-backup-warning" role="alert">
                <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <span>{t(lang, 'warnExportJson')}</span>
                  <span>{t(lang, 'warnUnverifiedIdentity')}</span>
                </div>
              </div>
              <div className="modal-footer" style={{ padding: '10px 0 0', borderTop: '1px solid #e8eef4', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  {t(lang, 'cancel')}
                </button>
                <button
                  id="btn-download-plaintext-backup"
                  type="button"
                  className="btn btn-danger"
                  onClick={handlePlaintextExport}
                >
                  <FileJson size={15} />
                  {t(lang, 'backupDownloadPlaintextBtn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function UnlockBackupModal({ open, lang, encryptedText, onUnlocked, onClose }) {
  const [passphrase, setPassphrase] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    setPassphrase('');
    setShowPass(false);
    setBusy(false);
    setError('');
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleUnlock = async (e) => {
    e.preventDefault();
    if (!passphrase) {
      setError(t(lang, 'unlockBackupError'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const plainJson = await decryptJsonBackup(encryptedText, passphrase);
      const parsed = parseActivityJson(plainJson);
      setPassphrase('');
      onUnlocked?.(parsed);
    } catch {
      setError(t(lang, 'unlockBackupError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 75 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <form className="modal-panel" id="unlock-backup-modal" onSubmit={handleUnlock} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>{t(lang, 'unlockBackupTitle')}</h2>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={t(lang, 'close')}
          >
            <X size={18} />
          </button>
        </div>
        <div className="modal-body">
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-600)' }}>
            {t(lang, 'unlockBackupDesc')}
          </p>
          {error && (
            <div id="unlock-backup-error" className="error-box">
              {error}
            </div>
          )}
          <div className="field">
            <label htmlFor="input-unlock-passphrase">{t(lang, 'backupPassphraseLabel')}</label>
            <div className="password-input-wrap">
              <input
                id="input-unlock-passphrase"
                type={showPass ? 'text' : 'password'}
                className="input"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder={t(lang, 'backupPassphrasePlaceholder')}
                autoComplete="current-password"
                autoFocus
              />
              <button
                type="button"
                className="password-toggle-btn"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? t(lang, 'backupHidePassword') : t(lang, 'backupShowPassword')}
                title={showPass ? t(lang, 'backupHidePassword') : t(lang, 'backupShowPassword')}
              >
                {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
        </div>
        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t(lang, 'cancel')}
          </button>
          <button
            id="btn-unlock-backup-submit"
            type="submit"
            className="btn btn-primary"
            disabled={busy}
          >
            <Lock size={15} />
            {t(lang, 'unlockBackupBtn')}
          </button>
        </div>
      </form>
    </div>
  );
}
