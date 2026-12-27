import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Plus,
  Sparkles,
  Upload,
  ShieldCheck,
  WifiOff,
  Lock,
  Trash2,
  ArrowRight,
  Users,
  ReceiptText,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { CURRENCY_LIST, getCurrencyMeta } from '../core/currencies.js';
import { parseActivityJson } from '../core/export.js';
import { detectInAppBrowser, dismissBanner, isDismissedBanner } from '../sync/envCheck.js';
import LangToggle from './LangToggle.jsx';

const IN_APP_BANNER_KEY = 'splitledger_dismiss_inapp_v1';

export default function Lobby({
  lang,
  onLangChange,
  savedActivities,
  onCreateActivity,
  onStartDemo,
  onOpenActivity,
  onRemoveActivity,
  onImportModel,
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [baseCurrency, setBaseCurrency] = useState('HKD');
  const [memberDraft, setMemberDraft] = useState('');
  const [members, setMembers] = useState([]);
  const [myName, setMyName] = useState('');
  const [error, setError] = useState('');
  const [importError, setImportError] = useState('');
  const [inAppDismissed, setInAppDismissed] = useState(() => isDismissedBanner(IN_APP_BANNER_KEY));
  const fileInputRef = useRef(null);

  const inApp = useMemo(() => detectInAppBrowser(), []);
  const unsyncedCount = useMemo(
    () => savedActivities.filter((item) => Boolean(item.pendingSync)).length,
    [savedActivities],
  );

  const addDraftMembers = (rawText) => {
    const parts = rawText
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    setMembers((prev) => {
      const existing = new Set(prev.map((m) => m.toLowerCase()));
      const next = [...prev];
      for (const p of parts) {
        if (!existing.has(p.toLowerCase())) {
          existing.add(p.toLowerCase());
          next.push(p);
        }
      }
      return next;
    });
    setMemberDraft('');
  };

  const handleMemberKeyDown = (e) => {
    if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
      e.preventDefault();
      if (memberDraft.trim()) addDraftMembers(memberDraft);
    }
  };

  const handleCreateSubmit = (e) => {
    e.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) {
      setError(t(lang, 'createErrorName'));
      return;
    }

    const pending = memberDraft
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const mergedMembers = [...members];
    const seen = new Set(mergedMembers.map((m) => m.toLowerCase()));
    for (const p of pending) {
      if (!seen.has(p.toLowerCase())) {
        seen.add(p.toLowerCase());
        mergedMembers.push(p);
      }
    }
    const cleanMyName = myName.trim();
    if (cleanMyName && !seen.has(cleanMyName.toLowerCase())) {
      mergedMembers.unshift(cleanMyName);
    }

    if (mergedMembers.length === 0) {
      setError(t(lang, 'createErrorMembers'));
      return;
    }

    setError('');
    setShowCreate(false);
    onCreateActivity({
      name: cleanName,
      date,
      baseCurrency,
      initialMembers: mergedMembers,
      myName: cleanMyName,
    });
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseActivityJson(text);
      setImportError('');
      onImportModel(parsed);
    } catch {
      setImportError(t(lang, 'importError'));
    }
  };

  return (
    <div className="app-shell">
      <header className="lobby-header">
        <div className="container">
          <div className="lobby-topbar">
            <div className="brand-mark">
              <img src="./icon.svg" alt="SplitLedger" className="brand-logo" />
              <div className="brand-text">
                <span className="brand-title">{t(lang, 'appName')}</span>
                <span className="brand-sub">{t(lang, 'appBrandSub')}</span>
              </div>
            </div>
            <LangToggle lang={lang} onChange={onLangChange} onDark />
          </div>

          <div className="lobby-hero animate-in">
            <h1>{t(lang, 'heroTitle')}</h1>
            <p>{t(lang, 'heroDesc')}</p>

            <div className="lobby-actions">
              <button
                id="btn-open-create"
                type="button"
                className="btn btn-lg btn-hero-primary"
                onClick={() => {
                  setError('');
                  setShowCreate(true);
                }}
              >
                <Plus size={18} />
                {t(lang, 'createActivity')}
              </button>
              <button
                id="btn-try-demo"
                type="button"
                className="btn btn-lg btn-hero-secondary"
                onClick={onStartDemo}
              >
                <Sparkles size={17} />
                {t(lang, 'tryDemo')}
              </button>
              <button
                id="btn-import-json"
                type="button"
                className="btn btn-lg btn-hero-secondary"
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={17} />
                {t(lang, 'importJson')}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </div>

            <div className="trust-row">
              <span className="trust-item">
                <ShieldCheck size={15} /> {t(lang, 'privacyBadge1')}
              </span>
              <span className="trust-item">
                <Lock size={15} /> {t(lang, 'privacyBadge2')}
              </span>
              <span className="trust-item">
                <WifiOff size={15} /> {t(lang, 'privacyBadge3')}
              </span>
            </div>
          </div>
        </div>
      </header>

      <main className="lobby-body">
        <div className="container">
          {inApp.isInApp && !inAppDismissed && (
            <div className="warning-banner" id="lobby-inapp-banner">
              <div className="warning-banner-main">
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div className="warning-banner-desc">
                    {t(lang, 'inAppBrowserBanner', { app: inApp.appName })}
                  </div>
                </div>
              </div>
              <div className="warning-banner-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    dismissBanner(IN_APP_BANNER_KEY);
                    setInAppDismissed(true);
                  }}
                >
                  {t(lang, 'dismiss')}
                </button>
              </div>
            </div>
          )}

          {unsyncedCount > 0 && (
            <div className="warning-banner" id="lobby-unsynced-banner">
              <div className="warning-banner-main">
                <AlertTriangle size={17} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div className="warning-banner-title">
                    {t(lang, 'lobbyUnsyncedBanner', { n: unsyncedCount })}
                  </div>
                </div>
              </div>
            </div>
          )}

          {importError && (
            <div className="error-box" style={{ marginBottom: 16 }}>
              {importError}
            </div>
          )}

          <div className="section-heading-row">
            <h2 className="section-heading">{t(lang, 'savedActivities')}</h2>
            <span className="badge badge-ice num">{savedActivities.length}</span>
          </div>

          {savedActivities.length === 0 ? (
            <div className="empty-state">
              <ReceiptText size={32} style={{ color: 'var(--ink-400)' }} />
              <p>{t(lang, 'noSavedYet')}</p>
            </div>
          ) : (
            <div className="activity-grid">
              {savedActivities.map((item) => (
                <div
                  key={item.roomId}
                  className="activity-card"
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenActivity(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenActivity(item);
                    }
                  }}
                >
                  <div className="activity-card-top">
                    <h3 className="activity-card-title">{item.name}</h3>
                    <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', justifyContent: 'flex-end', flexShrink: 0 }}>
                      {item.pendingSync ? (
                        <span className="badge badge-amber" data-sync-badge="unsynced">
                          {t(lang, 'lobbyUnsyncedBadge')}
                        </span>
                      ) : item.lastSyncedAt ? (
                        <span className="badge badge-mint" data-sync-badge="synced">
                          {t(lang, 'lobbySyncedBadge')}
                        </span>
                      ) : null}
                      <span className="badge badge-ice">{item.baseCurrency || 'HKD'}</span>
                    </div>
                  </div>
                  <div className="activity-card-meta">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Users size={14} /> {t(lang, 'membersCount', { n: item.peopleCount ?? 0 })}
                    </span>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <ReceiptText size={14} /> {t(lang, 'expensesCount', { n: item.expenseCount ?? 0 })}
                    </span>
                  </div>
                  <div className="activity-card-footer">
                    <span>
                      {t(lang, 'lastOpened', {
                        date: String(item.updatedAt || item.date || '').slice(0, 10),
                      })}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={t(lang, 'removeFromDevice')}
                        title={t(lang, 'removeFromDevice')}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (window.confirm(t(lang, 'removeConfirm', { name: item.name }))) {
                            onRemoveActivity(item.roomId);
                          }
                        }}
                      >
                        <Trash2 size={15} style={{ color: 'var(--ink-400)' }} />
                      </button>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontWeight: 700,
                          color: 'var(--navy-900)',
                          fontSize: 13,
                        }}
                      >
                        {t(lang, 'openActivity')} <ArrowRight size={14} />
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>

      {showCreate && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowCreate(false);
          }}
        >
          <form className="modal-panel" onSubmit={handleCreateSubmit}>
            <div className="modal-header">
              <h2>{t(lang, 'createModalTitle')}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setShowCreate(false)}
                aria-label={t(lang, 'close')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              {error && <div className="error-box">{error}</div>}
              <div className="field">
                <label htmlFor="create-name">{t(lang, 'activityNameLabel')}</label>
                <input
                  id="create-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t(lang, 'activityNamePlaceholder')}
                  autoFocus
                />
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="create-date">{t(lang, 'activityDateLabel')}</label>
                  <input
                    id="create-date"
                    type="date"
                    className="input"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="create-base-currency">{t(lang, 'baseCurrencyLabel')}</label>
                  <select
                    id="create-base-currency"
                    className="select"
                    value={baseCurrency}
                    onChange={(e) => setBaseCurrency(e.target.value)}
                  >
                    {CURRENCY_LIST.map((code) => {
                      const meta = getCurrencyMeta(code);
                      return (
                        <option key={code} value={code}>
                          {code} — {lang === 'zh-HK' ? meta.nameZh : meta.nameEn}
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="create-members-input">{t(lang, 'initialMembersLabel')}</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    id="create-members-input"
                    className="input"
                    value={memberDraft}
                    onChange={(e) => setMemberDraft(e.target.value)}
                    onKeyDown={handleMemberKeyDown}
                    placeholder={t(lang, 'initialMembersPlaceholder')}
                  />
                  <button
                    type="button"
                    className="btn btn-soft"
                    onClick={() => addDraftMembers(memberDraft)}
                  >
                    <Plus size={16} />
                  </button>
                </div>
                {members.length > 0 && (
                  <div className="chip-group" style={{ marginTop: 6 }}>
                    {members.map((m) => (
                      <button
                        key={m}
                        type="button"
                        className="choice-chip selected"
                        onClick={() => setMembers((prev) => prev.filter((x) => x !== m))}
                        title="Remove"
                      >
                        {m} <X size={13} />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="field">
                <label htmlFor="create-my-name">{t(lang, 'myNameLabel')}</label>
                <input
                  id="create-my-name"
                  className="input"
                  value={myName}
                  onChange={(e) => setMyName(e.target.value)}
                  placeholder={t(lang, 'myNamePlaceholder')}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={() => setShowCreate(false)}>
                {t(lang, 'cancel')}
              </button>
              <button id="btn-create-submit" type="submit" className="btn btn-primary">
                {t(lang, 'createAndOpen')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
