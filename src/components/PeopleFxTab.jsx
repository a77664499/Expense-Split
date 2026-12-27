import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Baby,
  Check,
  ChevronDown,
  ChevronUp,
  Home,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import {
  CURRENCY_LIST,
  fetchLiveRates,
  getCurrencyMeta,
  getDefaultRatesForBase,
} from '../core/currencies.js';
import { validateProxyRules } from '../core/calculator.js';
import { buildQuickSelectGroups } from '../core/groups.js';
import { formatLocalDateTime, normalizeSafeHttpUrl } from '../core/utils.js';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

function MemberRow({ person, people, lang, isRevoked = false, onUpdatePerson, onTryRemoveMember, onMemberError, onRequestConfirm }) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(person.name || '');

  const [fpsDraft, setFpsDraft] = useState(person.fpsId || '');
  const [fpsFocused, setFpsFocused] = useState(false);
  const [fpsDirty, setFpsDirty] = useState(false);
  const [fpsPending, setFpsPending] = useState(false);

  const [paymeDraft, setPaymeDraft] = useState(person.paymeUrl || '');
  const [paymeFocused, setPaymeFocused] = useState(false);
  const [paymeDirty, setPaymeDirty] = useState(false);
  const [paymePending, setPaymePending] = useState(false);

  useEffect(() => {
    if (!editingName) {
      setNameDraft(person.name || '');
    }
  }, [person.name, editingName]);

  useEffect(() => {
    if (!fpsFocused && !fpsPending) {
      setFpsDraft(person.fpsId || '');
      setFpsDirty(false);
    }
  }, [person.fpsId, fpsFocused, fpsPending]);

  useEffect(() => {
    if (!paymeFocused && !paymePending) {
      setPaymeDraft(person.paymeUrl || '');
      setPaymeDirty(false);
    }
  }, [person.paymeUrl, paymeFocused, paymePending]);

  const commitRename = () => {
    const clean = nameDraft.trim();
    if (!clean) {
      onMemberError(t(lang, 'memberEmptyError'));
      return;
    }
    if (people.some((p) => p.id !== person.id && p.name.trim().toLowerCase() === clean.toLowerCase())) {
      onMemberError(t(lang, 'memberDupError'));
      return;
    }
    onMemberError('');
    if (clean === person.name) {
      setEditingName(false);
      return;
    }
    onUpdatePerson({ ...person, name: clean });
    setEditingName(false);
  };

  const cancelRename = () => {
    setNameDraft(person.name || '');
    onMemberError('');
    setEditingName(false);
  };

  const handleFpsBlur = () => {
    setFpsFocused(false);
    if (!fpsDirty || isRevoked) return;
    const clean = fpsDraft.trim();
    setFpsDirty(false);
    const oldVal = person.fpsId || '';
    if (clean === oldVal) return;

    setFpsPending(true);
    onRequestConfirm({
      tone: 'danger',
      title: t(lang, 'confirmPaymentChangeTitle'),
      summaryLines: [
        { label: t(lang, 'colPerson'), value: person.name },
        {
          label: 'FPS',
          value: `${oldVal || t(lang, 'paymentEmptyValue')} → ${clean || t(lang, 'paymentEmptyValue')}`,
        },
      ],
      warnings: [
        t(lang, 'warnPaymentTamper'),
        t(lang, 'warnVerifyPaymentDirect'),
        t(lang, 'warnUnverifiedIdentity'),
      ],
      confirmLabel: t(lang, 'confirmSave'),
      onConfirm: () => {
        setFpsPending(false);
        onUpdatePerson({ ...person, fpsId: clean });
      },
      onCancel: () => {
        setFpsPending(false);
        setFpsDraft(oldVal);
      },
    });
  };

  const handlePaymeBlur = () => {
    setPaymeFocused(false);
    if (!paymeDirty || isRevoked) return;
    const trimmed = paymeDraft.trim();
    setPaymeDirty(false);
    const oldVal = person.paymeUrl || '';
    if (!trimmed) {
      onMemberError('');
      if (oldVal === '') return;
      setPaymePending(true);
      onRequestConfirm({
        tone: 'danger',
        title: t(lang, 'confirmPaymentChangeTitle'),
        summaryLines: [
          { label: t(lang, 'colPerson'), value: person.name },
          { label: 'PayMe', value: `${oldVal} → ${t(lang, 'paymentEmptyValue')}` },
        ],
        warnings: [
          t(lang, 'warnPaymentTamper'),
          t(lang, 'warnVerifyPaymentDirect'),
          t(lang, 'warnUnverifiedIdentity'),
        ],
        confirmLabel: t(lang, 'confirmSave'),
        onConfirm: () => {
          setPaymePending(false);
          onUpdatePerson({ ...person, paymeUrl: '' });
        },
        onCancel: () => {
          setPaymePending(false);
          setPaymeDraft(oldVal);
        },
      });
      return;
    }
    const normalized = normalizeSafeHttpUrl(trimmed);
    if (!normalized) {
      onMemberError(t(lang, 'paymeInvalidError'));
      setPaymeDraft(oldVal);
      return;
    }
    onMemberError('');
    setPaymeDraft(normalized);
    if (normalized === oldVal) return;

    setPaymePending(true);
    onRequestConfirm({
      tone: 'danger',
      title: t(lang, 'confirmPaymentChangeTitle'),
      summaryLines: [
        { label: t(lang, 'colPerson'), value: person.name },
        {
          label: 'PayMe',
          value: `${oldVal || t(lang, 'paymentEmptyValue')} → ${normalized}`,
        },
      ],
      warnings: [
        t(lang, 'warnPaymentTamper'),
        t(lang, 'warnVerifyPaymentDirect'),
        t(lang, 'warnUnverifiedIdentity'),
      ],
      confirmLabel: t(lang, 'confirmSave'),
      onConfirm: () => {
        setPaymePending(false);
        onUpdatePerson({ ...person, paymeUrl: normalized });
      },
      onCancel: () => {
        setPaymePending(false);
        setPaymeDraft(oldVal);
      },
    });
  };

  return (
    <div className="member-row">
      <div className="member-name-cell">
        <span className="avatar-dot">
          {person.name.slice(0, 2).toUpperCase()}
        </span>
        {editingName ? (
          <div className="member-rename-inline">
            <input
              id={`input-rename-member-${person.id}`}
              className="input input-sm member-rename-input"
              value={nameDraft}
              autoFocus
              aria-label={t(lang, 'renameMemberBtn')}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitRename();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  cancelRename();
                }
              }}
            />
            <button
              id={`btn-save-rename-${person.id}`}
              type="button"
              className="btn btn-primary btn-icon member-rename-action"
              onClick={commitRename}
              aria-label={t(lang, 'saveMeta')}
              title={t(lang, 'saveMeta')}
            >
              <Check size={14} />
            </button>
            <button
              id={`btn-cancel-rename-${person.id}`}
              type="button"
              className="btn btn-ghost btn-icon member-rename-action"
              onClick={cancelRename}
              aria-label={t(lang, 'cancel')}
              title={t(lang, 'cancel')}
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <>
            <span className="member-name-text">{person.name}</span>
            <button
              id={`btn-rename-member-${person.id}`}
              type="button"
              className="btn btn-ghost btn-icon member-rename-btn"
              disabled={isRevoked}
              onClick={() => {
                setNameDraft(person.name || '');
                onMemberError('');
                setEditingName(true);
              }}
              aria-label={`${t(lang, 'renameMemberBtn')} ${person.name}`}
              title={t(lang, 'renameMemberBtn')}
            >
              <Pencil size={13} />
            </button>
          </>
        )}
        <button
          id={`btn-toggle-child-${person.id}`}
          type="button"
          className={`child-role-toggle ${person.isChild ? 'is-child' : ''}`}
          aria-pressed={Boolean(person.isChild)}
          disabled={isRevoked}
          title={t(lang, 'toggleChildRoleTitle')}
          onClick={() => onUpdatePerson({ ...person, isChild: !person.isChild })}
        >
          {person.isChild && <Baby size={12} />}
          <span>{person.isChild ? t(lang, 'roleChildBadge') : t(lang, 'roleAdultBadge')}</span>
        </button>
      </div>
      <input
        id={`input-fps-${person.id}`}
        className="input input-sm"
        disabled={isRevoked}
        value={fpsDraft}
        onFocus={() => setFpsFocused(true)}
        onChange={(e) => {
          setFpsDraft(e.target.value);
          setFpsDirty(true);
        }}
        onBlur={handleFpsBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setFpsDraft(person.fpsId || '');
            setFpsDirty(false);
            e.currentTarget.blur();
          }
        }}
        placeholder={t(lang, 'fpsPlaceholder')}
        aria-label={`${person.name} FPS`}
      />
      <input
        id={`input-payme-${person.id}`}
        className="input input-sm"
        disabled={isRevoked}
        value={paymeDraft}
        onFocus={() => setPaymeFocused(true)}
        onChange={(e) => {
          setPaymeDraft(e.target.value);
          setPaymeDirty(true);
        }}
        onBlur={handlePaymeBlur}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setPaymeDraft(person.paymeUrl || '');
            setPaymeDirty(false);
            onMemberError('');
            e.currentTarget.blur();
          }
        }}
        placeholder={t(lang, 'paymePlaceholder')}
        aria-label={`${person.name} PayMe`}
      />
      <button
        type="button"
        className="btn btn-ghost btn-icon"
        disabled={isRevoked}
        onClick={() => onTryRemoveMember(person)}
        aria-label={`${t(lang, 'delete')} ${person.name}`}
        title={t(lang, 'delete')}
      >
        <Trash2 size={15} style={{ color: 'var(--ink-400)' }} />
      </button>
    </div>
  );
}

