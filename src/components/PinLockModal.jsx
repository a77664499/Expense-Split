import React, { useEffect, useState } from 'react';
import { Lock, ShieldAlert, Unlock, X } from 'lucide-react';
import { t } from '../i18n/translations.js';
import { isValidPin } from '../sync/devicePrivacy.js';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

export function PinLockScreen({ lang, onUnlock, onResetWipe }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!isValidPin(pin)) {
      setError(t(lang, 'pinInvalidFormat'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await onUnlock(pin);
      if (!res?.ok) {
        setError(t(lang, 'pinUnlockError'));
        setPin('');
      }
    } catch {
      setError(t(lang, 'pinUnlockError'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pin-lock-screen" id="pin-lock-screen" role="dialog" aria-modal="true">
      <form className="pin-lock-card" onSubmit={handleSubmit}>
        <div className="pin-lock-brand">
          <img src="./icon.svg" alt="SplitLedger" className="brand-logo" />
          <div className="pin-lock-icon-badge">
            <Lock size={16} />
          </div>
        </div>
        <h1 className="pin-lock-title">{t(lang, 'pinLockScreenTitle')}</h1>
        <p className="pin-lock-desc">{t(lang, 'pinLockScreenDesc')}</p>

        {error && (
          <div id="pin-unlock-error" className="error-box" style={{ width: '100%', textAlign: 'center' }}>
            {error}
          </div>
        )}

        <div className="field" style={{ width: '100%' }}>
          <label htmlFor="input-pin-unlock" style={{ textAlign: 'center' }}>
            {t(lang, 'pinInputLabel')}
          </label>
          <input
            id="input-pin-unlock"
            type="password"
            inputMode="numeric"
            pattern="[0-9]*"
            maxLength={6}
            className="input pin-input num"
            value={pin}
            onChange={(e) => {
              const digits = e.target.value.replace(/\D/g, '').slice(0, 6);
              setPin(digits);
              if (error) setError('');
            }}
            placeholder={t(lang, 'pinInputPlaceholder')}
            autoComplete="off"
            autoFocus
          />
        </div>

        <button
          id="btn-pin-unlock"
          type="submit"
          className="btn btn-primary btn-lg"
          style={{ width: '100%' }}
          disabled={busy}
        >
          <Unlock size={16} />
          {t(lang, 'pinUnlockBtn')}
        </button>

        <button
          id="btn-pin-forgot"
          type="button"
          className="btn btn-ghost btn-sm"
          style={{ color: 'var(--ink-600)', marginTop: 4 }}
          onClick={() => setConfirmReset(true)}
        >
          {t(lang, 'pinForgotBtn')}
        </button>
      </form>

      <ConfirmWarningModal
        open={confirmReset}
        lang={lang}
        tone="danger"
        title={t(lang, 'confirmPinResetTitle')}
        warnings={[t(lang, 'warnPinReset1'), t(lang, 'warnPinReset2')]}
        confirmLabel={t(lang, 'confirmPinResetBtn')}
        onConfirm={() => {
          setConfirmReset(false);
          onResetWipe?.();
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </div>
  );
}

export function PinSettingsModal({
  open,
  lang,
  pinEnabled,
  autoLockMinutes = 5,
  onSetupPin,
  onDisablePin,
  onLockNow,
  onClose,
}) {
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [autoLockDraft, setAutoLockDraft] = useState(String(autoLockMinutes ?? 5));
  const [currentPin, setCurrentPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return undefined;
    setNewPin('');
    setConfirmPin('');
    setAutoLockDraft(String(autoLockMinutes ?? 5));
    setCurrentPin('');
    setBusy(false);
    setError('');
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, autoLockMinutes, onClose]);

  if (!open) return null;

  const handleEnableSubmit = async (e) => {
    e.preventDefault();
    if (!isValidPin(newPin)) {
      setError(t(lang, 'pinInvalidFormat'));
      return;
    }
    if (newPin !== confirmPin) {
      setError(t(lang, 'pinMismatchError'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      await onSetupPin(newPin, Number(autoLockDraft));
      setNewPin('');
      setConfirmPin('');
      onClose?.();
    } catch {
      setError(t(lang, 'pinInvalidFormat'));
    } finally {
      setBusy(false);
    }
  };

  const handleDisableSubmit = async (e) => {
    e.preventDefault();
    if (!isValidPin(currentPin)) {
      setError(t(lang, 'pinDisableError'));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await onDisablePin(currentPin);
      if (!res?.ok) {
        setError(t(lang, 'pinDisableError'));
        setCurrentPin('');
        return;
      }
      setCurrentPin('');
      onClose?.();
    } catch {
      setError(t(lang, 'pinDisableError'));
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
      <div className="modal-panel" id="pin-settings-modal" role="dialog" aria-modal="true">
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Lock size={18} style={{ color: '#FFFFFF', flexShrink: 0 }} />
            <h2>{t(lang, 'pinSettingsTitle')}</h2>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label={t(lang, 'close')}
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="security-notice-banner tone-warning">
            <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t(lang, 'pinScopeNotice')}</span>
          </div>

          {error && (
            <div id="pin-settings-error" className="error-box">
              {error}
            </div>
          )}

          {!pinEnabled ? (
            <form id="form-pin-setup" onSubmit={handleEnableSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="field">
                <label htmlFor="input-pin-setup">{t(lang, 'pinSetupLabel')}</label>
                <input
                  id="input-pin-setup"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  className="input pin-input num"
                  value={newPin}
                  onChange={(e) => {
                    setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (error) setError('');
                  }}
                  placeholder={t(lang, 'pinInputPlaceholder')}
                  autoComplete="new-password"
                  autoFocus
                />
              </div>

              <div className="field">
                <label htmlFor="input-pin-setup-confirm">{t(lang, 'pinConfirmLabel')}</label>
                <input
                  id="input-pin-setup-confirm"
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  className="input pin-input num"
                  value={confirmPin}
                  onChange={(e) => {
                    setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                    if (error) setError('');
                  }}
                  placeholder={t(lang, 'pinInputPlaceholder')}
                  autoComplete="new-password"
                />
              </div>

              <div className="field">
                <label htmlFor="select-pin-autolock">{t(lang, 'pinAutoLockLabel')}</label>
                <select
                  id="select-pin-autolock"
                  className="select input-sm"
                  value={autoLockDraft}
                  onChange={(e) => setAutoLockDraft(e.target.value)}
                >
                  <option value="0">{t(lang, 'pinAutoLockImmediate')}</option>
                  <option value="5">{t(lang, 'pinAutoLock5m')}</option>
                  <option value="15">{t(lang, 'pinAutoLock15m')}</option>
                </select>
              </div>

              <div className="modal-footer" style={{ padding: '10px 0 0', borderTop: '1px solid #e8eef4', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-secondary" onClick={onClose}>
                  {t(lang, 'cancel')}
                </button>
                <button
                  id="btn-enable-pin-submit"
                  type="submit"
                  className="btn btn-primary"
                  disabled={busy}
                >
                  <Lock size={15} />
                  {t(lang, 'pinEnableBtn')}
                </button>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <span className="badge badge-mint" id="pin-enabled-badge">
                  {t(lang, 'pinEnabledStatus')}
                </span>
                <button
                  id="btn-pin-modal-lock-now"
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => {
                    onClose?.();
                    onLockNow?.();
                  }}
                >
                  <Lock size={14} />
                  {t(lang, 'pinLockNowBtn')}
                </button>
              </div>

              <form id="form-pin-disable" onSubmit={handleDisableSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 10, borderTop: '1px solid #e8eef4' }}>
                <div className="field-label">{t(lang, 'pinDisableTitle')}</div>
                <div className="field">
                  <label htmlFor="input-pin-disable-current">{t(lang, 'pinCurrentLabel')}</label>
                  <input
                    id="input-pin-disable-current"
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={6}
                    className="input pin-input num"
                    value={currentPin}
                    onChange={(e) => {
                      setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6));
                      if (error) setError('');
                    }}
                    placeholder={t(lang, 'pinInputPlaceholder')}
                    autoComplete="off"
                  />
                </div>
                <div className="modal-footer" style={{ padding: '10px 0 0', borderTop: '1px solid #e8eef4', justifyContent: 'flex-end' }}>
                  <button type="button" className="btn btn-secondary" onClick={onClose}>
                    {t(lang, 'close')}
                  </button>
                  <button
                    id="btn-disable-pin-submit"
                    type="submit"
                    className="btn btn-danger"
                    disabled={busy}
                  >
                    {t(lang, 'pinDisableBtn')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
