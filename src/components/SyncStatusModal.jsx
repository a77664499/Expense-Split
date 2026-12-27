import React from 'react';
import {
  CheckCircle2,
  Copy,
  HardDrive,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { detectInAppBrowser, isStandalonePwa } from '../sync/envCheck.js';

function formatSyncTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(5, 16).replace('T', ' ');
    return d.toLocaleString(undefined, {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return String(iso).slice(5, 16).replace('T', ' ');
  }
}

export default function SyncStatusModal({
  lang,
  syncStatus,
  onSyncNow,
  onCopySnapshot,
  onOpenSecurityGuide,
  snapshotCopied = false,
  onClose,
}) {
  const inApp = detectInAppBrowser();
  const isPwa = isStandalonePwa();
  const envLabel = inApp.isInApp
    ? t(lang, 'syncModalEnvInApp', { app: inApp.appName })
    : isPwa
      ? t(lang, 'syncModalEnvPwa')
      : t(lang, 'syncModalEnvBrowser');

  const relays = syncStatus.relayDetails || [];
  const openCount = syncStatus.connectedRelays || 0;
  const totalCount = syncStatus.totalRelays || relays.length || 4;
  const isPending = Boolean(syncStatus.pendingSync);

  return (
    <div
      className="modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-panel" id="sync-status-modal">
        <div className="modal-header">
          <h2>{t(lang, 'syncModalTitle')}</h2>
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
          <div className="sync-check-grid">
            <div className="sync-check-row">
              <div className="sync-check-label">
                <HardDrive size={15} />
                <span>{t(lang, 'syncModalLocalStorage')}</span>
              </div>
              <span className={`badge ${syncStatus.indexedDbReady !== false ? 'badge-mint' : 'badge-amber'}`}>
                {syncStatus.indexedDbReady !== false
                  ? t(lang, 'syncModalLocalOk')
                  : t(lang, 'syncModalLocalWarn')}
              </span>
            </div>

            <div className="sync-check-row">
              <div className="sync-check-label">
                {isPending ? <ShieldAlert size={15} /> : <CheckCircle2 size={15} />}
                <span>{t(lang, 'syncModalPendingLabel')}</span>
              </div>
              <span className={`badge ${isPending ? 'badge-amber' : 'badge-mint'}`}>
                {isPending ? t(lang, 'syncModalPendingYes') : t(lang, 'syncModalPendingNone')}
              </span>
            </div>

            <div className="sync-check-row">
              <div className="sync-check-label">
                {openCount > 0 ? <Wifi size={15} /> : <WifiOff size={15} />}
                <span>{t(lang, 'syncModalLastSynced')}</span>
              </div>
              <span className="num" style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--navy-900)' }}>
                {syncStatus.lastSyncedAt
                  ? formatSyncTime(syncStatus.lastSyncedAt)
                  : t(lang, 'syncModalNeverSynced')}
              </span>
            </div>

            <div className="sync-check-row">
              <div className="sync-check-label">
                <Smartphone size={15} />
                <span>{t(lang, 'syncModalEnvLabel')}</span>
              </div>
              <span className={`badge ${inApp.isInApp ? 'badge-amber' : isPwa ? 'badge-mint' : 'badge-ice'}`}>
                {envLabel}
              </span>
            </div>
          </div>

          <div>
            <div className="field-label" style={{ marginBottom: 8 }}>
              {t(lang, 'syncModalRelaysTitle', { open: openCount, total: totalCount })}
            </div>
            <div className="relay-status-list">
              {relays.map((relay) => {
                const stateLabel =
                  relay.state === 'open'
                    ? t(lang, 'relayOpen')
                    : relay.state === 'connecting'
                      ? t(lang, 'relayConnecting')
                      : t(lang, 'relayClosed');
                return (
                  <div key={relay.url} className="relay-row">
                    <span className="relay-host">
                      <span className={`relay-dot ${relay.state}`} />
                      <span className="num">{relay.host}</span>
                    </span>
                    <span
                      className={`badge ${
                        relay.state === 'open'
                          ? 'badge-mint'
                          : relay.state === 'connecting'
                            ? 'badge-ice'
                            : 'badge-neutral'
                      }`}
                    >
                      {stateLabel}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="app-version-caption num">
            <span>
              SplitLedger · build {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}
              {typeof __APP_BUILD_TIME__ !== 'undefined' && __APP_BUILD_TIME__ ? ` · ${__APP_BUILD_TIME__}` : ''}
            </span>
            <span className="app-footer-links">
              <a
                className="version-changelog-link"
                href="https://github.com/a77664499/Expense-Split/blob/splitledger-v2/CHANGELOG.md"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t(lang, 'changelogLink')}
              </a>
              {onOpenSecurityGuide && (
                <button
                  id="btn-sync-open-security-guide"
                  type="button"
                  className="version-changelog-link version-changelog-btn"
                  onClick={onOpenSecurityGuide}
                >
                  {t(lang, 'securityGuideLink')}
                </button>
              )}
            </span>
          </div>
        </div>

        <div className="modal-footer" style={{ flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              id="btn-modal-check-sync"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onSyncNow}
            >
              <RefreshCw size={14} />
              {t(lang, 'syncModalCheckNow')}
            </button>
            <button
              id="btn-modal-copy-snapshot"
              type="button"
              className="btn btn-soft btn-sm"
              onClick={onCopySnapshot}
            >
              <Copy size={14} />
              {snapshotCopied ? t(lang, 'copied') : t(lang, 'copySnapshotQuickBtn')}
            </button>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            {t(lang, 'close')}
          </button>
        </div>
      </div>
    </div>
  );
}