function FxRateInput({ code, rate, lang, isRevoked = false, onSetFxRate, onRequestConfirm }) {
  const [draft, setDraft] = useState(rate != null ? String(rate) : '');
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!focused && !pending) {
      setDraft(rate != null ? String(rate) : '');
    }
  }, [rate, focused, pending]);

  const commitRate = () => {
    setFocused(false);
    if (isRevoked) return;
    const trimmed = draft.trim();
    const val = Number(trimmed);
    const oldStr = rate != null ? String(rate) : '';
    if (trimmed !== '' && Number.isFinite(val) && val > 0) {
      setDraft(String(val));
      if (Math.abs(val - Number(rate || 0)) > 1e-12) {
        setPending(true);
        onRequestConfirm({
          tone: 'warning',
          title: t(lang, 'confirmFxChangeTitle'),
          summaryLines: [{ label: code, value: `${oldStr || '—'} → ${val}` }],
          warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
          confirmLabel: t(lang, 'confirmSave'),
          onConfirm: () => {
            setPending(false);
            onSetFxRate(code, val);
          },
          onCancel: () => {
            setPending(false);
            setDraft(oldStr);
          },
        });
      }
    } else {
      setDraft(oldStr);
    }
  };

  return (
    <input
      id={`fx-${code}`}
      type="number"
      inputMode="decimal"
      step="any"
      min="0"
      disabled={isRevoked}
      className="input input-sm num"
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commitRate}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(rate != null ? String(rate) : '');
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export default function PeopleFxTab({
  lang,
  model,
  isRevoked = false,
  onAddPerson,
  onUpdatePerson,
  onRemovePerson,
  onSetProxy,
  onRemoveProxy,
  onSetProxyGroup,
  onRemoveProxyGroup,
  onTransferProxyPayer,
  onSaveGroup,
  onRemoveGroup,
  onSetFxRate,
  onBatchSetFxRates,
  onChangeBaseCurrency,
}) {
  const [newName, setNewName] = useState('');
  const [memberError, setMemberError] = useState('');

  const [proxyPayerId, setProxyPayerId] = useState('');
  const [selectedCoveredIds, setSelectedCoveredIds] = useState([]);
  const [proxyError, setProxyError] = useState('');
  const [switchingPayerId, setSwitchingPayerId] = useState('');
  const proxyBuilderRef = useRef(null);

  const [editingGroupId, setEditingGroupId] = useState('');
  const [groupName, setGroupName] = useState('');
  const [groupMemberIds, setGroupMemberIds] = useState([]);
  const [groupError, setGroupError] = useState('');
  const groupBuilderRef = useRef(null);

  const [fetchingFx, setFetchingFx] = useState(false);
  const [fxNotice, setFxNotice] = useState('');
  const [showAudit, setShowAudit] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);

  const requestConfirm = (cfg) => {
    setConfirmDialog(cfg);
  };

  const baseCurrency = model.activity.baseCurrency || 'HKD';
  const people = model.people || [];
  const namesMap = new Map(people.map((p) => [p.id, p.name]));

  const {
    orderMap,
    existingPayerByCovered,
    existingCoveredByPayer,
    proxyGroups,
  } = useMemo(() => {
    const order = new Map(people.map((p, idx) => [p.id, idx]));
    const byCovered = new Map();
    const byPayer = new Map();
    for (const rule of model.proxyRules || []) {
      byCovered.set(rule.coveredPersonId, rule.proxyPayerId);
      if (!byPayer.has(rule.proxyPayerId)) {
        byPayer.set(rule.proxyPayerId, []);
      }
      byPayer.get(rule.proxyPayerId).push(rule.coveredPersonId);
    }
    for (const list of byPayer.values()) {
      list.sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
    }
    const groups = [...byPayer.entries()]
      .sort(([a], [b]) => (order.get(a) ?? 999) - (order.get(b) ?? 999))
      .map(([payerId, coveredIds]) => {
        let ultimatePayerName = '';
        if (byCovered.has(payerId)) {
          const seen = new Set([payerId]);
          let curr = payerId;
          while (byCovered.has(curr)) {
            const next = byCovered.get(curr);
            if (seen.has(next)) break;
            seen.add(next);
            curr = next;
          }
          if (curr !== payerId) {
            ultimatePayerName = namesMap.get(curr) || curr;
          }
        }
        return {
          payerId,
          payerName: namesMap.get(payerId) || payerId,
          coveredIds,
          ultimatePayerName,
        };
      });
    return {
      orderMap: order,
      existingPayerByCovered: byCovered,
      existingCoveredByPayer: byPayer,
      proxyGroups: groups,
    };
  }, [people, model.proxyRules]);

  const handleAddMember = (e) => {
    e.preventDefault();
    if (isRevoked) return;
    const clean = newName.trim();
    if (!clean) return;
    if (people.some((p) => p.name.trim().toLowerCase() === clean.toLowerCase())) {
      setMemberError(t(lang, 'memberDupError'));
      return;
    }
    setMemberError('');
    onAddPerson(clean);
    setNewName('');
  };

  const handleTryRemoveMember = (person) => {
    const allExpenses = [...(model.expenses || []), ...(model.deletedExpenses || [])];
    const usedInExpense = allExpenses.some(
      (exp) => exp.payerId === person.id || (exp.participantIds || []).includes(person.id),
    );
    const usedInProxy = model.proxyRules.some(
      (rule) => rule.coveredPersonId === person.id || rule.proxyPayerId === person.id,
    );
    if (usedInExpense || usedInProxy) {
      setMemberError(t(lang, 'memberInUseError', { name: person.name }));
      return;
    }
    setMemberError('');
    requestConfirm({
      tone: 'danger',
      title: t(lang, 'confirmRemoveMemberTitle'),
      summaryLines: [{ label: t(lang, 'colPerson'), value: person.name }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmDelete'),
      onConfirm: () => onRemovePerson(person.id),
    });
  };

  const applyProxyGroup = (payerId, nextCoveredIds) => {
    if (onSetProxyGroup) {
      onSetProxyGroup(payerId, nextCoveredIds);
      return;
    }
    const prevIds = existingCoveredByPayer.get(payerId) || [];
    const nextSet = new Set(nextCoveredIds);
    prevIds.forEach((id) => {
      if (!nextSet.has(id)) onRemoveProxy(id);
    });
    nextCoveredIds.forEach((id) => onSetProxy(id, payerId));
  };

  const deleteProxyGroup = (payerId) => {
    if (onRemoveProxyGroup) {
      onRemoveProxyGroup(payerId);
      return;
    }
    (existingCoveredByPayer.get(payerId) || []).forEach((id) => onRemoveProxy(id));
  };

  const handleSelectPayer = (nextId) => {
    setProxyPayerId(nextId);
    setProxyError('');
    setSelectedCoveredIds(nextId ? [...(existingCoveredByPayer.get(nextId) || [])] : []);
  };

  const buildCandidateRules = (payerId, coveredIds) => {
    const coveredSet = new Set(coveredIds);
    const base = (model.proxyRules || []).filter(
      (r) => r.proxyPayerId !== payerId && !coveredSet.has(r.coveredPersonId),
    );
    return [
      ...base,
      ...coveredIds.map((coveredPersonId) => ({ coveredPersonId, proxyPayerId: payerId })),
    ];
  };

  const wouldCauseCycle = (candidateCoveredId) => {
    if (!proxyPayerId || candidateCoveredId === proxyPayerId) return true;
    const candidateCovered = [...new Set([...selectedCoveredIds, candidateCoveredId])];
    const candidateRules = buildCandidateRules(proxyPayerId, candidateCovered);
    try {
      validateProxyRules(people, candidateRules);
      return false;
    } catch {
      return true;
    }
  };

  const toggleCovered = (personId) => {
    setProxyError('');
    if (selectedCoveredIds.includes(personId)) {
      setSelectedCoveredIds((prev) => prev.filter((id) => id !== personId));
      return;
    }
    if (wouldCauseCycle(personId)) {
      setProxyError(t(lang, 'proxyCycleError'));
      return;
    }
    setSelectedCoveredIds((prev) => [...prev, personId]);
  };

  const handleSaveProxyGroup = () => {
    if (!proxyPayerId) return;
    const nextRules = buildCandidateRules(proxyPayerId, selectedCoveredIds);
    try {
      validateProxyRules(people, nextRules);
    } catch {
      setProxyError(t(lang, 'proxyCycleError'));
      return;
    }
    const payerName = namesMap.get(proxyPayerId) || proxyPayerId;
    const coveredNames = selectedCoveredIds.map((id) => namesMap.get(id) || id);
    const isClearing = selectedCoveredIds.length === 0;
    requestConfirm({
      tone: isClearing ? 'danger' : 'warning',
      title: isClearing ? t(lang, 'confirmProxyRemoveTitle') : t(lang, 'confirmProxyChangeTitle'),
      summaryLines: [
        { label: t(lang, 'proxyPayerLabel'), value: payerName },
        {
          label: t(lang, 'coveredPersonLabel'),
          value: coveredNames.length ? coveredNames.join(', ') : t(lang, 'paymentEmptyValue'),
        },
      ],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: isClearing ? t(lang, 'confirmDelete') : t(lang, 'confirmSave'),
      onConfirm: () => {
        setProxyError('');
        applyProxyGroup(proxyPayerId, selectedCoveredIds);
        setProxyPayerId('');
        setSelectedCoveredIds([]);
      },
    });
  };

  const handleEditGroup = (payerId) => {
    handleSelectPayer(payerId);
    proxyBuilderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleRemoveSingleCovered = (coveredId) => {
    const coveredName = namesMap.get(coveredId) || coveredId;
    requestConfirm({
      tone: 'danger',
      title: t(lang, 'confirmProxyRemoveTitle'),
      summaryLines: [{ label: t(lang, 'coveredPersonLabel'), value: coveredName }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmDelete'),
      onConfirm: () => {
        onRemoveProxy(coveredId);
        setSelectedCoveredIds((prev) => prev.filter((id) => id !== coveredId));
        setProxyError('');
      },
    });
  };

  const handleRemoveGroup = (payerId) => {
    const payerName = namesMap.get(payerId) || payerId;
    requestConfirm({
      tone: 'danger',
      title: t(lang, 'confirmProxyRemoveTitle'),
      summaryLines: [{ label: t(lang, 'proxyPayerLabel'), value: payerName }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmDelete'),
      onConfirm: () => {
        deleteProxyGroup(payerId);
        if (proxyPayerId === payerId) {
          setProxyPayerId('');
          setSelectedCoveredIds([]);
        }
        if (switchingPayerId === payerId) {
          setSwitchingPayerId('');
        }
        setProxyError('');
      },
    });
  };

  const canTransferPayer = (oldPayerId, newPayerId) => {
    if (!oldPayerId || !newPayerId || oldPayerId === newPayerId) return false;
    const oldCovered = existingCoveredByPayer.get(oldPayerId) || [];
    if (oldCovered.length === 0) return false;
    const newCovered = [...new Set([oldPayerId, ...oldCovered.filter((id) => id !== newPayerId)])];
    const newCoveredSet = new Set(newCovered);
    const candidateRules = [
      ...(model.proxyRules || []).filter(
        (r) =>
          r.proxyPayerId !== oldPayerId &&
          !newCoveredSet.has(r.coveredPersonId) &&
          r.coveredPersonId !== newPayerId,
      ),
      ...newCovered.map((coveredPersonId) => ({ coveredPersonId, proxyPayerId: newPayerId })),
    ];
    try {
      validateProxyRules(people, candidateRules);
      return true;
    } catch {
      return false;
    }
  };

  const handleTransferPayer = (oldPayerId, newPayerId, keepEditingNewPayer = false) => {
    if (!canTransferPayer(oldPayerId, newPayerId)) {
      setProxyError(t(lang, 'proxyCycleError'));
      return;
    }
    const oldName = namesMap.get(oldPayerId) || oldPayerId;
    const newName = namesMap.get(newPayerId) || newPayerId;
    requestConfirm({
      tone: 'warning',
      title: t(lang, 'confirmProxySwitchTitle'),
      summaryLines: [{ label: t(lang, 'proxyPayerLabel'), value: `${oldName} → ${newName}` }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmProceed'),
      onConfirm: () => {
        const oldCovered = existingCoveredByPayer.get(oldPayerId) || [];
        const transferredCovered = [...new Set([oldPayerId, ...oldCovered.filter((id) => id !== newPayerId)])];
        const existingNewPayerCovered = existingCoveredByPayer.get(newPayerId) || [];
        const ok = onTransferProxyPayer
          ? onTransferProxyPayer(oldPayerId, newPayerId) !== false
          : (() => {
              applyProxyGroup(oldPayerId, []);
              applyProxyGroup(newPayerId, [...new Set([...existingNewPayerCovered, ...transferredCovered])]);
              return true;
            })();
        if (!ok) {
          setProxyError(t(lang, 'proxyCycleError'));
          return;
        }
        setSwitchingPayerId('');
        setProxyError('');
        if (keepEditingNewPayer) {
          setProxyPayerId(newPayerId);
          setSelectedCoveredIds([...new Set([...existingNewPayerCovered, ...transferredCovered])]);
        } else if (proxyPayerId === oldPayerId || proxyPayerId === newPayerId) {
          setProxyPayerId('');
          setSelectedCoveredIds([]);
        }
      },
    });
  };

  const { familyGroups, customGroups } = useMemo(() => {
    const allQuick = buildQuickSelectGroups(model, lang);
    return {
      familyGroups: allQuick.filter((g) => g.kind === 'family'),
      customGroups: allQuick.filter((g) => g.kind === 'custom'),
    };
  }, [model.people, model.proxyRules, model.groups, lang]);

  const toggleGroupMember = (personId) => {
    setGroupError('');
    setGroupMemberIds((prev) =>
      prev.includes(personId) ? prev.filter((id) => id !== personId) : [...prev, personId],
    );
  };

  const resetGroupForm = () => {
    setEditingGroupId('');
    setGroupName('');
    setGroupMemberIds([]);
    setGroupError('');
  };

  const handleSaveCustomGroup = () => {
    if (isRevoked) return;
    const cleanName = groupName.trim();
    if (!cleanName || groupMemberIds.length < 2) {
      setGroupError(t(lang, 'groupMinMembersErr'));
      return;
    }
    if (onSaveGroup) {
      onSaveGroup({
        id: editingGroupId || undefined,
        name: cleanName,
        memberIds: groupMemberIds,
        linkedProxyPayerId: '',
      });
    }
    resetGroupForm();
  };

  const handleEditCustomGroup = (grp) => {
    if (isRevoked) return;
    setEditingGroupId(grp.id);
    setGroupName(grp.name);
    setGroupMemberIds([...grp.memberIds]);
    setGroupError('');
    groupBuilderRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleDeleteCustomGroup = (grpId) => {
    if (isRevoked) return;
    if (onRemoveGroup) {
      onRemoveGroup(grpId);
    }
    if (editingGroupId === grpId) {
      resetGroupForm();
    }
  };

  const performFetchLive = async () => {
    setFetchingFx(true);
    setFxNotice('');
    try {
      const { rates, date } = await fetchLiveRates(baseCurrency);
      onBatchSetFxRates(rates);
      setFxNotice(t(lang, 'ratesUpdated', { date }));
    } catch {
      setFxNotice(t(lang, 'ratesFetchFail'));
    } finally {
      setFetchingFx(false);
    }
  };

  const handleFetchLive = () => {
    requestConfirm({
      tone: 'warning',
      title: t(lang, 'confirmFetchFxTitle'),
      summaryLines: [{ label: t(lang, 'summaryCurrency'), value: baseCurrency }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmProceed'),
      onConfirm: () => {
        performFetchLive();
      },
    });
  };

  const handleResetDefaults = () => {
    requestConfirm({
      tone: 'warning',
      title: t(lang, 'confirmResetFxTitle'),
      summaryLines: [{ label: t(lang, 'summaryCurrency'), value: baseCurrency }],
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmProceed'),
      onConfirm: () => {
        onBatchSetFxRates(getDefaultRatesForBase(baseCurrency));
        setFxNotice('');
      },
    });
  };

  const usedCurrencies = new Set(
    model.expenses.map((e) => String(e.originalCurrency || baseCurrency).toUpperCase()),
  );
  const editableCurrencies = CURRENCY_LIST.filter((c) => c !== baseCurrency).sort((a, b) => {
    const aUsed = usedCurrencies.has(a) ? 0 : 1;
    const bUsed = usedCurrencies.has(b) ? 0 : 1;
    return aUsed - bUsed;
  });

  return (
    <div className="settings-grid animate-in">
      {/* Members & Payment Info */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h2>{t(lang, 'membersTitle')}</h2>
          <span className="badge badge-mint num">{people.length}</span>
        </div>
        <div className="surface-card-body">
          <div className="security-notice-banner tone-danger" id="members-payment-warning" role="alert" style={{ marginBottom: 14 }}>
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t(lang, 'membersPaymentWarning')}</span>
          </div>
          <form className="inline-add-form" onSubmit={handleAddMember}>
            <input
              id="input-new-member"
              className="input"
              disabled={isRevoked}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t(lang, 'addMemberPlaceholder')}
            />
            <button id="btn-add-member" type="submit" className="btn btn-primary" disabled={isRevoked}>
              <Plus size={16} />
              {t(lang, 'addMemberBtn')}
            </button>
          </form>
          {memberError && (
            <div className="error-box" style={{ marginBottom: 12 }}>
              {memberError}
            </div>
          )}

          <div>
            {people.map((person) => (
              <MemberRow
                key={person.id}
                person={person}
                people={people}
                lang={lang}
                isRevoked={isRevoked}
                onUpdatePerson={onUpdatePerson}
                onTryRemoveMember={handleTryRemoveMember}
                onMemberError={setMemberError}
                onRequestConfirm={requestConfirm}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Proxy Payments */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h2>{t(lang, 'proxyTitle')}</h2>
          <span className="badge badge-ice num">{model.proxyRules.length}</span>
        </div>
        <div className="surface-card-body">
          <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--ink-600)' }}>
            {t(lang, 'proxyDesc')}
          </p>
          <div className="proxy-auto-tip">
            <Home size={14} style={{ flexShrink: 0 }} />
            <span>{t(lang, 'proxyAutoGroupTip')}</span>
          </div>

          {(() => {
            const existingForPayer = proxyPayerId ? (existingCoveredByPayer.get(proxyPayerId) || []) : [];
            const sortedSelectedIds = [...selectedCoveredIds].sort(
              (a, b) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999),
            );
            const selectedNames = sortedSelectedIds.map((id) => namesMap.get(id) || id);
            const reassignedNames = sortedSelectedIds
              .filter((id) => {
                const prev = existingPayerByCovered.get(id);
                return prev && prev !== proxyPayerId;
              })
              .map((id) => namesMap.get(id) || id);
            const payerName = proxyPayerId ? (namesMap.get(proxyPayerId) || proxyPayerId) : '';
            const otherMembers = people.filter((p) => p.id !== proxyPayerId);
            const isEditingExisting = existingForPayer.length > 0;
            const isClearingExisting = Boolean(proxyPayerId) && selectedCoveredIds.length === 0 && isEditingExisting;

            return (
              <div className="proxy-builder" ref={proxyBuilderRef}>
                <div className="field">
                  <label htmlFor="proxy-payer">{t(lang, 'proxyPayerStepLabel')}</label>
                  <select
                    id="proxy-payer"
                    className="select"
                    value={proxyPayerId}
                    onChange={(e) => handleSelectPayer(e.target.value)}
                  >
                    <option value="">{t(lang, 'proxyPayerPlaceholder')}</option>
                    {people.map((p) => {
                      const count = existingCoveredByPayer.get(p.id)?.length || 0;
                      const coveredByOwnerId = existingPayerByCovered.get(p.id);
                      const ownerName = coveredByOwnerId ? (namesMap.get(coveredByOwnerId) || coveredByOwnerId) : '';
                      return (
                        <option key={p.id} value={p.id}>
                          {count > 0
                            ? t(lang, 'proxyPayerOptionWithCount', { name: p.name, n: count })
                            : coveredByOwnerId
                              ? t(lang, 'proxyPayerOptionCoveredBy', { name: p.name, payer: ownerName })
                              : p.name}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {proxyPayerId && existingPayerByCovered.has(proxyPayerId) && (() => {
                  const currentOwnerId = existingPayerByCovered.get(proxyPayerId);
                  const ownerName = namesMap.get(currentOwnerId) || currentOwnerId;
                  const otherGroupIds = [
                    currentOwnerId,
                    ...(existingCoveredByPayer.get(currentOwnerId) || []).filter((id) => id !== proxyPayerId),
                  ].sort((a, b) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999));
                  const otherGroupNames = otherGroupIds.map((id) => namesMap.get(id) || id);
                  const canSwap = canTransferPayer(currentOwnerId, proxyPayerId);
                  if (!canSwap) return null;
                  return (
                    <div className="proxy-swap-banner" id="proxy-swap-banner">
                      <span className="proxy-swap-banner-text">
                        {t(lang, 'proxySwapBannerText', { name: payerName, payer: ownerName })}
                      </span>
                      <button
                        id="btn-quick-swap-payer"
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => handleTransferPayer(currentOwnerId, proxyPayerId, true)}
                      >
                        <ArrowLeftRight size={14} />
                        {t(lang, 'proxySwapBannerBtn', {
                          name: payerName,
                          others: otherGroupNames.join(lang === 'zh-HK' ? '、' : ', '),
                        })}
                      </button>
                    </div>
                  );
                })()}

                <div className="field">
                  <span className="field-label">{t(lang, 'proxyCoveredStepLabel')}</span>
                  {people.length < 2 ? (
                    <p className="proxy-empty-hint">{t(lang, 'proxyNoOtherMembers')}</p>
                  ) : !proxyPayerId ? (
                    <p className="proxy-empty-hint">{t(lang, 'proxySelectPayerFirst')}</p>
                  ) : (
                    <div className="chip-group" role="group" aria-label={t(lang, 'proxyCoveredStepLabel')}>
                      {otherMembers.map((p) => {
                        const isSelected = selectedCoveredIds.includes(p.id);
                        const currentOtherPayerId = existingPayerByCovered.get(p.id);
                        const coveredByOther = Boolean(currentOtherPayerId && currentOtherPayerId !== proxyPayerId);
                        const blockedCycle = !isSelected && wouldCauseCycle(p.id);

                        return (
                          <button
                            key={p.id}
                            id={`proxy-chip-${p.id}`}
                            type="button"
                            className={`choice-chip ${isSelected ? 'selected' : ''} ${blockedCycle ? 'proxy-chip-disabled' : ''}`}
                            disabled={blockedCycle}
                            aria-pressed={isSelected}
                            onClick={() => toggleCovered(p.id)}
                          >
                            {isSelected && <Check size={14} />}
                            <span>{p.name}</span>
                            {blockedCycle && (
                              <span className="proxy-chip-sub">({t(lang, 'proxyCycleTag')})</span>
                            )}
                            {!blockedCycle && coveredByOther && (
                              <span className="proxy-chip-sub">
                                ({t(lang, 'proxyCurrentOtherTag', {
                                  name: namesMap.get(currentOtherPayerId) || currentOtherPayerId,
                                })})
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {proxyPayerId && selectedCoveredIds.length > 0 && (
                  <div className="preview-box proxy-preview-box" id="proxy-preview-box">
                    <span>
                      {t(lang, 'proxyPreviewText', {
                        payer: payerName,
                        covered: selectedNames.join(lang === 'zh-HK' ? '、' : ', '),
                        n: selectedCoveredIds.length,
                      })}
                    </span>
                  </div>
                )}

                {proxyPayerId && reassignedNames.length > 0 && (
                  <p className="proxy-reassign-note">
                    {t(lang, 'proxyReassignHint', {
                      names: reassignedNames.join(lang === 'zh-HK' ? '、' : ', '),
                      payer: payerName,
                    })}
                  </p>
                )}

                {proxyError && (
                  <div className="error-box">
                    {proxyError}
                  </div>
                )}

                {proxyPayerId && (
                  <div className="proxy-builder-actions">
                    <button
                      id="btn-save-proxy-group"
                      type="button"
                      className={`btn ${isClearingExisting ? 'btn-danger' : 'btn-primary'}`}
                      disabled={selectedCoveredIds.length === 0 && !isEditingExisting}
                      onClick={handleSaveProxyGroup}
                    >
                      {isClearingExisting ? <Trash2 size={15} /> : <Check size={16} />}
                      {isClearingExisting
                        ? t(lang, 'proxyClearGroupBtn', { payer: payerName })
                        : isEditingExisting
                          ? t(lang, 'proxyUpdateGroupBtn', { n: selectedCoveredIds.length })
                          : t(lang, 'proxySaveGroupBtn', { n: selectedCoveredIds.length })}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleSelectPayer('')}
                    >
                      {t(lang, 'cancel')}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {proxyGroups.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-400)' }}>
              {t(lang, 'noProxies')}
            </p>
          ) : (
            <div>
              <div className="proxy-groups-heading">{t(lang, 'proxyActiveGroupsTitle')}</div>
              <div className="proxy-group-list">
                {proxyGroups.map((group) => {
                  const isSwitching = switchingPayerId === group.payerId;
                  const eligibleInsideIds = group.coveredIds.filter((cid) => canTransferPayer(group.payerId, cid));
                  const groupMemberSet = new Set([group.payerId, ...group.coveredIds]);
                  const eligibleOutsidePeople = people.filter(
                    (p) =>
                      !groupMemberSet.has(p.id) &&
                      !existingPayerByCovered.has(p.id) &&
                      canTransferPayer(group.payerId, p.id),
                  );
                  return (
                    <div
                      key={group.payerId}
                      className={`proxy-group-card ${proxyPayerId === group.payerId ? 'editing' : ''}`}
                      data-proxy-payer={group.payerName}
                    >
                      <div className="proxy-group-header">
                        <div className="proxy-group-payer">
                          <span className="avatar-dot">
                            {group.payerName.slice(0, 2).toUpperCase()}
                          </span>
                          <div style={{ minWidth: 0 }}>
                            <div className="proxy-group-payer-name">{group.payerName}</div>
                            <div className="proxy-group-sub">
                              <span>{t(lang, 'proxyGroupPaysFor')}</span>
                              <span className="badge badge-navy num">
                                {t(lang, 'proxyGroupCount', { n: group.coveredIds.length })}
                              </span>
                              {group.ultimatePayerName && (
                                <span className="badge badge-ice badge-wrap">
                                  {t(lang, 'proxyChainNote', { name: group.ultimatePayerName })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="proxy-group-actions">
                          <button
                            id={`btn-switch-payer-${group.payerId}`}
                            type="button"
                            className={`btn btn-sm ${isSwitching ? 'btn-primary' : 'btn-soft'}`}
                            onClick={() => setSwitchingPayerId((prev) => (prev === group.payerId ? '' : group.payerId))}
                          >
                            <ArrowLeftRight size={13} />
                            {t(lang, 'proxySwitchPayerBtn')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleEditGroup(group.payerId)}
                          >
                            {t(lang, 'proxyEditGroupBtn')}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            onClick={() => handleRemoveGroup(group.payerId)}
                            aria-label={t(lang, 'proxyRemoveGroupLabel', { payer: group.payerName })}
                            title={t(lang, 'proxyRemoveGroupLabel', { payer: group.payerName })}
                          >
                            <Trash2 size={15} style={{ color: 'var(--danger-600)' }} />
                          </button>
                        </div>
                      </div>

                      {isSwitching && (
                        <div className="proxy-switch-panel" id={`proxy-switch-panel-${group.payerId}`}>
                          <div className="proxy-switch-prompt">{t(lang, 'proxySwitchPayerPrompt')}</div>
                          {eligibleInsideIds.length > 0 && (
                            <div className="chip-group">
                              {eligibleInsideIds.map((cid) => (
                                <button
                                  key={cid}
                                  id={`btn-switch-to-${cid}`}
                                  type="button"
                                  className="choice-chip"
                                  onClick={() => handleTransferPayer(group.payerId, cid, false)}
                                >
                                  <ArrowLeftRight size={13} />
                                  <span>{namesMap.get(cid) || cid}</span>
                                </button>
                              ))}
                            </div>
                          )}
                          <div className="proxy-switch-other-row">
                            {eligibleOutsidePeople.length > 0 && (
                              <select
                                className="select input-sm"
                                defaultValue=""
                                aria-label={t(lang, 'proxySwitchToOtherLabel')}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  if (nextId) handleTransferPayer(group.payerId, nextId, false);
                                }}
                              >
                                <option value="">{t(lang, 'proxySwitchToOtherLabel')}</option>
                                {eligibleOutsidePeople.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name}
                                  </option>
                                ))}
                              </select>
                            )}
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() => setSwitchingPayerId('')}
                            >
                              {t(lang, 'cancel')}
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="proxy-covered-chips">
                        {group.coveredIds.map((coveredId) => {
                          const coveredName = namesMap.get(coveredId) || coveredId;
                          return (
                            <span key={coveredId} className="proxy-covered-pill">
                              <span>{coveredName}</span>
                              <button
                                type="button"
                                className="proxy-covered-remove"
                                onClick={() => handleRemoveSingleCovered(coveredId)}
                                aria-label={t(lang, 'proxyRemovePersonLabel', { name: coveredName })}
                                title={t(lang, 'proxyRemovePersonLabel', { name: coveredName })}
                              >
                                <X size={13} />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Quick-Select Groups */}
      <div className="surface-card" id="card-custom-groups">
        <div className="surface-card-header">
          <h2>{t(lang, 'customGroupsTitle')}</h2>
          <span className="badge badge-ice num">{familyGroups.length + customGroups.length}</span>
        </div>
        <div className="surface-card-body">
          <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--ink-600)' }}>
            {t(lang, 'customGroupsDesc')}
          </p>

          {familyGroups.length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div className="proxy-groups-heading">{t(lang, 'autoFamilyGroupsHeading')}</div>
              <div className="auto-family-chips">
                {familyGroups.map((fg) => (
                  <span key={fg.id} className="auto-family-pill" data-auto-family={fg.name}>
                    <Home size={13} />
                    <span>{fg.name}</span>
                    <span className="badge badge-navy num">{fg.memberIds.length}</span>
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="proxy-builder" ref={groupBuilderRef}>
            <div className="field">
              <label htmlFor="group-name-input">{t(lang, 'groupNameLabel')}</label>
              <input
                id="group-name-input"
                className="input"
                value={groupName}
                onChange={(e) => {
                  setGroupName(e.target.value);
                  if (groupError) setGroupError('');
                }}
                placeholder={t(lang, 'groupNamePlaceholder')}
              />
            </div>

            <div className="field">
              <span className="field-label">{t(lang, 'groupMembersLabel')}</span>
              {people.length < 2 ? (
                <p className="proxy-empty-hint">{t(lang, 'proxyNoOtherMembers')}</p>
              ) : (
                <div className="chip-group" role="group" aria-label={t(lang, 'groupMembersLabel')}>
                  {people.map((p) => {
                    const selected = groupMemberIds.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        id={`custom-group-member-${p.id}`}
                        type="button"
                        className={`choice-chip ${selected ? 'selected' : ''}`}
                        aria-pressed={selected}
                        onClick={() => toggleGroupMember(p.id)}
                      >
                        {selected && <Check size={14} />}
                        <span>{p.name}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {groupError && <div className="error-box">{groupError}</div>}

            <div className="proxy-builder-actions">
              <button
                id="btn-save-custom-group"
                type="button"
                className="btn btn-primary"
                onClick={handleSaveCustomGroup}
              >
                {editingGroupId ? <Check size={16} /> : <Plus size={16} />}
                {editingGroupId ? t(lang, 'updateGroupBtn') : t(lang, 'saveGroupBtn')}
              </button>
              {editingGroupId && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={resetGroupForm}>
                  {t(lang, 'cancel')}
                </button>
              )}
            </div>
          </div>

          {customGroups.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-400)' }}>
              {t(lang, 'noCustomGroups')}
            </p>
          ) : (
            <div>
              <div className="proxy-groups-heading">{t(lang, 'customGroupsHeading')}</div>
              <div className="proxy-group-list">
                {customGroups.map((grp) => (
                  <div
                    key={grp.id}
                    className={`custom-group-card ${editingGroupId === grp.id ? 'editing' : ''}`}
                    data-custom-group={grp.name}
                  >
                    <div className="proxy-group-header">
                      <div className="proxy-group-payer">
                        <span className="avatar-dot">
                          <Users size={15} />
                        </span>
                        <div style={{ minWidth: 0 }}>
                          <div className="proxy-group-payer-name">{grp.name}</div>
                          <div className="proxy-group-sub">
                            <span className="badge badge-neutral num">{t(lang, 'membersCount', { n: grp.memberIds.length })}</span>
                          </div>
                        </div>
                      </div>
                      <div className="proxy-group-actions">
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => handleEditCustomGroup(grp)}
                        >
                          {t(lang, 'edit')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon"
                          onClick={() => handleDeleteCustomGroup(grp.id)}
                          aria-label={`${t(lang, 'delete')} ${grp.name}`}
                        >
                          <Trash2 size={15} style={{ color: 'var(--danger-600)' }} />
                        </button>
                      </div>
                    </div>
                    <div className="proxy-covered-chips">
                      {grp.memberIds.map((id) => (
                        <span key={id} className="badge badge-ice">
                          {namesMap.get(id) || id}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FX Rates */}
      <div className="surface-card">
        <div className="surface-card-header">
          <h2>{t(lang, 'fxTitle', { base: baseCurrency })}</h2>
        </div>
        <div className="surface-card-body">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
            <div className="field" style={{ minWidth: 190 }}>
              <label htmlFor="select-base-currency">{t(lang, 'changeBaseCurrencyLabel')}</label>
              <select
                id="select-base-currency"
                className="select input-sm"
                disabled={isRevoked}
                value={baseCurrency}
                onChange={(e) => {
                  const nextBase = e.target.value;
                  if (nextBase === baseCurrency) return;
                  requestConfirm({
                    tone: 'warning',
                    title: t(lang, 'confirmBaseCurrencyTitle'),
                    summaryLines: [{ label: t(lang, 'summaryCurrency'), value: `${baseCurrency} → ${nextBase}` }],
                    warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
                    confirmLabel: t(lang, 'confirmProceed'),
                    onConfirm: () => onChangeBaseCurrency(nextBase),
                  });
                }}
              >
                {CURRENCY_LIST.map((code) => {
                  const m = getCurrencyMeta(code);
                  return (
                    <option key={code} value={code}>
                      {code} — {lang === 'zh-HK' ? m.nameZh : m.nameEn}
                    </option>
                  );
                })}
              </select>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="btn-fetch-live-fx"
                type="button"
                className="btn btn-soft btn-sm"
                disabled={fetchingFx || isRevoked}
                onClick={handleFetchLive}
              >
                <RefreshCw size={14} />
                {fetchingFx ? t(lang, 'fetchingRates') : t(lang, 'fetchLiveRates')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={isRevoked}
                onClick={handleResetDefaults}
              >
                <RotateCcw size={14} />
                {t(lang, 'resetDefaultRates')}
              </button>
            </div>
          </div>

          <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--ink-600)' }}>
            {t(lang, 'fxDesc', { base: baseCurrency })}
          </p>

          {fxNotice && (
            <div className="preview-box" style={{ marginBottom: 12, fontSize: 12.5 }}>
              {fxNotice}
            </div>
          )}

          <div className="fx-grid">
            {editableCurrencies.map((code) => {
              const meta = getCurrencyMeta(code);
              const isUsed = usedCurrencies.has(code);
              return (
                <div
                  key={code}
                  className="fx-item"
                  style={isUsed ? { borderColor: 'var(--navy-700)', background: 'var(--ice-50)' } : undefined}
                >
                  <label htmlFor={`fx-${code}`}>
                    <span>
                      {code} <span style={{ fontWeight: 500, color: 'var(--ink-600)' }}>{lang === 'zh-HK' ? meta.nameZh : meta.nameEn}</span>
                    </span>
                    {isUsed && <span className="badge badge-navy" style={{ fontSize: 10 }}>✓</span>}
                  </label>
                  <FxRateInput
                    code={code}
                    rate={model.fxRates?.[code]}
                    lang={lang}
                    isRevoked={isRevoked}
                    onSetFxRate={onSetFxRate}
                    onRequestConfirm={requestConfirm}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Collapsible Audit Log */}
      <div className="surface-card">
        <button
          id="btn-toggle-audit"
          type="button"
          className="surface-card-header"
          style={{ width: '100%', textAlign: 'left' }}
          onClick={() => setShowAudit((v) => !v)}
        >
          <h3>{t(lang, 'auditTitle')}</h3>
          {showAudit ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>
        {showAudit && (
          <div className="surface-card-body">
            <p className="audit-unverified-note" id="audit-unverified-note">
              {t(lang, 'auditUnverifiedNotice')}
            </p>
            {(!model.auditLog || model.auditLog.length === 0) ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-400)' }}>
                {t(lang, 'auditEmpty')}
              </p>
            ) : (
              <div className="audit-list">
                {model.auditLog.slice(0, 20).map((entry) => {
                  const isSensitive =
                    entry.action === 'UPDATE_PAYMENT_INFO' || entry.action === 'ROTATE_ROOM_KEY';
                  const isFinancial =
                    entry.action === 'UPDATE_FX' ||
                    entry.action === 'BATCH_FX_UPDATE' ||
                    entry.action === 'CHANGE_BASE_CURRENCY' ||
                    entry.action === 'MARK_SETTLED' ||
                    entry.action === 'UNMARK_SETTLED';
                  const actionLabelMap = {
                    UPDATE_PAYMENT_INFO: t(lang, 'auditActionUpdatePayment'),
                    ROTATE_ROOM_KEY: t(lang, 'auditActionRotateKey'),
                    UPDATE_FX: t(lang, 'auditActionUpdateFx'),
                    BATCH_FX_UPDATE: t(lang, 'auditActionBatchFx'),
                    MARK_SETTLED: t(lang, 'auditActionMarkSettled'),
                    UNMARK_SETTLED: t(lang, 'auditActionUnmarkSettled'),
                  };
                  const actionLabel = actionLabelMap[entry.action] || entry.action;
                  const formatStatusVal = (val) => {
                    if (val === 'paid') return t(lang, 'auditStatusPaid');
                    if (val === 'unpaid') return t(lang, 'auditStatusUnpaid');
                    return val;
                  };
                  const changes = Array.isArray(entry.changes) ? entry.changes : [];
                  return (
                    <div
                      key={entry.id}
                      className={`audit-item ${isSensitive ? 'is-sensitive' : isFinancial ? 'is-financial-change' : ''}`}
                    >
                      <div className="audit-item-main">
                        <span>
                          <strong>{actionLabel}</strong>
                          {entry.action !== actionLabel && (
                            <span style={{ fontSize: 11, color: 'var(--ink-400)', marginLeft: 5 }}>
                              ({entry.action})
                            </span>
                          )}
                          {entry.detail && changes.length === 0 ? ` — ${entry.detail}` : ''}
                          {entry.detail && changes.length > 0 && entry.action === 'UPDATE_PAYMENT_INFO'
                            ? ` — ${String(entry.detail).split(' · ')[0]}`
                            : entry.detail && changes.length > 0 && (entry.action === 'MARK_SETTLED' || entry.action === 'UNMARK_SETTLED')
                              ? ` — ${String(entry.detail).replace(/\s*\((?:Paid|Unpaid)\s*→\s*(?:Paid|Unpaid)\)$/, '')}`
                              : ''}
                          {entry.actor && entry.actor !== 'system' ? ` (${entry.actor})` : ''}
                        </span>
                        {changes.length > 0 && (
                          <div className="audit-diff-pills">
                            {changes.map((c, idx) => (
                              <span key={`${entry.id}-c-${idx}`} className="audit-diff-pill num">
                                {c.field === 'status'
                                  ? `${formatStatusVal(c.from)} → ${formatStatusVal(c.to)}`
                                  : `${c.field}: ${c.from} → ${c.to}`}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span className="num" style={{ color: 'var(--ink-400)', flexShrink: 0 }}>
                        {formatLocalDateTime(entry.ts)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmWarningModal
        open={Boolean(confirmDialog)}
        lang={lang}
        tone={confirmDialog?.tone || 'warning'}
        title={confirmDialog?.title || ''}
        summaryLines={confirmDialog?.summaryLines || []}
        warnings={confirmDialog?.warnings || []}
        confirmLabel={confirmDialog?.confirmLabel}
        onConfirm={() => {
          const fn = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          fn?.();
        }}
        onCancel={() => {
          const fn = confirmDialog?.onCancel;
          setConfirmDialog(null);
          fn?.();
        }}
      />
    </div>
  );
}
