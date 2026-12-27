import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  BarChart3,
  Copy,
  ReceiptText,
  RefreshCw,
  Users,
  Share2,
  UserCircle2,
  Plus,
  WifiOff,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { buildActivityReport } from '../core/calculator.js';
import { buildRoomHash } from '../sync/crypto.js';
import {
  addOrUpdateExpense,
  addOrUpdateGroup,
  addOrUpdatePerson,
  emptyTrash,
  encodeSnapshotToHashParam,
  MAX_SNAPSHOT_PARAM_LEN,
  purgeExpense,
  removeExpense,
  removeGroup,
  removePerson,
  removeProxyGroup,
  removeProxyRule,
  restoreExpense,
  setFxRate,
  setMultipleFxRates,
  setProxyGroup,
  setProxyRule,
  toggleTransferSettled,
  transferProxyGroupPayer,
  updateActivityMeta,
} from '../sync/docModel.js';
import { detectInAppBrowser, dismissBanner, isDismissedBanner } from '../sync/envCheck.js';
import LangToggle from './LangToggle.jsx';
import ExpensesTab from './ExpensesTab.jsx';
import ExpenseModal from './ExpenseModal.jsx';
import ReportTab from './ReportTab.jsx';
import PeopleFxTab from './PeopleFxTab.jsx';
import ShareModal from './ShareModal.jsx';
import SyncStatusModal from './SyncStatusModal.jsx';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

const IN_APP_BANNER_KEY = 'splitledger_dismiss_inapp_v1';

