import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, Share2, Lock, ShieldAlert, KeyRound, ChevronDown, ChevronUp, ShieldCheck } from 'lucide-react';
import { t } from '../i18n/translations.js';
import { buildRoomHash } from '../sync/crypto.js';
import { encodeSnapshotToHashParam, MAX_SNAPSHOT_PARAM_LEN } from '../sync/docModel.js';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

export default function ShareModal({
  lang,
  roomId,
  secretKey,
  doc,
  activityName,
  onRotateKey,
  onOpenSecurityGuide,
  isRevoked = false,
  justRotated = false,
  onClose,
}) {
  const qrCanvasRef = useRef(null);
  const [copiedType, setCopiedType] = useState('');
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [rotating, setRotating] = useState(false);
  const [privacyRisksOpen, setPrivacyRisksOpen] = useState(false);

  const { liveUrl, snapshotUrl, snapshotKb, snapshotTooLarge } = useMemo(() => {
    const base = `${window.location.origin}${window.location.pathname}`;
    const live = `${base}${buildRoomHash(roomId, secretKey)}`;
    let snap = '';
    let kb = 0;
    let tooLarge = false;
    try {
      const param = encodeSnapshotToHashParam(doc);
      kb = Number(((param.length * 1.0) / 1024).toFixed(1));
      if (param.length <= MAX_SNAPSHOT_PARAM_LEN) {
        snap = `${base}${buildRoomHash(roomId, secretKey, param)}`;
      } else {
        tooLarge = true;
      }
    } catch {
      tooLarge = true;
    }
    return { liveUrl: live, snapshotUrl: snap, snapshotKb: kb, snapshotTooLarge: tooLarge };
  }, [roomId, secretKey, doc]);

  useEffect(() => {
    if (!qrCanvasRef.current) return;
    QRCode.toCanvas(
      qrCanvasRef.current,
      liveUrl,
      {
        width: 196,
        margin: 1,
        color: {
          dark: '#17324D',
          light: '#FFFFFF',
        },
      },
      () => {},
    );
  }, [liveUrl]);

  const handleCopy = async (text, type) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedType(type);
    setTimeout(() => setCopiedType(''), 2000);
  };

  const whatsappText =
    lang === 'zh-HK'
      ? `我開咗「${activityName}」嘅夾數表，撳入去就可以一齊記數同睇結算（唔使登入裝 App）：\n${liveUrl}`
      : `Join our "${activityName}" expense ledger — edit together & view settlement with no login needed:\n${liveUrl}`;

  const requestCopyLive = () => {
    setConfirmDialog({
      tone: 'danger',
      title: t(lang, 'confirmCopyLiveLinkTitle'),
      summaryLines: [{ label: t(lang, 'summaryActivity'), value: activityName }],
      warnings: [t(lang, 'warnLinkFullPower'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmCopy'),
      onConfirm: () => {
        setConfirmDialog(null);
        handleCopy(liveUrl, 'live');
      },
    });
  };

  const requestCopySnapshot = () => {
    setConfirmDialog({
      tone: 'danger',
      title: t(lang, 'confirmCopySnapLinkTitle'),
      summaryLines: [
        { label: t(lang, 'summaryActivity'), value: activityName },
        { label: t(lang, 'snapshotSizeNote', { kb: snapshotKb }), value: 'URL #r=&k=&s=' },
      ],
      warnings: [
        t(lang, 'warnSnapshotContainsAll'),
        t(lang, 'warnLinkFullPower'),
        t(lang, 'warnUnverifiedIdentity'),
      ],
      confirmLabel: t(lang, 'confirmCopy'),
      onConfirm: () => {
        setConfirmDialog(null);
        handleCopy(snapshotUrl, 'snap');
      },
    });
  };

  const requestShareWhatsApp = () => {
    setConfirmDialog({
      tone: 'danger',
      title: t(lang, 'confirmShareWaTitle'),
      summaryLines: [{ label: t(lang, 'summaryActivity'), value: activityName }],
      warnings: [t(lang, 'warnLinkFullPower'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmOpenLink'),
      onConfirm: () => {
        setConfirmDialog(null);
        window.open(
          `https://wa.me/?text=${encodeURIComponent(whatsappText)}`,
          '_blank',
          'noopener,noreferrer',
        );
      },
    });
  };

  const requestRotateKey = () => {
    if (!onRotateKey || rotating || isRevoked) return;
    setConfirmDialog({
      tone: 'danger',
      title: t(lang, 'confirmRotateKeyTitle'),
      summaryLines: [{ label: t(lang, 'summaryActivity'), value: activityName }],
      warnings: [t(lang, 'warnRotateKey1'), t(lang, 'warnRotateKey2'), t(lang, 'warnRotateKey3')],
      confirmLabel: t(lang, 'confirmRotateKeyBtn'),
      onConfirm: async () => {
        setConfirmDialog(null);
        setRotating(true);
        try {
          await onRotateKey();
        } finally {
          setRotating(false);
        }
      },
    });
  };

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" id="share-modal">
        <div className="modal-header">
          <h2>{t(lang, 'shareTitle')}</h2>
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
          {justRotated && (
            <div className="info-banner" id="share-rotated-banner" role="status" style={{ background: '#e7f8ef', borderColor: '#69c99b', color: '#0e5a37', fontWeight: 600 }}>
              <KeyRound size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t(lang, 'shareRotatedBanner')}</span>
            </div>
          )}

          <div className="security-notice-banner tone-danger" id="share-security-banner" role="alert">
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t(lang, 'shareSecurityBanner')}</span>
          </div>

          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-600)' }}>
            {t(lang, 'shareSubtitle')}
          </p>

          <div className="field">
            <label htmlFor="share-live-url">{t(lang, 'liveLinkLabel')}</label>
            <div className="link-copy-row">
              <input id="share-live-url" className="input input-sm" value={liveUrl} readOnly />
              <button
                id="btn-copy-live-link"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={requestCopyLive}
              >
                {copiedType === 'live' ? <Check size={15} /> : <Copy size={15} />}
                {copiedType === 'live' ? t(lang, 'copied') : t(lang, 'copyLink')}
              </button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="share-snapshot-url">
              {t(lang, 'snapshotLinkLabel')}
              {!snapshotTooLarge && (
                <span style={{ fontWeight: 500, color: 'var(--ink-400)', marginLeft: 8 }}>
                  {t(lang, 'snapshotSizeNote', { kb: snapshotKb })}
                </span>
              )}
            </label>
            {snapshotTooLarge ? (
              <div className="preview-box" style={{ fontSize: 12.5 }}>
                {t(lang, 'snapshotTooLarge')}
              </div>
            ) : (
              <div className="link-copy-row">
                <input id="share-snapshot-url" className="input input-sm" value={snapshotUrl} readOnly />
                <button
                  id="btn-copy-snapshot-link"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={requestCopySnapshot}
                >
                  {copiedType === 'snap' ? <Check size={15} /> : <Copy size={15} />}
                  {copiedType === 'snap' ? t(lang, 'copied') : t(lang, 'copyLink')}
                </button>
              </div>
            )}
          </div>

          <button
            id="btn-share-whatsapp"
            type="button"
            className="btn btn-mint"
            onClick={requestShareWhatsApp}
          >
            <Share2 size={16} />
            {t(lang, 'shareWhatsAppBtn')}
          </button>

          <div className="qr-box">
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy-900)' }}>
              {t(lang, 'qrTitle')}
            </span>
            <canvas ref={qrCanvasRef} id="share-qr-canvas" />
          </div>

          {!isRevoked && onRotateKey && (
            <div className="rotate-key-box" id="rotate-key-section">
              <div className="rotate-key-title">
                <KeyRound size={15} />
                <span>{t(lang, 'rotateKeySectionTitle')}</span>
              </div>
              <p className="rotate-key-desc">{t(lang, 'rotateKeyDesc')}</p>
              <button
                id="btn-rotate-room-key"
                type="button"
                className="btn btn-danger btn-sm"
                disabled={rotating}
                onClick={requestRotateKey}
              >
                <KeyRound size={14} />
                {rotating ? t(lang, 'rotateKeyWorking') : t(lang, 'rotateKeyBtn')}
              </button>
            </div>
          )}

          <div className="preview-box privacy-risks-box" id="share-privacy-box">
            <div className="privacy-risks-head">
              <Lock size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{t(lang, 'privacyNote')}</span>
            </div>
            <button
              id="btn-toggle-share-privacy"
              type="button"
              className="privacy-risks-toggle"
              aria-expanded={privacyRisksOpen}
              onClick={() => setPrivacyRisksOpen((v) => !v)}
            >
              {privacyRisksOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              <span>
                {privacyRisksOpen
                  ? t(lang, 'privacyRisksToggleHide')
                  : t(lang, 'privacyRisksToggleShow')}
              </span>
            </button>
            {privacyRisksOpen && (
              <div className="privacy-risks-list" id="share-privacy-risks">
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
                {onOpenSecurityGuide && (
                  <button
                    id="btn-share-open-security-guide"
                    type="button"
                    className="btn btn-soft btn-sm"
                    style={{ alignSelf: 'flex-start' }}
                    onClick={() => onOpenSecurityGuide()}
                  >
                    <ShieldCheck size={14} />
                    <span>{t(lang, 'openSecurityGuideBtn')}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t(lang, 'close')}
          </button>
        </div>
      </div>

      <ConfirmWarningModal
        open={Boolean(confirmDialog)}
        lang={lang}
        tone={confirmDialog?.tone || 'danger'}
        title={confirmDialog?.title || ''}
        summaryLines={confirmDialog?.summaryLines || []}
        warnings={confirmDialog?.warnings || []}
        confirmLabel={confirmDialog?.confirmLabel}
        onConfirm={confirmDialog?.onConfirm}
        onCancel={() => setConfirmDialog(null)}
      />
    </div>
  );
}
