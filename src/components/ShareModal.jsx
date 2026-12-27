import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { X, Copy, Check, Share2, Lock } from 'lucide-react';
import { t } from '../i18n/translations.js';
import { buildRoomHash } from '../sync/crypto.js';
import { encodeSnapshotToHashParam } from '../sync/docModel.js';

const MAX_SNAPSHOT_PARAM_LEN = 8000;

export default function ShareModal({ lang, roomId, secretKey, doc, activityName, onClose }) {
  const qrCanvasRef = useRef(null);
  const [copiedType, setCopiedType] = useState('');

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
      ? `我開咗「${activityName}」嘅夾數表，撳入去就可以一齊記數同睇結算（唔使登入裝 App）：\n${snapshotUrl || liveUrl}`
      : `Join our "${activityName}" expense ledger — edit together & view settlement with no login needed:\n${snapshotUrl || liveUrl}`;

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
                onClick={() => handleCopy(liveUrl, 'live')}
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
                  onClick={() => handleCopy(snapshotUrl, 'snap')}
                >
                  {copiedType === 'snap' ? <Check size={15} /> : <Copy size={15} />}
                  {copiedType === 'snap' ? t(lang, 'copied') : t(lang, 'copyLink')}
                </button>
              </div>
            )}
          </div>

          <a
            className="btn btn-mint"
            href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Share2 size={16} />
            {t(lang, 'shareWhatsAppBtn')}
          </a>

          <div className="qr-box">
            <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--navy-900)' }}>
              {t(lang, 'qrTitle')}
            </span>
            <canvas ref={qrCanvasRef} id="share-qr-canvas" />
          </div>

          <div className="preview-box" style={{ fontSize: 12.5, alignItems: 'flex-start', gap: 8 }}>
            <Lock size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t(lang, 'privacyNote')}</span>
          </div>
        </div>

        <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}