export default function ActivityRoom({
  lang,
  onLangChange,
  roomId,
  secretKey,
  doc,
  model,
  syncStatus,
  identityId,
  roomReady = true,
  isEphemeral = false,
  autoOpenShare = false,
  onClearAutoOpenShare,
  onRotateRoomKey,
  onOpenSecurityGuide,
  onSelectIdentity,
  onSyncNow,
  onBackToLobby,
}) {
  const [activeTab, setActiveTab] = useState('expenses');
  const [selectedDate, setSelectedDate] = useState('');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [justRotatedBanner, setJustRotatedBanner] = useState(false);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [snapshotCopied, setSnapshotCopied] = useState(false);
  const [inAppDismissed, setInAppDismissed] = useState(() => isDismissedBanner(IN_APP_BANNER_KEY));
  const [whoamiOpen, setWhoamiOpen] = useState(false);
  const [pendingAction, setPendingAction] = useState(null);
  const autoPromptedRoomRef = useRef('');
  const [newSelfName, setNewSelfName] = useState('');
  const [metaEditOpen, setMetaEditOpen] = useState(false);
  const [metaNameDraft, setMetaNameDraft] = useState('');
  const [metaDateDraft, setMetaDateDraft] = useState('');
  const [toast, setToast] = useState(null);
  const toastTimerRef = useRef(null);
  const [confirmDialog, setConfirmDialog] = useState(null);

  const isRevoked = Boolean(model.activity?.revokedAt);
  const inApp = useMemo(() => detectInAppBrowser(), []);

  useEffect(() => {
    if (autoOpenShare && roomReady && !isRevoked) {
      setJustRotatedBanner(true);
      setShareModalOpen(true);
      onClearAutoOpenShare?.();
    }
  }, [autoOpenShare, roomReady, isRevoked, onClearAutoOpenShare]);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const identityPerson = useMemo(
    () => model.people.find((p) => p.id === identityId) || null,
    [model.people, identityId],
  );
  const actorName = identityPerson?.name || '';

  useEffect(() => {
    if (!roomReady || !roomId || isRevoked) return;
    if (identityPerson) {
      autoPromptedRoomRef.current = roomId;
      return;
    }
    if (model.people.length > 0 && autoPromptedRoomRef.current !== roomId) {
      autoPromptedRoomRef.current = roomId;
      setPendingAction(null);
      setWhoamiOpen(true);
    }
  }, [roomReady, roomId, isRevoked, identityPerson, model.people.length]);

  const executePendingAction = (action) => {
    if (!action || isRevoked) return;
    if (action.type === 'addExpense') {
      setEditingExpense(null);
      setExpenseModalOpen(true);
    } else if (action.type === 'editExpense') {
      setEditingExpense(action.expense);
      setExpenseModalOpen(true);
    }
  };

  const runOrPromptIdentity = (action) => {
    if (isRevoked) return;
    if (!identityPerson && model.people.length > 0) {
      setPendingAction(action);
      setWhoamiOpen(true);
      return;
    }
    executePendingAction(action);
  };

  const completeWhoami = (personId) => {
    onSelectIdentity(personId);
    setWhoamiOpen(false);
    if (pendingAction) {
      const nextAction = pendingAction;
      setPendingAction(null);
      executePendingAction(nextAction);
    }
  };

  const dismissWhoami = () => {
    setWhoamiOpen(false);
    if (pendingAction) {
      const nextAction = pendingAction;
      setPendingAction(null);
      executePendingAction(nextAction);
    }
  };

  const availableExpenseDates = useMemo(
    () => [...new Set((model.expenses || []).map((e) => e.date).filter(Boolean))],
    [model.expenses],
  );
  const activeSelectedDate =
    selectedDate && availableExpenseDates.includes(selectedDate) ? selectedDate : '';

  useEffect(() => {
    if (selectedDate && !availableExpenseDates.includes(selectedDate)) {
      setSelectedDate('');
    }
  }, [selectedDate, availableExpenseDates]);

  const report = useMemo(() => {
    try {
      return buildActivityReport(model, {
        expenseDate: activeSelectedDate,
        settlementMode: model.activity.settlementMode,
      });
    } catch {
      return buildActivityReport(
        { ...model, expenses: [], proxyRules: [] },
        { expenseDate: '', settlementMode: model.activity.settlementMode },
      );
    }
  }, [model, activeSelectedDate]);

  const showToast = (text, undoExpense = null, durationMs = 6000) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    const timer = setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, durationMs);
    toastTimerRef.current = timer;
    setToast({ text, undoExpense, timer });
  };

  const handleSaveExpense = (payload) => {
    if (isRevoked) return;
    addOrUpdateExpense(doc, payload, actorName);
    setExpenseModalOpen(false);
    setEditingExpense(null);
    showToast(t(lang, 'expenseSavedToast', { desc: payload.description }), null, 2500);
  };

  const handleDeleteExpense = (expense) => {
    if (isRevoked) return;
    const trashed = removeExpense(doc, expense.id, actorName);
    setExpenseModalOpen(false);
    setEditingExpense(null);
    if (trashed) {
      showToast(t(lang, 'trashedToast', { desc: trashed.description }), trashed, 6000);
    }
  };

  const handleUndoDelete = () => {
    if (!toast?.undoExpense) return;
    if (toast.timer) clearTimeout(toast.timer);
    restoreExpense(doc, toast.undoExpense.id, actorName);
    setToast(null);
  };

  const handleRestoreExpense = (expense) => {
    const restored = restoreExpense(doc, expense.id, actorName);
    if (restored) {
      showToast(t(lang, 'restoredToast', { desc: restored.description }), null, 3000);
    }
  };

  const handlePurgeExpense = (expense) => {
    purgeExpense(doc, expense.id, actorName);
  };

  const handleEmptyTrash = () => {
    emptyTrash(doc, actorName);
  };

  const isOfflinePending = syncStatus.connectedRelays === 0 && Boolean(syncStatus.pendingSync);

  useEffect(() => {
    if (!isOfflinePending) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isOfflinePending]);

  const handleBackClick = () => {
    if (isOfflinePending) {
      setConfirmDialog({
        tone: 'warning',
        title: t(lang, 'confirmLeaveUnsyncedTitle'),
        warnings: [t(lang, 'leaveUnsyncedConfirm')],
        confirmLabel: t(lang, 'confirmProceed'),
        onConfirm: () => {
          setConfirmDialog(null);
          onBackToLobby();
        },
      });
      return;
    }
    onBackToLobby();
  };

  const performQuickCopySnapshot = async () => {
    const base = `${window.location.origin}${window.location.pathname}`;
    let urlToCopy = `${base}${buildRoomHash(roomId, secretKey)}`;
    try {
      const param = encodeSnapshotToHashParam(doc);
      if (param.length <= MAX_SNAPSHOT_PARAM_LEN) {
        urlToCopy = `${base}${buildRoomHash(roomId, secretKey, param)}`;
      }
    } catch {
      // fall back to live url
    }
    try {
      await navigator.clipboard.writeText(urlToCopy);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = urlToCopy;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setSnapshotCopied(true);
    showToast(t(lang, 'copied'), null, 2000);
    setTimeout(() => setSnapshotCopied(false), 2000);
  };

  const handleQuickCopySnapshot = () => {
    setConfirmDialog({
      tone: 'danger',
      title: t(lang, 'confirmCopySnapLinkTitle'),
      summaryLines: [{ label: t(lang, 'summaryActivity'), value: model.activity.name }],
      warnings: [
        t(lang, 'warnSnapshotContainsAll'),
        t(lang, 'warnLinkFullPower'),
        t(lang, 'warnUnverifiedIdentity'),
      ],
      confirmLabel: t(lang, 'confirmCopy'),
      onConfirm: () => {
        setConfirmDialog(null);
        performQuickCopySnapshot();
      },
    });
  };

  const syncClass =
    syncStatus.connectedRelays > 0
      ? 'synced'
      : isOfflinePending
        ? 'pending'
        : syncStatus.phase === 'connecting'
          ? ''
          : 'offline';
  const syncLabel =
    syncStatus.phase === 'syncing'
      ? t(lang, 'syncSyncing')
      : syncStatus.connectedRelays > 0
        ? t(lang, 'syncSynced', { n: syncStatus.connectedRelays })
        : isOfflinePending
          ? t(lang, 'syncOfflinePending')
          : syncStatus.phase === 'connecting'
            ? t(lang, 'syncConnecting')
            : t(lang, 'syncOffline');

  const handleAddSelf = (e) => {
    e.preventDefault();
    const clean = newSelfName.trim();
    if (!clean) return;
    const existing = model.people.find(
      (p) => p.name.trim().toLowerCase() === clean.toLowerCase(),
    );
    const id = existing ? existing.id : addOrUpdatePerson(doc, { name: clean }, clean);
    setNewSelfName('');
    completeWhoami(id);
  };

  const handleOpenMetaEdit = () => {
    if (isRevoked) return;
    setMetaNameDraft(model.activity.name);
    setMetaDateDraft(model.activity.date);
    setMetaEditOpen(true);
  };

  const handleSaveMeta = (e) => {
    e.preventDefault();
    if (isRevoked) return;
    const clean = metaNameDraft.trim();
    if (!clean) return;
    updateActivityMeta(doc, { name: clean, date: metaDateDraft }, actorName);
    setMetaEditOpen(false);
  };

  return (
    <div className="app-shell">
      <header className="room-header">
        <div className="container">
          <div className="room-header-top">
            <div className="room-header-left">
              <button
                id="btn-back-lobby"
                type="button"
                className="header-back-btn"
                onClick={handleBackClick}
                aria-label={t(lang, 'backToLobby')}
                title={t(lang, 'backToLobby')}
              >
                <ChevronLeft size={20} />
              </button>
              <div className="room-title-block">
                <h1
                  className="room-title"
                  style={{ cursor: isRevoked ? 'default' : 'pointer' }}
                  onClick={handleOpenMetaEdit}
                  title={isRevoked ? '' : t(lang, 'editActivityMeta')}
                >
                  {model.activity.name || t(lang, 'appName')}
                </h1>
                <div className="room-subtitle-row">
                  <button
                    id="btn-sync-status"
                    type="button"
                    className={`sync-pill ${syncClass}`}
                    onClick={() => setSyncModalOpen(true)}
                    title={t(lang, 'syncTapToRetry')}
                  >
                    <span className="sync-dot" />
                    <span>{syncLabel}</span>
                  </button>
                  <span style={{ fontSize: 11.5, color: 'rgba(255,255,255,0.68)' }} className="num">
                    {model.activity.date} · {model.activity.baseCurrency}
                  </span>
                </div>
              </div>
            </div>

            <div className="room-header-right">
              <button
                id="btn-whoami-desktop"
                type="button"
                className="identity-chip"
                onClick={() => {
                  setPendingAction(null);
                  setWhoamiOpen(true);
                }}
              >
                <UserCircle2 size={14} />
                <span>
                  {identityPerson
                    ? t(lang, 'whoami', { name: identityPerson.name })
                    : t(lang, 'whoamiUnset')}
                </span>
              </button>
              <LangToggle lang={lang} onChange={onLangChange} onDark />
              <button
                id="btn-open-share"
                type="button"
                className="share-header-btn"
                disabled={isRevoked}
                onClick={() => {
                  setJustRotatedBanner(false);
                  setShareModalOpen(true);
                }}
              >
                <Share2 size={15} />
                <span>{t(lang, 'shareBtn')}</span>
              </button>
            </div>
          </div>

          <nav className="desktop-tabs" aria-label="Activity sections">
            <button
              id="tab-desktop-expenses"
              type="button"
              className={`desktop-tab-btn ${activeTab === 'expenses' ? 'active' : ''}`}
              onClick={() => setActiveTab('expenses')}
            >
              <ReceiptText size={16} />
              {t(lang, 'tabExpenses')}
            </button>
            <button
              id="tab-desktop-report"
              type="button"
              className={`desktop-tab-btn ${activeTab === 'report' ? 'active' : ''}`}
              onClick={() => setActiveTab('report')}
            >
              <BarChart3 size={16} />
              {t(lang, 'tabReport')}
            </button>
            <button
              id="tab-desktop-people"
              type="button"
              className={`desktop-tab-btn ${activeTab === 'people' ? 'active' : ''}`}
              onClick={() => setActiveTab('people')}
            >
              <Users size={16} />
              {t(lang, 'tabPeopleFx')}
            </button>
          </nav>
        </div>
      </header>

      <main className="room-main">
        <div className="container">
          {isRevoked && (
            <div className="revoked-banner" id="banner-room-revoked" role="alert">
              <div className="revoked-banner-title">
                <AlertTriangle size={20} style={{ flexShrink: 0 }} />
                <span>{t(lang, 'roomRevokedBannerTitle')}</span>
              </div>
              <p className="revoked-banner-desc">
                {t(lang, 'roomRevokedBannerDesc', {
                  by: model.activity.revokedBy || t(lang, 'deletedUnknownActor'),
                })}
              </p>
              <div>
                <button
                  id="btn-revoked-back-lobby"
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={onBackToLobby}
                >
                  {t(lang, 'roomRevokedBackBtn')}
                </button>
              </div>
            </div>
          )}

          {inApp.isInApp && !inAppDismissed && (
            <div className="warning-banner" id="room-inapp-banner">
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

          {isOfflinePending ? (
            <div className="warning-banner" id="banner-unsynced-warning" role="status">
              <div className="warning-banner-main">
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div className="warning-banner-title">{t(lang, 'pendingBannerTitle')}</div>
                  <div className="warning-banner-desc">{t(lang, 'pendingBannerDesc')}</div>
                </div>
              </div>
              <div className="warning-banner-actions">
                <button
                  id="btn-banner-retry-sync"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={onSyncNow}
                >
                  <RefreshCw size={14} />
                  {t(lang, 'retrySyncBtn')}
                </button>
                <button
                  id="btn-banner-copy-snapshot"
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleQuickCopySnapshot}
                >
                  <Copy size={14} />
                  {snapshotCopied ? t(lang, 'copied') : t(lang, 'copySnapshotQuickBtn')}
                </button>
              </div>
            </div>
          ) : syncStatus.browserOnline === false ? (
            <div className="info-banner" id="banner-offline-calm" role="status">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <WifiOff size={15} style={{ flexShrink: 0 }} />
                <span>{t(lang, 'offlineCalmBanner')}</span>
              </span>
            </div>
          ) : null}

          {isEphemeral && (
            <div className="info-banner" id="banner-ephemeral-room" role="status">
              <span>{t(lang, 'ephemeralRoomBanner')}</span>
            </div>
          )}

          {model.activity.isDemo && (
            <div className="info-banner">
              <span>{t(lang, 'demoBanner')}</span>
            </div>
          )}

          {(!model.activity.name && model.people.length === 0 && model.expenses.length === 0) ? (
            <div className="surface-card room-loading-card" id="banner-room-loading" role="status">
              <RefreshCw size={24} className="spin-icon" style={{ color: 'var(--navy-700)' }} />
              <h2>{t(lang, 'roomLoadingTitle')}</h2>
              <p>{t(lang, 'roomLoadingDesc')}</p>
              <button
                id="btn-loading-retry-sync"
                type="button"
                className="btn btn-primary btn-sm"
                onClick={onSyncNow}
              >
                <RefreshCw size={14} />
                {t(lang, 'retrySyncBtn')}
              </button>
            </div>
          ) : (
            <>
              <div className="mobile-whoami-bar">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, color: 'var(--navy-900)' }}>
                  <UserCircle2 size={16} />
                  {identityPerson
                    ? t(lang, 'whoami', { name: identityPerson.name })
                    : t(lang, 'whoamiUnset')}
                </span>
                <button
                  type="button"
                  className="btn btn-soft btn-sm"
                  onClick={() => {
                    setPendingAction(null);
                    setWhoamiOpen(true);
                  }}
                >
                  {identityPerson ? t(lang, 'edit') : t(lang, 'whoamiUnset')}
                </button>
              </div>

              {activeTab === 'expenses' && (
                <ExpensesTab
                  lang={lang}
                  report={report}
                  selectedDate={activeSelectedDate}
                  onSelectDate={setSelectedDate}
                  onAddExpense={() => runOrPromptIdentity({ type: 'addExpense' })}
                  onEditExpense={(exp) => runOrPromptIdentity({ type: 'editExpense', expense: exp })}
                  onTrashExpense={handleDeleteExpense}
                  isRevoked={isRevoked}
                  deletedExpenses={model.deletedExpenses || []}
                  people={model.people}
                  onRestoreExpense={handleRestoreExpense}
                  onPurgeExpense={handlePurgeExpense}
                  onEmptyTrash={handleEmptyTrash}
                />
              )}

              {activeTab === 'report' && (
                <ReportTab
                  lang={lang}
                  doc={doc}
                  model={model}
                  report={report}
                  roomId={roomId}
                  secretKey={secretKey}
                  isRevoked={isRevoked}
                  onChangeMode={(mode) => updateActivityMeta(doc, { settlementMode: mode }, actorName)}
                  onChangeCoordinator={(id) => updateActivityMeta(doc, { coordinatorPersonId: id }, actorName)}
                  onToggleTransferSettled={(key, paid, detail) =>
                    toggleTransferSettled(doc, key, paid, actorName, detail)
                  }
                />
              )}

              {activeTab === 'people' && (
                <PeopleFxTab
                  lang={lang}
                  model={model}
                  isRevoked={isRevoked}
                  onAddPerson={(name) => addOrUpdatePerson(doc, { name }, actorName)}
                  onUpdatePerson={(person) => addOrUpdatePerson(doc, person, actorName)}
                  onRemovePerson={(personId) => removePerson(doc, personId, actorName)}
                  onSetProxy={(covered, proxy) => setProxyRule(doc, covered, proxy, actorName)}
                  onRemoveProxy={(covered) => removeProxyRule(doc, covered, actorName)}
                  onSetProxyGroup={(payerId, coveredIds) => setProxyGroup(doc, payerId, coveredIds, actorName)}
                  onRemoveProxyGroup={(payerId) => removeProxyGroup(doc, payerId, actorName)}
                  onTransferProxyPayer={(oldPayerId, newPayerId) =>
                    transferProxyGroupPayer(doc, oldPayerId, newPayerId, actorName)
                  }
                  onSaveGroup={(grp) => addOrUpdateGroup(doc, grp, actorName)}
                  onRemoveGroup={(groupId) => removeGroup(doc, groupId, actorName)}
                  onSetFxRate={(code, rate) => setFxRate(doc, code, rate, actorName)}
                  onBatchSetFxRates={(rates) => setMultipleFxRates(doc, rates, actorName)}
                  onChangeBaseCurrency={(base) => updateActivityMeta(doc, { baseCurrency: base }, actorName)}
                />
              )}
            </>
          )}
        </div>
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="mobile-bottom-nav" aria-label="Mobile navigation">
        <button
          id="tab-mobile-expenses"
          type="button"
          className={`mobile-tab-btn ${activeTab === 'expenses' ? 'active' : ''}`}
          onClick={() => setActiveTab('expenses')}
        >
          <ReceiptText size={20} />
          <span>{t(lang, 'tabExpenses')}</span>
        </button>
        <button
          id="tab-mobile-report"
          type="button"
          className={`mobile-tab-btn ${activeTab === 'report' ? 'active' : ''}`}
          onClick={() => setActiveTab('report')}
        >
          <BarChart3 size={20} />
          <span>{t(lang, 'tabReport')}</span>
        </button>
        <button
          id="tab-mobile-people"
          type="button"
          className={`mobile-tab-btn ${activeTab === 'people' ? 'active' : ''}`}
          onClick={() => setActiveTab('people')}
        >
          <Users size={20} />
          <span>{t(lang, 'tabPeopleFx')}</span>
        </button>
      </nav>

      {/* Expense Add/Edit Modal */}
      {expenseModalOpen && (
        <ExpenseModal
          lang={lang}
          model={model}
          editingExpense={editingExpense}
          defaultPayerId={identityId}
          onSave={handleSaveExpense}
          onDelete={editingExpense ? handleDeleteExpense : null}
          onClose={() => {
            setExpenseModalOpen(false);
            setEditingExpense(null);
          }}
        />
      )}

      {/* Share Modal */}
      {shareModalOpen && (
        <ShareModal
          lang={lang}
          roomId={roomId}
          secretKey={secretKey}
          doc={doc}
          activityName={model.activity.name}
          isRevoked={isRevoked}
          justRotated={justRotatedBanner}
          onRotateKey={onRotateRoomKey ? async () => {
            setShareModalOpen(false);
            await onRotateRoomKey(actorName);
          } : undefined}
          onOpenSecurityGuide={onOpenSecurityGuide}
          onClose={() => {
            setShareModalOpen(false);
            setJustRotatedBanner(false);
          }}
        />
      )}

      {/* Sync Status Health Modal */}
      {syncModalOpen && (
        <SyncStatusModal
          lang={lang}
          syncStatus={syncStatus}
          onSyncNow={onSyncNow}
          onCopySnapshot={handleQuickCopySnapshot}
          onOpenSecurityGuide={onOpenSecurityGuide}
          snapshotCopied={snapshotCopied}
          onClose={() => setSyncModalOpen(false)}
        />
      )}

      {/* Who Am I Picker Modal */}
      {whoamiOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) dismissWhoami();
          }}
        >
          <div className="modal-panel" id="whoami-modal">
            <div className="modal-header">
              <h2>{t(lang, 'whoamiTitle')}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={dismissWhoami}
                aria-label={t(lang, 'close')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-600)' }}>
                {pendingAction ? t(lang, 'whoamiActionPrompt') : t(lang, 'whoamiDesc')}
              </p>
              <div className="chip-group">
                {model.people.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    className={`choice-chip ${identityId === person.id ? 'selected' : ''}`}
                    onClick={() => completeWhoami(person.id)}
                  >
                    {person.name}
                  </button>
                ))}
              </div>
              <form className="inline-add-form" onSubmit={handleAddSelf} style={{ marginTop: 8, marginBottom: 0 }}>
                <input
                  className="input input-sm"
                  value={newSelfName}
                  onChange={(e) => setNewSelfName(e.target.value)}
                  placeholder={t(lang, 'whoamiAddNew')}
                />
                <button type="submit" className="btn btn-primary btn-sm">
                  <Plus size={15} /> {t(lang, 'addMemberBtn')}
                </button>
              </form>
              <p className="whoami-device-note">{t(lang, 'whoamiDeviceOnlyNote')}</p>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={dismissWhoami}>
                {t(lang, 'whoamiSkip')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Activity Meta Modal */}
      {metaEditOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMetaEditOpen(false);
          }}
        >
          <form className="modal-panel" onSubmit={handleSaveMeta}>
            <div className="modal-header">
              <h2>{t(lang, 'editActivityMeta')}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setMetaEditOpen(false)}
                aria-label={t(lang, 'close')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field">
                <label htmlFor="meta-name">{t(lang, 'activityNameLabel')}</label>
                <input
                  id="meta-name"
                  className="input"
                  value={metaNameDraft}
                  onChange={(e) => setMetaNameDraft(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="meta-date">{t(lang, 'activityDateLabel')}</label>
                <input
                  id="meta-date"
                  type="date"
                  className="input"
                  value={metaDateDraft}
                  onChange={(e) => setMetaDateDraft(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary" onClick={() => setMetaEditOpen(false)}>
                {t(lang, 'cancel')}
              </button>
              <button type="submit" className="btn btn-primary">
                {t(lang, 'saveMeta')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Undo Toast */}
      {toast && (
        <div className="toast-container" role="status" aria-live="polite">
          <span>{toast.text}</span>
          {toast.undoExpense && (
            <button type="button" className="toast-undo-btn" onClick={handleUndoDelete}>
              {t(lang, 'undo')}
            </button>
          )}
        </div>
      )}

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
