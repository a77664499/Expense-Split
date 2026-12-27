import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  BarChart3,
  ReceiptText,
  Users,
  Share2,
  UserCircle2,
  Plus,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { buildActivityReport } from '../core/calculator.js';
import {
  addOrUpdateExpense,
  addOrUpdatePerson,
  emptyTrash,
  purgeExpense,
  removeExpense,
  removePerson,
  removeProxyRule,
  restoreExpense,
  setFxRate,
  setMultipleFxRates,
  setProxyRule,
  toggleTransferSettled,
  updateActivityMeta,
} from '../sync/docModel.js';
import LangToggle from './LangToggle.jsx';
import ExpensesTab from './ExpensesTab.jsx';
import ExpenseModal from './ExpenseModal.jsx';
import ReportTab from './ReportTab.jsx';
import PeopleFxTab from './PeopleFxTab.jsx';
import ShareModal from './ShareModal.jsx';

export default function ActivityRoom({
  lang,
  onLangChange,
  roomId,
  secretKey,
  doc,
  model,
  syncStatus,
  identityId,
  onSelectIdentity,
  onSyncNow,
  onBackToLobby,
}) {
  const [activeTab, setActiveTab] = useState('expenses');
  const [selectedDate, setSelectedDate] = useState('');
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [whoamiOpen, setWhoamiOpen] = useState(false);
  const [newSelfName, setNewSelfName] = useState('');
  const [metaEditOpen, setMetaEditOpen] = useState(false);
  const [metaNameDraft, setMetaNameDraft] = useState('');
  const [metaDateDraft, setMetaDateDraft] = useState('');
  const [toast, setToast] = useState(null);

  const identityPerson = useMemo(
    () => model.people.find((p) => p.id === identityId) || null,
    [model.people, identityId],
  );
  const actorName = identityPerson?.name || '';

  const report = useMemo(() => {
    try {
      return buildActivityReport(model, {
        expenseDate: selectedDate,
        settlementMode: model.activity.settlementMode,
      });
    } catch {
      return buildActivityReport(
        { ...model, expenses: [], proxyRules: [] },
        { expenseDate: '', settlementMode: model.activity.settlementMode },
      );
    }
  }, [model, selectedDate]);

  const showToast = (text, undoExpense = null, durationMs = 6000) => {
    if (toast?.timer) clearTimeout(toast.timer);
    const timer = setTimeout(() => setToast(null), durationMs);
    setToast({ text, undoExpense, timer });
  };

  const handleSaveExpense = (payload) => {
    addOrUpdateExpense(doc, payload, actorName);
    setExpenseModalOpen(false);
    setEditingExpense(null);
  };

  const handleDeleteExpense = (expense) => {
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
    const id = addOrUpdatePerson(doc, { name: clean }, clean);
    onSelectIdentity(id);
    setNewSelfName('');
    setWhoamiOpen(false);
  };

  const handleOpenMetaEdit = () => {
    setMetaNameDraft(model.activity.name);
    setMetaDateDraft(model.activity.date);
    setMetaEditOpen(true);
  };

  const handleSaveMeta = (e) => {
    e.preventDefault();
    if (!metaNameDraft.trim()) return;
    updateActivityMeta(doc, { name: metaNameDraft.trim(), date: metaDateDraft }, actorName);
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
                onClick={onBackToLobby}
                aria-label={t(lang, 'backToLobby')}
                title={t(lang, 'backToLobby')}
              >
                <ChevronLeft size={20} />
              </button>
              <div className="room-title-block">
                <h1
                  className="room-title"
                  style={{ cursor: 'pointer' }}
                  onClick={handleOpenMetaEdit}
                  title={t(lang, 'editActivityMeta')}
                >
                  {model.activity.name || t(lang, 'appName')}
                </h1>
                <div className="room-subtitle-row">
                  <button
                    id="btn-sync-status"
                    type="button"
                    className={`sync-pill ${syncClass}`}
                    onClick={onSyncNow}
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
                onClick={() => setWhoamiOpen(true)}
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
                onClick={() => setShareModalOpen(true)}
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
          {model.activity.isDemo && (
            <div className="info-banner">
              <span>{t(lang, 'demoBanner')}</span>
            </div>
          )}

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
              onClick={() => setWhoamiOpen(true)}
            >
              {identityPerson ? t(lang, 'edit') : t(lang, 'whoamiUnset')}
            </button>
          </div>

          {activeTab === 'expenses' && (
            <ExpensesTab
              lang={lang}
              report={report}
              selectedDate={selectedDate}
              onSelectDate={setSelectedDate}
              onAddExpense={() => {
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              onEditExpense={(exp) => {
                setEditingExpense(exp);
                setExpenseModalOpen(true);
              }}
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
              onChangeMode={(mode) => updateActivityMeta(doc, { settlementMode: mode }, actorName)}
              onChangeCoordinator={(id) => updateActivityMeta(doc, { coordinatorPersonId: id }, actorName)}
              onToggleTransferSettled={(key, paid) => toggleTransferSettled(doc, key, paid, actorName)}
            />
          )}

          {activeTab === 'people' && (
            <PeopleFxTab
              lang={lang}
              model={model}
              onAddPerson={(name) => addOrUpdatePerson(doc, { name }, actorName)}
              onUpdatePerson={(person) => addOrUpdatePerson(doc, person, actorName)}
              onRemovePerson={(personId) => removePerson(doc, personId, actorName)}
              onSetProxy={(covered, proxy) => setProxyRule(doc, covered, proxy, actorName)}
              onRemoveProxy={(covered) => removeProxyRule(doc, covered, actorName)}
              onSetFxRate={(code, rate) => setFxRate(doc, code, rate, actorName)}
              onBatchSetFxRates={(rates) => setMultipleFxRates(doc, rates, actorName)}
              onChangeBaseCurrency={(base) => updateActivityMeta(doc, { baseCurrency: base }, actorName)}
            />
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
          onClose={() => setShareModalOpen(false)}
        />
      )}

      {/* Who Am I Picker Modal */}
      {whoamiOpen && (
        <div
          className="modal-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setWhoamiOpen(false);
          }}
        >
          <div className="modal-panel">
            <div className="modal-header">
              <h2>{t(lang, 'whoamiTitle')}</h2>
              <button
                type="button"
                className="modal-close-btn"
                onClick={() => setWhoamiOpen(false)}
                aria-label={t(lang, 'close')}
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body">
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-600)' }}>
                {t(lang, 'whoamiDesc')}
              </p>
              <div className="chip-group">
                {model.people.map((person) => (
                  <button
                    key={person.id}
                    type="button"
                    className={`choice-chip ${identityId === person.id ? 'selected' : ''}`}
                    onClick={() => {
                      onSelectIdentity(person.id);
                      setWhoamiOpen(false);
                    }}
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
            </div>
            <div className="modal-footer" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setWhoamiOpen(false)}>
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
    </div>
  );
}
