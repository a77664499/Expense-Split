import React, { useMemo, useState } from 'react';
import { Baby, Check, ChevronDown, ChevronUp, Home, ShieldAlert, Trash2, Users, X } from 'lucide-react';
import { t } from '../i18n/translations.js';
import {
  CURRENCY_LIST,
  QUICK_CURRENCIES,
  formatMinorInputValue,
  formatMoney,
  getCurrencyMeta,
  majorToMinor,
} from '../core/currencies.js';
import { resolveExpenseBaseMinor, splitExpense } from '../core/calculator.js';
import { buildQuickSelectGroups, toggleGroupSelection } from '../core/groups.js';
import { getLocalIsoDate } from '../core/utils.js';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

const DESC_PRESETS = {
  'zh-HK': ['早餐', '午餐', '晚餐', '的士錢', '飲品小食', '門票', '酒店', '超市'],
  en: ['Breakfast', 'Lunch', 'Dinner', 'Taxi', 'Drinks & Snacks', 'Tickets', 'Hotel', 'Groceries'],
};

export default function ExpenseModal({
  lang,
  model,
  editingExpense,
  defaultPayerId,
  onSave,
  onDelete,
  onClose,
}) {
  const baseCurrency = model.activity.baseCurrency || 'HKD';
  const people = model.people || [];
  const allIds = people.map((p) => p.id);
  const namesMap = useMemo(() => new Map(people.map((p) => [p.id, p.name])), [people]);
  const quickGroups = useMemo(
    () => buildQuickSelectGroups(model, lang),
    [model.people, model.proxyRules, model.groups, lang],
  );
  const descPresets = DESC_PRESETS[lang] || DESC_PRESETS['zh-HK'];

  const initialCurrency = editingExpense?.originalCurrency || baseCurrency;
  const initialServiceBps = editingExpense?.serviceChargeBps || 0;

  const [description, setDescription] = useState(editingExpense?.description || '');
  const [remark, setRemark] = useState(editingExpense?.remark || '');
  const [date, setDate] = useState(
    editingExpense?.date || model.activity.date || getLocalIsoDate(),
  );
  const [currency, setCurrency] = useState(initialCurrency);
  const [showMoreCurrencies, setShowMoreCurrencies] = useState(!QUICK_CURRENCIES.includes(initialCurrency));
  const [amountStr, setAmountStr] = useState(
    editingExpense ? formatMinorInputValue(editingExpense.originalAmountMinor, initialCurrency) : '',
  );

  const initialServicePreset =
    initialServiceBps === 0 ? 'none' : initialServiceBps === 1000 ? 'plus10' : 'custom';
  const [servicePreset, setServicePreset] = useState(initialServicePreset);
  const [customPctStr, setCustomPctStr] = useState(
    initialServicePreset === 'custom' ? String(initialServiceBps / 100) : '',
  );

  const [showAdvancedFx, setShowAdvancedFx] = useState(
    Boolean(editingExpense?.fxRateOverride || editingExpense?.settledBaseMinor),
  );
  const [fxOverrideStr, setFxOverrideStr] = useState(
    editingExpense?.fxRateOverride ? String(editingExpense.fxRateOverride) : '',
  );
  const [settledBaseStr, setSettledBaseStr] = useState(
    editingExpense?.settledBaseMinor
      ? formatMinorInputValue(editingExpense.settledBaseMinor, baseCurrency)
      : '',
  );

  const [payerId, setPayerId] = useState(
    editingExpense?.payerId || (allIds.includes(defaultPayerId) ? defaultPayerId : allIds[0] || ''),
  );
  const [participantIds, setParticipantIds] = useState(
    editingExpense?.participantIds?.length ? [...editingExpense.participantIds] : [...allIds],
  );
  const [splitMode, setSplitMode] = useState(editingExpense?.splitMode || 'equal');
  const [weightsMap, setWeightsMap] = useState(() => {
    const map = {};
    for (const id of allIds) {
      map[id] = String(editingExpense?.weights?.[id] ?? 1);
    }
    return map;
  });
  const [customChildWeightStr, setCustomChildWeightStr] = useState('');
  const [exactStrMap, setExactStrMap] = useState(() => {
    const map = {};
    for (const id of allIds) {
      const val = editingExpense?.exactSharesMinor?.[id];
      map[id] = Number.isFinite(val) ? formatMinorInputValue(val, initialCurrency) : '';
    }
    return map;
  });
  const [error, setError] = useState('');
  const [confirmDialog, setConfirmDialog] = useState(null);

  const selectedChildren = useMemo(
    () => people.filter((p) => participantIds.includes(p.id) && p.isChild),
    [people, participantIds],
  );

  const commonChildWeight = useMemo(() => {
    if (selectedChildren.length === 0) return null;
    const nums = selectedChildren.map((c) => Number(weightsMap[c.id] ?? '1'));
    if (nums.some((n) => !Number.isFinite(n))) return null;
    const first = nums[0];
    return nums.every((n) => Math.abs(n - first) < 1e-6) ? first : null;
  }, [selectedChildren, weightsMap]);

  const applyWeightToAllChildren = (weightValStr, switchToWeights = false) => {
    if (selectedChildren.length === 0) return;
    setWeightsMap((prev) => {
      const next = { ...prev };
      for (const child of selectedChildren) {
        next[child.id] = String(weightValStr);
      }
      return next;
    });
    if (switchToWeights) {
      setSplitMode('weights');
    }
  };

  const serviceChargeBps = useMemo(() => {
    if (servicePreset === 'none') return 0;
    if (servicePreset === 'plus10') return 1000;
    const pct = Number(customPctStr);
    return Number.isFinite(pct) ? Math.round(pct * 100) : 0;
  }, [servicePreset, customPctStr]);

  const preview = useMemo(() => {
    const origMinor = majorToMinor(amountStr, currency);
    if (!Number.isSafeInteger(origMinor) || origMinor <= 0) return null;
    const settledMinor = settledBaseStr.trim() ? majorToMinor(settledBaseStr, baseCurrency) : null;
    const fxOverride = fxOverrideStr.trim() ? Number(fxOverrideStr) : null;
    try {
      return resolveExpenseBaseMinor(
        {
          originalCurrency: currency,
          originalAmountMinor: origMinor,
          serviceChargeBps,
          fxRateOverride: fxOverride && fxOverride > 0 ? fxOverride : null,
          settledBaseMinor: settledMinor && settledMinor > 0 ? settledMinor : null,
        },
        baseCurrency,
        model.fxRates,
      );
    } catch {
      return null;
    }
  }, [amountStr, currency, serviceChargeBps, fxOverrideStr, settledBaseStr, baseCurrency, model.fxRates]);

  const weightedPreview = useMemo(() => {
    if (splitMode !== 'weights' || !participantIds.length) return { totalWeight: 0, shares: {} };
    const weights = {};
    let totalW = 0;
    for (const id of participantIds) {
      const val = Number(weightsMap[id] ?? 1);
      const safeVal = Number.isFinite(val) && val >= 0 ? val : 0;
      weights[id] = safeVal;
      totalW += safeVal;
    }
    const roundedTotal = Number(totalW.toFixed(4));
    if (!preview || totalW <= 0) {
      return { totalWeight: roundedTotal, shares: {} };
    }
    try {
      const allocs = splitExpense(preview.baseAmountMinor, participantIds, payerId, {
        splitMode: 'weights',
        weights,
      });
      const shares = {};
      for (const a of allocs) shares[a.personId] = a.shareMinor;
      return { totalWeight: roundedTotal, shares };
    } catch {
      return { totalWeight: roundedTotal, shares: {} };
    }
  }, [splitMode, participantIds, weightsMap, preview, payerId]);

  const exactSummary = useMemo(() => {
    if (!preview || splitMode !== 'exact') return null;
    const target = preview.grossOriginalMinor;
    let assigned = 0;
    for (const id of participantIds) {
      const m = majorToMinor(exactStrMap[id] || '0', currency);
      if (Number.isSafeInteger(m) && m > 0) assigned += m;
    }
    return { target, assigned, diff: target - assigned };
  }, [preview, splitMode, participantIds, exactStrMap, currency]);

  const toggleParticipant = (id) => {
    setParticipantIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleInvert = () => {
    setParticipantIds((prev) => allIds.filter((id) => !prev.includes(id)));
  };

  const handleSplitRemaining = () => {
    if (!preview) return;
    const emptyIds = participantIds.filter((id) => !String(exactStrMap[id] || '').trim());
    const targets = emptyIds.length > 0 ? emptyIds : participantIds;
    if (!targets.length) return;

    const alreadyAssigned = emptyIds.length
      ? participantIds
          .filter((id) => !emptyIds.includes(id))
          .reduce((sum, id) => sum + (Math.max(0, majorToMinor(exactStrMap[id] || '0', currency)) || 0), 0)
      : 0;
    const remaining = Math.max(0, preview.grossOriginalMinor - alreadyAssigned);
    const base = Math.floor(remaining / targets.length);
    const rem = remaining - base * targets.length;
    setExactStrMap((prev) => {
      const next = { ...prev };
      targets.forEach((id, idx) => {
        const share = base + (idx < rem ? 1 : 0);
        next[id] = formatMinorInputValue(share, currency);
      });
      return next;
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const cleanDesc = description.trim();
    if (!cleanDesc) {
      setError(t(lang, 'errDesc'));
      return;
    }
    const origMinor = majorToMinor(amountStr, currency);
    if (!Number.isSafeInteger(origMinor) || origMinor <= 0) {
      setError(t(lang, 'errAmount'));
      return;
    }
    if (!payerId || !allIds.includes(payerId)) {
      setError(t(lang, 'errPayer'));
      return;
    }
    if (!participantIds.length) {
      setError(t(lang, 'errParticipants'));
      return;
    }

    let weights = null;
    let exactSharesMinor = null;

    if (splitMode === 'weights') {
      weights = {};
      let sum = 0;
      for (const id of participantIds) {
        const w = Number(weightsMap[id] ?? 1);
        if (!Number.isFinite(w) || w < 0) {
          setError(t(lang, 'errWeights'));
          return;
        }
        weights[id] = w;
        sum += w;
      }
      if (sum <= 0) {
        setError(t(lang, 'errWeights'));
        return;
      }
    }

    if (splitMode === 'exact') {
      exactSharesMinor = {};
      let sum = 0;
      for (const id of participantIds) {
        const val = majorToMinor(exactStrMap[id] || '0', currency);
        if (!Number.isSafeInteger(val) || val < 0) {
          setError(t(lang, 'errExactSum'));
          return;
        }
        exactSharesMinor[id] = val;
        sum += val;
      }
      if (sum <= 0) {
        setError(t(lang, 'errExactSum'));
        return;
      }
    }

    if (servicePreset === 'custom' && customPctStr.trim() !== '') {
      const pctNum = Number(customPctStr);
      if (!Number.isFinite(pctNum) || pctNum <= -100) {
        setError(t(lang, 'errServiceCharge'));
        return;
      }
    }

    const fxOverrideNum = fxOverrideStr.trim() ? Number(fxOverrideStr) : null;
    if (currency !== baseCurrency && fxOverrideStr.trim() !== '') {
      if (!Number.isFinite(fxOverrideNum) || fxOverrideNum <= 0) {
        setError(t(lang, 'errFxRate'));
        return;
      }
    }
    const settledBaseMinor = settledBaseStr.trim() ? majorToMinor(settledBaseStr, baseCurrency) : null;

    setError('');
    const payload = {
      id: editingExpense?.id,
      description: cleanDesc,
      remark: remark.trim(),
      date,
      originalCurrency: currency,
      originalAmountMinor: origMinor,
      serviceChargeBps,
      fxRateOverride: fxOverrideNum && fxOverrideNum > 0 ? fxOverrideNum : null,
      settledBaseMinor: settledBaseMinor && settledBaseMinor > 0 ? settledBaseMinor : null,
      payerId,
      participantIds,
      splitMode,
      weights,
      exactSharesMinor,
    };
    const payerName = namesMap.get(payerId) || payerId;
    const splitLabel =
      splitMode === 'weights'
        ? t(lang, 'splitWeights')
        : splitMode === 'exact'
          ? t(lang, 'splitExact')
          : t(lang, 'splitEqual');
    const summaryLines = [
      { label: t(lang, 'colExpense'), value: cleanDesc },
      { label: t(lang, 'colDate'), value: date },
      { label: t(lang, 'colAmount'), value: formatMoney(preview ? preview.grossOriginalMinor : origMinor, currency) },
    ];
    if (preview && currency !== baseCurrency) {
      summaryLines.push({
        label: baseCurrency,
        value: formatMoney(preview.baseAmountMinor, baseCurrency),
      });
    }
    summaryLines.push(
      { label: t(lang, 'colPaidBy'), value: payerName },
      { label: t(lang, 'colParticipants'), value: `${participantIds.length} · ${splitLabel}` },
    );

    setConfirmDialog({
      tone: 'warning',
      title: t(lang, 'confirmSaveExpenseTitle'),
      summaryLines,
      warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
      confirmLabel: t(lang, 'confirmSave'),
      onConfirm: () => {
        setConfirmDialog(null);
        onSave(payload);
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
      <form className="modal-panel" onSubmit={handleSubmit}>
        <div className="modal-header">
          <h2>{editingExpense ? t(lang, 'editExpenseTitle') : t(lang, 'addExpenseTitle')}</h2>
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
          {error && <div className="error-box">{error}</div>}

          <div className="form-grid-2">
            <div className="field">
              <label htmlFor="exp-desc">{t(lang, 'descLabel')}</label>
              <input
                id="exp-desc"
                className="input"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={t(lang, 'descPlaceholder')}
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="exp-date">{t(lang, 'dateLabel')}</label>
              <input
                id="exp-date"
                type="date"
                className="input"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </div>
          </div>

          <div className="quick-preset-section">
            <span className="quick-preset-label">{t(lang, 'descQuickLabel')}</span>
            <div className="quick-preset-row">
              {descPresets.map((preset, idx) => (
                <button
                  key={preset}
                  id={`exp-desc-preset-${idx}`}
                  type="button"
                  className={`quick-preset-chip ${description.trim() === preset ? 'selected' : ''}`}
                  onClick={() => {
                    setDescription(preset);
                    if (error) setError('');
                  }}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="exp-remark">{t(lang, 'remarkLabel')}</label>
            <input
              id="exp-remark"
              className="input input-sm"
              value={remark}
              onChange={(e) => setRemark(e.target.value)}
              placeholder={t(lang, 'remarkPlaceholder')}
            />
          </div>

          <div className="field">
            <label htmlFor="exp-amount">{t(lang, 'amountLabel')}</label>
            <input
              id="exp-amount"
              type="number"
              inputMode="decimal"
              step={getCurrencyMeta(currency).decimals === 0 ? '1' : '0.01'}
              min="0"
              className="input input-amount"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder={getCurrencyMeta(currency).decimals === 0 ? '3200' : '480.00'}
            />
            <div className="chip-group" style={{ marginTop: 4 }}>
              {QUICK_CURRENCIES.map((code) => (
                <button
                  key={code}
                  type="button"
                  id={`exp-cur-${code}`}
                  className={`choice-chip ${currency === code ? 'selected' : ''}`}
                  onClick={() => setCurrency(code)}
                >
                  {code}
                </button>
              ))}
              <button
                type="button"
                className="choice-chip"
                onClick={() => setShowMoreCurrencies((v) => !v)}
              >
                {t(lang, 'moreCurrencies')}
              </button>
            </div>
            {showMoreCurrencies && (
              <select
                className="select"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                style={{ marginTop: 6 }}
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
            )}
          </div>

          <div className="field">
            <span className="field-label">{t(lang, 'serviceChargeLabel')}</span>
            <div className="chip-group">
              <button
                type="button"
                id="exp-svc-none"
                className={`choice-chip ${servicePreset === 'none' ? 'selected' : ''}`}
                onClick={() => setServicePreset('none')}
              >
                {t(lang, 'serviceNone')}
              </button>
              <button
                type="button"
                id="exp-svc-plus10"
                className={`choice-chip mint ${servicePreset === 'plus10' ? 'selected' : ''}`}
                onClick={() => setServicePreset('plus10')}
              >
                {t(lang, 'servicePlus10')}
              </button>
              <button
                type="button"
                id="exp-svc-custom"
                className={`choice-chip ${servicePreset === 'custom' ? 'selected' : ''}`}
                onClick={() => setServicePreset('custom')}
              >
                {t(lang, 'serviceCustom')}
              </button>
              {servicePreset === 'custom' && (
                <input
                  id="exp-svc-custom-input"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  className="input input-sm"
                  style={{ width: 92 }}
                  value={customPctStr}
                  onChange={(e) => setCustomPctStr(e.target.value)}
                  placeholder="e.g. -10"
                />
              )}
            </div>
          </div>

          {preview && (
            <div className="preview-box">
              <div>
                {serviceChargeBps !== 0 && (
                  <div style={{ fontSize: 12, color: 'var(--ink-600)' }}>
                    {t(lang, 'grossPreview', {
                      amount: formatMoney(preview.grossOriginalMinor, currency),
                    })}
                  </div>
                )}
                <strong>
                  {t(lang, 'basePreview', {
                    amount: formatMoney(preview.baseAmountMinor, baseCurrency),
                  })}
                </strong>
              </div>
              {currency !== baseCurrency && (
                <span className="badge badge-ice num">
                  {t(lang, 'rateUsed', {
                    from: currency,
                    rate: preview.effectiveRate,
                    to: baseCurrency,
                  })}
                </span>
              )}
            </div>
          )}

          {currency !== baseCurrency && (
            <div>
              <button
                type="button"
                className="btn btn-soft btn-sm"
                onClick={() => setShowAdvancedFx((v) => !v)}
              >
                {showAdvancedFx ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                {t(lang, 'advancedFxToggle')}
              </button>
              {showAdvancedFx && (
                <div className="form-grid-2" style={{ marginTop: 10 }}>
                  <div className="field">
                    <label htmlFor="exp-fx-override">
                      {t(lang, 'fxRateOverrideLabel', { from: currency, to: baseCurrency })}
                    </label>
                    <input
                      id="exp-fx-override"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      className="input input-sm num"
                      value={fxOverrideStr}
                      onChange={(e) => setFxOverrideStr(e.target.value)}
                      placeholder={String(model.fxRates?.[currency] || '')}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="exp-settled-base">
                      {t(lang, 'settledBaseLabel', { currency: baseCurrency })}
                    </label>
                    <input
                      id="exp-settled-base"
                      type="number"
                      step={getCurrencyMeta(baseCurrency).decimals === 0 ? '1' : '0.01'}
                      className="input input-sm num"
                      value={settledBaseStr}
                      onChange={(e) => setSettledBaseStr(e.target.value)}
                      placeholder={t(lang, 'settledBasePlaceholder')}
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="field">
            <span className="field-label">{t(lang, 'payerLabel')}</span>
            <div className="chip-group">
              {people.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  className={`choice-chip ${payerId === person.id ? 'selected' : ''}`}
                  onClick={() => setPayerId(person.id)}
                >
                  {person.name}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <div className="participant-header-row">
              <div className="participant-header-left">
                <span className="field-label">{t(lang, 'participantsTitle')}</span>
                <span className="badge badge-neutral num" id="exp-selected-count">
                  {t(lang, 'selectedCountBadge', { n: participantIds.length, total: allIds.length })}
                </span>
              </div>
              <div className="participant-header-actions">
                <button
                  id="btn-select-all-participants"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setParticipantIds([...allIds])}
                >
                  {t(lang, 'selectAll')}
                </button>
                <button
                  id="btn-invert-participants"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={handleInvert}
                >
                  {t(lang, 'invertSelection')}
                </button>
                <button
                  id="btn-clear-participants"
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setParticipantIds([])}
                >
                  {t(lang, 'clearSelection')}
                </button>
              </div>
            </div>

            {quickGroups.length > 0 && (
              <div className="group-quick-box">
                <span className="group-quick-label">{t(lang, 'quickGroupsLabel')}</span>
                <div className="chip-group">
                  {quickGroups.map((g) => {
                    const selectedInGroup = g.memberIds.filter((id) => participantIds.includes(id)).length;
                    const state =
                      selectedInGroup === g.memberIds.length
                        ? 'full'
                        : selectedInGroup > 0
                          ? 'partial'
                          : 'empty';
                    const safeId = g.id.replace(/[^a-zA-Z0-9_-]/g, '_');
                    return (
                      <button
                        key={g.id}
                        id={`exp-group-${safeId}`}
                        data-group-state={state}
                        data-group-name={g.name}
                        type="button"
                        className={`group-quick-chip state-${state}`}
                        title={g.memberIds.map((id) => namesMap.get(id) || id).join(', ')}
                        onClick={() => setParticipantIds((prev) => toggleGroupSelection(prev, g.memberIds, allIds))}
                      >
                        {g.kind === 'family' ? <Home size={13} /> : <Users size={13} />}
                        <span>{g.name}</span>
                        <span className="group-count-pill num">
                          {selectedInGroup}/{g.memberIds.length}
                        </span>
                        {state === 'full' && <Check size={13} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {quickGroups.length > 0 && (
              <span className="individual-members-label">{t(lang, 'individualMembersHint')}</span>
            )}

            <div className="chip-group">
              {people.map((person) => {
                const selected = participantIds.includes(person.id);
                return (
                  <button
                    key={person.id}
                    type="button"
                    id={`exp-part-${person.id}`}
                    className={`choice-chip mint ${selected ? 'selected' : ''}`}
                    onClick={() => toggleParticipant(person.id)}
                  >
                    {person.isChild && <Baby size={13} />}
                    {person.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="field">
            <span className="field-label">{t(lang, 'splitModeLabel')}</span>
            <div className="segmented-control" style={{ gridTemplateColumns: 'repeat(3, 1fr)' }}>
              <button
                type="button"
                className={splitMode === 'equal' ? 'active' : ''}
                onClick={() => setSplitMode('equal')}
              >
                {t(lang, 'splitEqual')}
              </button>
              <button
                type="button"
                className={splitMode === 'weights' ? 'active' : ''}
                onClick={() => setSplitMode('weights')}
              >
                {t(lang, 'splitWeights')}
              </button>
              <button
                type="button"
                className={splitMode === 'exact' ? 'active' : ''}
                onClick={() => setSplitMode('exact')}
              >
                {t(lang, 'splitExact')}
              </button>
            </div>

            {splitMode === 'equal' && selectedChildren.length > 0 && (
              <div className="child-equal-quick">
                <span className="child-equal-quick-label">
                  <Baby size={14} />
                  {t(lang, 'childEqualQuickLabel')}
                </span>
                <button
                  id="btn-equal-child-0_5"
                  type="button"
                  className="weight-preset-btn num"
                  onClick={() => applyWeightToAllChildren('0.5', true)}
                >
                  {t(lang, 'childEqualQuickBtn', { w: '0.5' })}
                </button>
                <button
                  id="btn-equal-child-0_7"
                  type="button"
                  className="weight-preset-btn num"
                  onClick={() => applyWeightToAllChildren('0.7', true)}
                >
                  {t(lang, 'childEqualQuickBtn', { w: '0.7' })}
                </button>
                <button
                  id="btn-equal-child-0"
                  type="button"
                  className="weight-preset-btn num"
                  onClick={() => applyWeightToAllChildren('0', true)}
                >
                  {t(lang, 'childEqualFreeBtn')}
                </button>
              </div>
            )}

            {splitMode === 'weights' && participantIds.length > 0 && (
              <div className="custom-split-list">
                {selectedChildren.length > 0 && (
                  <div className="child-shortcut-bar">
                    <div className="child-shortcut-header">
                      <Baby size={14} />
                      <span>
                        {t(lang, 'childWeightShortcutLabel', { n: selectedChildren.length })}
                      </span>
                    </div>
                    <div className="child-shortcut-controls">
                      {['0', '0.5', '0.7', '0.8', '1'].map((preset) => (
                        <button
                          key={preset}
                          id={`btn-child-weight-${preset.replace('.', '_')}`}
                          type="button"
                          className={`weight-preset-btn num ${
                            commonChildWeight !== null &&
                            Math.abs(commonChildWeight - Number(preset)) < 1e-6
                              ? 'active'
                              : ''
                          }`}
                          onClick={() => {
                            applyWeightToAllChildren(preset, false);
                            setCustomChildWeightStr('');
                          }}
                        >
                          {preset === '0' ? t(lang, 'childWeightFree') : `${preset}×`}
                        </button>
                      ))}
                      <input
                        id="input-child-weight-custom"
                        type="number"
                        step="any"
                        min="0"
                        className="input input-sm num child-shortcut-custom-input"
                        value={customChildWeightStr}
                        placeholder={t(lang, 'childWeightCustomPlaceholder')}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomChildWeightStr(val);
                          if (
                            val.trim() !== '' &&
                            Number.isFinite(Number(val)) &&
                            Number(val) >= 0
                          ) {
                            applyWeightToAllChildren(val.trim(), false);
                          }
                        }}
                      />
                    </div>
                  </div>
                )}
                <div className="weights-header-bar">
                  <span className="num">
                    {t(lang, 'weightsHint', { total: weightedPreview.totalWeight })}
                  </span>
                </div>
                {people
                  .filter((p) => participantIds.includes(p.id))
                  .map((p) => {
                    const currentVal = String(weightsMap[p.id] ?? '1');
                    const currentNum = Number(currentVal);
                    const liveShare = weightedPreview.shares[p.id];
                    return (
                      <div key={p.id} className="weight-split-row">
                        <div className="weight-row-left">
                          <strong>{p.name}</strong>
                          {p.isChild && (
                            <span className="badge badge-amber child-inline-badge">
                              {t(lang, 'roleChildBadge')}
                            </span>
                          )}
                          {Number.isFinite(liveShare) && (
                            <span className="weight-live-share num">
                              → {formatMoney(liveShare, baseCurrency)}
                            </span>
                          )}
                        </div>
                        <div className="weight-row-controls">
                          {['0.5', '1', '2'].map((preset) => (
                            <button
                              key={preset}
                              id={`weight-preset-${p.id}-${preset.replace('.', '_')}`}
                              type="button"
                              className={`weight-preset-btn num ${
                                Number.isFinite(currentNum) && currentNum === Number(preset) ? 'active' : ''
                              }`}
                              onClick={() => setWeightsMap((prev) => ({ ...prev, [p.id]: preset }))}
                            >
                              {preset}×
                            </button>
                          ))}
                          <input
                            id={`weight-input-${p.id}`}
                            type="number"
                            step="any"
                            min="0"
                            className="input input-sm num weight-num-input"
                            value={currentVal}
                            onChange={(e) => setWeightsMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            {splitMode === 'exact' && participantIds.length > 0 && (
              <div className="custom-split-list">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                  <span style={{ color: 'var(--ink-600)' }}>
                    {t(lang, 'exactCurrencyHint', { currency })}
                  </span>
                  {exactSummary && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        className={`badge ${exactSummary.diff === 0 ? 'badge-mint' : 'badge-amber'} num`}
                      >
                        {exactSummary.diff === 0
                          ? t(lang, 'exactBalanced')
                          : exactSummary.diff > 0
                            ? t(lang, 'remainingToAssign', {
                                amount: formatMoney(exactSummary.diff, currency),
                              })
                            : t(lang, 'overAssigned', {
                                amount: formatMoney(-exactSummary.diff, currency),
                              })}
                      </span>
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        onClick={handleSplitRemaining}
                      >
                        {t(lang, 'splitRemaining')}
                      </button>
                    </div>
                  )}
                </div>
                {people
                  .filter((p) => participantIds.includes(p.id))
                  .map((p) => (
                    <div key={p.id} className="custom-split-row">
                      <strong>{p.name}</strong>
                      <input
                        type="number"
                        step={getCurrencyMeta(currency).decimals === 0 ? '1' : '0.01'}
                        min="0"
                        className="input input-sm num"
                        placeholder="0"
                        value={exactStrMap[p.id] ?? ''}
                        onChange={(e) => setExactStrMap((prev) => ({ ...prev, [p.id]: e.target.value }))}
                      />
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>

        <div style={{ padding: '0 20px 10px' }}>
          <div className="security-notice-banner tone-warning" id="expense-unverified-notice">
            <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>{t(lang, 'expenseUnverifiedNotice')}</span>
          </div>
        </div>

        <div className="modal-footer">
          <div>
            {editingExpense && onDelete && (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() =>
                  setConfirmDialog({
                    tone: 'danger',
                    title: t(lang, 'confirmDeleteExpenseTitle'),
                    summaryLines: [
                      { label: t(lang, 'colExpense'), value: editingExpense.description },
                      {
                        label: t(lang, 'colAmount'),
                        value: formatMoney(editingExpense.originalAmountMinor, editingExpense.originalCurrency),
                      },
                    ],
                    warnings: [t(lang, 'warnSyncToAll'), t(lang, 'warnUnverifiedIdentity')],
                    confirmLabel: t(lang, 'confirmDelete'),
                    onConfirm: () => {
                      setConfirmDialog(null);
                      onDelete(editingExpense);
                    },
                  })
                }
              >
                <Trash2 size={15} /> {t(lang, 'deleteExpense')}
              </button>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              {t(lang, 'cancel')}
            </button>
            <button id="btn-save-expense" type="submit" className="btn btn-primary">
              {t(lang, 'saveExpense')}
            </button>
          </div>
        </div>
      </form>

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
