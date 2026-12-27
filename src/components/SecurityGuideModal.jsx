import React, { useEffect } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  KeyRound,
  Lock,
  Radio,
  ShieldCheck,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { DEFAULT_RELAYS } from '../sync/syncManager.js';

export default function SecurityGuideModal({ open, lang, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 76 }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className="modal-panel security-guide-modal"
        id="security-guide-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="security-guide-title"
      >
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={20} style={{ color: '#FFFFFF', flexShrink: 0 }} />
            <h2 id="security-guide-title">{t(lang, 'securityGuideTitle')}</h2>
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

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {/* 1. Threat Model */}
          <section className="sec-section" id="sec-section-threat">
            <h3 className="sec-section-title">
              <ShieldCheck size={16} />
              <span>{t(lang, 'secThreatTitle')}</span>
            </h3>
            <div className="sec-threat-grid">
              <div className="sec-threat-card is-good">
                <div className="sec-threat-heading">{t(lang, 'secProtectedHeading')}</div>
                <ul>
                  <li>{t(lang, 'secProtected1')}</li>
                  <li>{t(lang, 'secProtected2')}</li>
                  <li>{t(lang, 'secProtected3')}</li>
                  <li>{t(lang, 'secProtected4')}</li>
                </ul>
              </div>
              <div className="sec-threat-card is-warn">
                <div className="sec-threat-heading">{t(lang, 'secNotProtectedHeading')}</div>
                <ul>
                  <li>{t(lang, 'secNotProtected1')}</li>
                  <li>{t(lang, 'secNotProtected2')}</li>
                  <li>{t(lang, 'secNotProtected3')}</li>
                  <li>{t(lang, 'secNotProtected4')}</li>
                </ul>
              </div>
            </div>
          </section>

          {/* 2. Key Generation & Cryptography */}
          <section className="sec-section" id="sec-section-crypto">
            <h3 className="sec-section-title">
              <KeyRound size={16} />
              <span>{t(lang, 'secCryptoTitle')}</span>
            </h3>
            <ul className="sec-bullet-list">
              <li>{t(lang, 'secCrypto1')}</li>
              <li>{t(lang, 'secCrypto2')}</li>
              <li>{t(lang, 'secCrypto3')}</li>
              <li>{t(lang, 'secCrypto4')}</li>
            </ul>
          </section>

          {/* 3. Relays & Retention */}
          <section className="sec-section" id="sec-section-relays">
            <h3 className="sec-section-title">
              <Radio size={16} />
              <span>{t(lang, 'secRelayTitle')}</span>
            </h3>
            <div className="sec-relay-label">{t(lang, 'secRelayListLabel')}</div>
            <div className="sec-relay-chips">
              {DEFAULT_RELAYS.map((url) => (
                <span key={url} className="badge badge-ice num">
                  {url}
                </span>
              ))}
            </div>
            <ul className="sec-bullet-list" style={{ marginTop: 8 }}>
              <li>{t(lang, 'secRelay1')}</li>
              <li>{t(lang, 'secRelay2')}</li>
              <li>{t(lang, 'secRelay3')}</li>
            </ul>
          </section>

          {/* 4. Side-Channel / Operational Leakage Risks */}
          <section className="sec-section" id="sec-section-risks">
            <h3 className="sec-section-title">
              <AlertTriangle size={16} />
              <span>{t(lang, 'secOperationalTitle')}</span>
            </h3>
            <div className="privacy-risks-list">
              <div className="privacy-risk-item">
                <strong>{t(lang, 'privacyRiskMetadataTitle')}</strong>
                <span>{t(lang, 'privacyRiskMetadataDesc')}</span>
              </div>
              <div className="privacy-risk-item">
                <strong>{t(lang, 'privacyRiskHistoryTitle')}</strong>
                <span>{t(lang, 'privacyRiskHistoryDesc')}</span>
              </div>
              <div className="privacy-risk-item">
                <strong>{t(lang, 'privacyRiskScreenshotTitle')}</strong>
                <span>{t(lang, 'privacyRiskScreenshotDesc')}</span>
              </div>
              <div className="privacy-risk-item">
                <strong>{t(lang, 'privacyRiskChatTitle')}</strong>
                <span>{t(lang, 'privacyRiskChatDesc')}</span>
              </div>
            </div>
          </section>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <a
            id="link-security-md"
            className="btn btn-soft btn-sm"
            href="https://github.com/a77664499/Expense-Split/blob/splitledger-v2/SECURITY.md"
            target="_blank"
            rel="noopener noreferrer"
          >
            <Lock size={14} />
            <span>{t(lang, 'secViewGitHubDoc')}</span>
            <ExternalLink size={13} />
          </a>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}
