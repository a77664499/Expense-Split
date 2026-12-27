import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Baby,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Eye,
  EyeOff,
  Home,
  Link2,
  Plus,
  Sparkles,
  Upload,
  ShieldAlert,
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
import { formatLocalDate, getLocalIsoDate } from '../core/utils.js';
import { isEncryptedBackupJson, parseRoomLink } from '../sync/crypto.js';
import { detectInAppBrowser, dismissBanner, isDismissedBanner } from '../sync/envCheck.js';
import LangToggle from './LangToggle.jsx';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';
import { UnlockBackupModal } from './BackupModal.jsx';

const IN_APP_BANNER_KEY = 'splitledger_dismiss_inapp_v1';

export default function Lobby({
  lang,
  onLangChange,
  savedActivities,
  pinEnabled = false,
  onOpenPinSettings,
  onLockNow,
  privacyMask = false,
  onTogglePrivacyMask,
  onToggleHideActivity,
  onOpenSecurityGuide,
  onCreateActivity,
  onStartDemo,
  onOpenActivity,
  onJoinByLink,
  onRemoveActivity,
  onImportModel,
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [date, setDate] = useState(() => getLocalIsoDate());
  const [baseCurrency, setBaseCurrency] = useState('HKD');
  const [memberDraft, setMemberDraft] = useState('');
  const [members, setMembers] = useState([]);
  const [childMemberKeys, setChildMemberKeys] = useState([]);
  const [initialGroups, setInitialGroups] = useState([]);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [groupNameDraft, setGroupNameDraft] = useState('');
  const [groupMembersDraft, setGroupMembersDraft] = useState('');
  const [groupChildKeys, setGroupChildKeys] = useState([]);
  const [groupMergeBilling, setGroupMergeBilling] = useState(true);
  const [groupError, setGroupError] = useState('');
  const [myName, setMyName] = useState('');
  const [error, setError] = useState('');
  const [importError, setImportError] = useState('');
  const [joinLinkDraft, setJoinLinkDraft] = useState('');
  const [joinLinkError, setJoinLinkError] = useState('');
  const [joinEphemeral, setJoinEphemeral] = useState(false);
  const [hiddenOpen, setHiddenOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const [encryptedImportText, setEncryptedImportText] = useState('');
  const [inAppDismissed, setInAppDismissed] = useState(() => isDismissedBanner(IN_APP_BANNER_KEY));
  const fileInputRef = useRef(null);
  const joinLinkInputRef = useRef(null);

  const handleJoinLinkSubmit = (e) => {
    e.preventDefault();
    const parsed = parseRoomLink(joinLinkDraft);
    if (!parsed) {
      setJoinLinkError(t(lang, 'joinLinkError'));
      return;
    }
    setJoinLinkError('');
    setJoinLinkDraft('');
    const ephemeral = joinEphemeral;
    setJoinEphemeral(false);
    if (onJoinByLink) {
      onJoinByLink({ ...parsed, ephemeral });
    }
  };

  const handlePasteJoinLink = async () => {
    try {
      const text = await navigator.clipboard?.readText();
      if (text && text.trim()) {
        setJoinLinkDraft(text.trim());
        setJoinLinkError('');
        return;
      }
    } catch {
      // Clipboard read may be denied on some browsers; fall back to focusing input
    }
    joinLinkInputRef.current?.focus();
  };

  const inApp = useMemo(() => detectInAppBrowser(), []);
  const unsyncedCount = useMemo(
    () => savedActivities.filter((item) => Boolean(item.pendingSync)).length,
    [savedActivities],
  );

  const resetCreateForm = () => {
    setName('');
    setDate(getLocalIsoDate());
    setMemberDraft('');
    setMembers([]);
    setChildMemberKeys([]);
    setInitialGroups([]);
    setShowGroupForm(false);
    setGroupNameDraft('');
    setGroupMembersDraft('');
    setGroupChildKeys([]);
    setGroupMergeBilling(true);
    setGroupError('');
    setMyName('');
    setError('');
  };

  const mergeUniqueNames = (baseList, rawNames) => {
    const existing = new Set(baseList.map((m) => m.toLowerCase()));
    const next = [...baseList];
    for (const p of rawNames) {
      if (!existing.has(p.toLowerCase())) {
        existing.add(p.toLowerCase());
        next.push(p);
      }
    }
    return next;
  };

  const parsedGroupMembers = useMemo(() => {
    const parts = groupMembersDraft
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    return mergeUniqueNames([], parts);
  }, [groupMembersDraft]);

  const toggleDraftGroupChild = (memberName) => {
    const key = memberName.toLowerCase();
    setGroupChildKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const addDraftMembers = (rawText) => {
    const parts = rawText
      .split(/[,，\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!parts.length) return;
    setMembers((prev) => mergeUniqueNames(prev, parts));
    setMemberDraft('');
  };

  const handleAddCreateGroup = () => {
    const unique = parsedGroupMembers;
    if (unique.length < 2) {
      setGroupError(t(lang, 'createGroupMinMembersErr'));
      return;
    }
    const childMembers = unique.filter((m) => groupChildKeys.includes(m.toLowerCase()));
    const resolvedName = groupNameDraft.trim() || (
      groupMergeBilling
        ? t(lang, 'familyGroupDefaultName', { name: unique[0] })
        : t(lang, 'customGroupDefaultName', { name: unique[0], n: unique.length })
    );
    setInitialGroups((prev) => [
      ...prev,
      {
        id: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: resolvedName,
        members: unique,
        childMembers,
        mergeBilling: groupMergeBilling,
      },
    ]);
    setMembers((prev) => mergeUniqueNames(prev, unique));
    if (childMembers.length > 0) {
      setChildMemberKeys((prev) => [
        ...new Set([...prev, ...childMembers.map((m) => m.toLowerCase())]),
      ]);
    }
    setGroupNameDraft('');
    setGroupMembersDraft('');
    setGroupChildKeys([]);
    setGroupMergeBilling(true);
    setGroupError('');
    setShowGroupForm(false);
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
    let mergedMembers = mergeUniqueNames(members, pending);
    for (const grp of initialGroups) {
      mergedMembers = mergeUniqueNames(mergedMembers, grp.members || []);
    }
    const cleanMyName = myName.trim();
    if (cleanMyName && !mergedMembers.some((m) => m.toLowerCase() === cleanMyName.toLowerCase())) {
      mergedMembers.unshift(cleanMyName);
    }

    if (mergedMembers.length === 0) {
      setError(t(lang, 'createErrorMembers'));
      return;
    }

    const childKeySet = new Set(childMemberKeys);
    for (const grp of initialGroups) {
      for (const cm of grp.childMembers || []) {
        childKeySet.add(String(cm || '').trim().toLowerCase());
      }
    }

    const initialMembersPayload = mergedMembers.map((memberName) => ({
      name: memberName,
      isChild: childKeySet.has(memberName.toLowerCase()),
    }));

    const groupsToPass = initialGroups.map((g) => ({
      name: g.name,
      members: g.members,
      childMembers: g.childMembers || [],
      mergeBilling: g.mergeBilling,
    }));

    setShowCreate(false);
    resetCreateForm();
    onCreateActivity({
      name: cleanName,
      date,
      baseCurrency,
      initialMembers: initialMembersPayload,
      initialGroups: groupsToPass,
      myName: cleanMyName,
    });
  };

  const handleFileChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      if (isEncryptedBackupJson(text)) {
        setImportError('');
        setEncryptedImportText(text);
        return;
      }
      const parsed = parseActivityJson(text);
      setImportError('');
      setConfirmDialog({
        tone: 'warning',
        title: t(lang, 'confirmImportJsonTitle'),
        summaryLines: [
          { label: t(lang, 'summaryActivity'), value: parsed.activity.name },
          { label: t(lang, 'colPerson'), value: String(parsed.people.length) },
          { label: t(lang, 'colExpense'), value: String(parsed.expenses.length) },
        ],
        warnings: [t(lang, 'warnImportJson'), t(lang, 'warnUnverifiedIdentity')],
        confirmLabel: t(lang, 'confirmProceed'),
        onConfirm: () => {
          setConfirmDialog(null);
          onImportModel(parsed);
        },
      });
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
            <div className="lobby-topbar-actions">
              {onOpenPinSettings && (
                <button
                  id="btn-open-pin-settings"
                  type="button"
                  className={`lobby-pin-btn ${pinEnabled ? 'is-active' : ''}`}
                  onClick={onOpenPinSettings}
                >
                  <Lock size={13} />
                  <span>{pinEnabled ? t(lang, 'pinLockActiveBadge') : t(lang, 'pinLockBtn')}</span>
                </button>
              )}
              {pinEnabled && onLockNow && (
                <button
                  id="btn-lock-app-now"
                  type="button"
                  className="lobby-pin-btn"
                  onClick={onLockNow}
                  title={t(lang, 'pinLockNowBtn')}
                >
                  <span>{t(lang, 'pinLockNowBtn')}</span>
                </button>
              )}
              <LangToggle lang={lang} onChange={onLangChange} onDark />
            </div>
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
                  setDate(getLocalIsoDate());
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

          <section className="surface-card join-link-card" aria-label={t(lang, 'joinLinkTitle')}>
            <div className="join-link-header">
              <div className="join-link-title">
                <Link2 size={16} />
                <h2>{t(lang, 'joinLinkTitle')}</h2>
              </div>
              <p className="join-link-hint">{t(lang, 'joinLinkHint')}</p>
            </div>
            <form className="join-link-form" onSubmit={handleJoinLinkSubmit}>
              <input
                ref={joinLinkInputRef}
                id="input-join-link"
                type="text"
                className="input"
                value={joinLinkDraft}
                onChange={(e) => {
                  setJoinLinkDraft(e.target.value);
                  if (joinLinkError) setJoinLinkError('');
                }}
                placeholder={t(lang, 'joinLinkPlaceholder')}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck="false"
              />
              <div className="join-link-actions">
                <button
                  id="btn-paste-join-link"
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={handlePasteJoinLink}
                >
                  <ClipboardPaste size={15} />
                  {t(lang, 'joinLinkPasteBtn')}
                </button>
                <button
                  id="btn-join-link-submit"
                  type="submit"
                  className="btn btn-primary btn-sm"
                >
                  <ArrowRight size={15} />
                  {t(lang, 'joinLinkSubmitBtn')}
                </button>
              </div>
            </form>
            <label className="checkbox-row join-ephemeral-row">
              <input
                id="chk-join-ephemeral"
                type="checkbox"
                checked={joinEphemeral}
                onChange={(e) => setJoinEphemeral(e.target.checked)}
              />
              <span>{t(lang, 'joinEphemeralLabel')}</span>
            </label>
            {joinLinkError && (
              <div id="join-link-error" className="error-box" style={{ marginTop: 10 }}>
                {joinLinkError}
              </div>
            )}
          </section>

          {(() => {
            const visibleActivities = savedActivities.filter((item) => !item.hidden);
            const hiddenActivities = savedActivities.filter((item) => Boolean(item.hidden));

            const renderCard = (item, isHiddenCard = false) => (
              <div
                key={item.roomId}
                className={`activity-card ${privacyMask ? 'is-masked' : ''}`}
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
                  <h3 className="activity-card-title">
                    {privacyMask ? t(lang, 'privacyMaskedTitle') : item.name}
                  </h3>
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
                    <span className="badge badge-ice">{privacyMask ? '•••' : (item.baseCurrency || 'HKD')}</span>
                  </div>
                </div>
                <div className="activity-card-meta">
                  {privacyMask ? (
                    <span>{t(lang, 'privacyMaskedMeta')}</span>
                  ) : (
                    <>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Users size={14} /> {t(lang, 'membersCount', { n: item.peopleCount ?? 0 })}
                      </span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <ReceiptText size={14} /> {t(lang, 'expensesCount', { n: item.expenseCount ?? 0 })}
                      </span>
                    </>
                  )}
                </div>
                <div className="activity-card-footer">
                  <span>
                    {privacyMask
                      ? '••••-••-••'
                      : t(lang, 'lastOpened', {
                          date: formatLocalDate(item.updatedAt || item.date),
                        })}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {onToggleHideActivity && (
                      <button
                        id={`btn-hide-activity-${item.roomId}`}
                        type="button"
                        className="btn btn-ghost btn-icon"
                        aria-label={isHiddenCard ? t(lang, 'unhideActivityBtn') : t(lang, 'hideActivityBtn')}
                        title={isHiddenCard ? t(lang, 'unhideActivityBtn') : t(lang, 'hideActivityBtn')}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleHideActivity(item.roomId, !isHiddenCard);
                        }}
                      >
                        {isHiddenCard ? (
                          <Eye size={15} style={{ color: 'var(--ink-500)' }} />
                        ) : (
                          <EyeOff size={15} style={{ color: 'var(--ink-400)' }} />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-ghost btn-icon"
                      aria-label={t(lang, 'removeFromDevice')}
                      title={t(lang, 'removeFromDevice')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setConfirmDialog({
                          tone: 'danger',
                          title: t(lang, 'confirmRemoveActivityTitle'),
                          summaryLines: [{ label: t(lang, 'summaryActivity'), value: privacyMask ? t(lang, 'privacyMaskedTitle') : item.name }],
                          warnings: [t(lang, 'removeConfirm', { name: privacyMask ? t(lang, 'privacyMaskedTitle') : item.name })],
                          confirmLabel: t(lang, 'confirmDelete'),
                          onConfirm: () => {
                            setConfirmDialog(null);
                            onRemoveActivity(item.roomId);
                          },
                        });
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
            );

            return (
              <>
                <div className="section-heading-row">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <h2 className="section-heading">{t(lang, 'savedActivities')}</h2>
                    <span className="badge badge-ice num">{visibleActivities.length}</span>
                  </div>
                  {savedActivities.length > 0 && onTogglePrivacyMask && (
                    <div className="section-heading-actions">
                      <button
                        id="btn-toggle-privacy-mask"
                        type="button"
                        className={`btn btn-sm ${privacyMask ? 'btn-primary' : 'btn-soft'}`}
                        aria-pressed={privacyMask}
                        onClick={onTogglePrivacyMask}
                      >
                        {privacyMask ? <Eye size={14} /> : <EyeOff size={14} />}
                        <span>{privacyMask ? t(lang, 'privacyMaskDisable') : t(lang, 'privacyMaskEnable')}</span>
                      </button>
                    </div>
                  )}
                </div>

                {savedActivities.length === 0 ? (
                  <div className="empty-state">
                    <ReceiptText size={32} style={{ color: 'var(--ink-400)' }} />
                    <p>{t(lang, 'noSavedYet')}</p>
                  </div>
                ) : visibleActivities.length === 0 ? (
                  <div className="empty-state">
                    <EyeOff size={28} style={{ color: 'var(--ink-400)' }} />
                    <p>{t(lang, 'allActivitiesHiddenNote')}</p>
                  </div>
                ) : (
                  <div className="activity-grid">
                    {visibleActivities.map((item) => renderCard(item, false))}
                  </div>
                )}

                {hiddenActivities.length > 0 && (
                  <div className="hidden-activities-section">
                    <button
                      id="btn-toggle-hidden-activities"
                      type="button"
                      className="hidden-activities-toggle"
                      aria-expanded={hiddenOpen}
                      onClick={() => setHiddenOpen((v) => !v)}
                    >
                      <EyeOff size={15} />
                      <span>{t(lang, 'hiddenActivitiesTitle', { n: hiddenActivities.length })}</span>
                      {hiddenOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                    {hiddenOpen && (
                      <div className="activity-grid" id="hidden-activities-grid" style={{ marginTop: 12 }}>
                        {hiddenActivities.map((item) => renderCard(item, true))}
                      </div>
                    )}
                  </div>
                )}
              </>
            );
          })()}

          <div className="app-version-footer num">
            <span>SplitLedger · build {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'dev'}</span>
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
                  id="btn-open-security-guide"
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

              <div className="field create-group-section">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span className="field-label">{t(lang, 'createGroupsLabel')}</span>
                  <button
                    id="btn-toggle-create-group"
                    type="button"
                    className="btn btn-soft btn-sm"
                    onClick={() => {
                      setGroupError('');
                      setShowGroupForm((v) => !v);
                    }}
                  >
                    <Plus size={14} />
                    {t(lang, 'createAddGroupToggle')}
                  </button>
                </div>

                {initialGroups.length > 0 && (
                  <div className="create-group-pills">
                    {initialGroups.map((grp) => (
                      <span key={grp.id} className="create-group-pill" data-create-group={grp.name}>
                        {grp.mergeBilling ? <Home size={13} /> : <Users size={13} />}
                        <span className="create-group-pill-title">{grp.name}</span>
                        <span className="badge badge-neutral num">{grp.members.length}</span>
                        {grp.childMembers?.length > 0 && (
                          <span className="badge badge-amber num">
                            {t(lang, 'createGroupChildrenCount', { n: grp.childMembers.length })}
                          </span>
                        )}
                        {grp.mergeBilling && (
                          <span className="create-group-pill-meta">
                            · {t(lang, 'createGroupPayerTag', { name: grp.members[0] })}
                          </span>
                        )}
                        <button
                          type="button"
                          className="proxy-covered-remove"
                          onClick={() => setInitialGroups((prev) => prev.filter((x) => x.id !== grp.id))}
                          aria-label={`${t(lang, 'delete')} ${grp.name}`}
                        >
                          <X size={13} />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {showGroupForm && (
                  <div className="create-group-box">
                    {groupError && <div className="error-box">{groupError}</div>}
                    <div className="field">
                      <label htmlFor="create-group-name">{t(lang, 'createGroupNameLabel')}</label>
                      <input
                        id="create-group-name"
                        className="input input-sm"
                        value={groupNameDraft}
                        onChange={(e) => setGroupNameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.preventDefault();
                        }}
                        placeholder={t(lang, 'createGroupNamePlaceholder')}
                      />
                    </div>
                    <div className="field">
                      <label htmlFor="create-group-members">{t(lang, 'createGroupMembersLabel')}</label>
                      <input
                        id="create-group-members"
                        className="input input-sm"
                        value={groupMembersDraft}
                        onChange={(e) => setGroupMembersDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCreateGroup();
                          }
                        }}
                        placeholder={t(lang, 'createGroupMembersPlaceholder')}
                      />
                    </div>
                    {parsedGroupMembers.length > 0 && (
                      <div className="create-group-child-picker">
                        <span className="create-group-child-label">
                          {t(lang, 'createGroupChildrenLabel')}
                        </span>
                        <div className="chip-group">
                          {parsedGroupMembers.map((memberName, idx) => {
                            const isChild = groupChildKeys.includes(memberName.toLowerCase());
                            return (
                              <button
                                key={memberName}
                                id={`create-group-child-${idx}`}
                                type="button"
                                className={`child-pick-chip ${isChild ? 'selected' : ''}`}
                                aria-pressed={isChild}
                                onClick={() => toggleDraftGroupChild(memberName)}
                              >
                                <Baby size={13} />
                                <span>{memberName}</span>
                                {isChild && <span>({t(lang, 'roleChildBadge')})</span>}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                    <label className="checkbox-row" style={{ fontSize: 12.5 }}>
                      <input
                        id="chk-create-group-merge"
                        type="checkbox"
                        checked={groupMergeBilling}
                        onChange={(e) => setGroupMergeBilling(e.target.checked)}
                      />
                      <span>{t(lang, 'createGroupMergeBilling')}</span>
                    </label>
                    <div className="proxy-builder-actions">
                      <button
                        id="btn-confirm-create-group"
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={handleAddCreateGroup}
                      >
                        {t(lang, 'createGroupConfirmBtn')}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          setGroupError('');
                          setGroupChildKeys([]);
                          setShowGroupForm(false);
                        }}
                      >
                        {t(lang, 'cancel')}
                      </button>
                    </div>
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

              <div className="security-notice-banner tone-warning" id="create-security-notice">
                <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>{t(lang, 'createSecurityNotice')}</span>
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowCreate(false);
                  resetCreateForm();
                }}
              >
                {t(lang, 'cancel')}
              </button>
              <button id="btn-create-submit" type="submit" className="btn btn-primary">
                {t(lang, 'createAndOpen')}
              </button>
            </div>
          </form>
        </div>
      )}

      <UnlockBackupModal
        open={Boolean(encryptedImportText)}
        lang={lang}
        encryptedText={encryptedImportText}
        onUnlocked={(parsed) => {
          setEncryptedImportText('');
          onImportModel(parsed);
        }}
        onClose={() => setEncryptedImportText('')}
      />

      <ConfirmWarningModal
        open={Boolean(confirmDialog)}
        lang={lang}
        tone={confirmDialog?.tone || 'warning'}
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
