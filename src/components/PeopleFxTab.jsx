import React, { useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import {
  CURRENCY_LIST,
  fetchLiveRates,
  getCurrencyMeta,
  getDefaultRatesForBase,
} from '../core/currencies.js';
import { validateProxyRules } from '../core/calculator.js';

export default function PeopleFxTab({
  lang,
  model,
  onAddPerson,
  onUpdatePerson,
  onRemovePerson,
  onSetProxy,
  onRemoveProxy,
  onSetFxRate,
  onBatchSetFxRates,
  onChangeBaseCurrency,
}) {
  const [newName, setNewName] = useState('');
  const [memberError, setMemberError] = useState('');

  const [coveredId, setCoveredId] = useState('');
  const [proxyPayerId, setProxyPayerId] = useState('');
  const [proxyError, setProxyError] = useState('');

  const [fetchingFx, setFetchingFx] = useState(false);
  const [fxNotice, setFxNotice] = useState('');
  const [showAudit, setShowAudit] = useState(false);

  const baseCurrency = model.activity.baseCurrency || 'HKD';
  const people = model.people || [];
  const namesMap = new Map(people.map((p) => [p.id, p.name]));

  const handleAddMember = (e) => {
    e.preventDefault();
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
    onRemovePerson(person.id);
  };

  const handleAddProxy = () => {
    if (!coveredId || !proxyPayerId) return;
    if (coveredId === proxyPayerId) {
      setProxyError(t(lang, 'proxySelfError'));
      return;
    }
    const nextRules = [
      ...model.proxyRules.filter((r) => r.coveredPersonId !== coveredId),
      { coveredPersonId: coveredId, proxyPayerId },
    ];
    try {
      validateProxyRules(people, nextRules);
      setProxyError('');
      onSetProxy(coveredId, proxyPayerId);
      setCoveredId('');
      setProxyPayerId('');
    } catch {
      setProxyError(t(lang, 'proxyCycleError'));
    }
  };

  const handleFetchLive = async () => {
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

  const handleResetDefaults = () => {
    onBatchSetFxRates(getDefaultRatesForBase(baseCurrency));
    setFxNotice('');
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
          <form className="inline-add-form" onSubmit={handleAddMember}>
            <input
              id="input-new-member"
              className="input"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t(lang, 'addMemberPlaceholder')}
            />
            <button id="btn-add-member" type="submit" className="btn btn-primary">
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
              <div key={person.id} className="member-row">
                <div className="member-name-cell">
                  <span className="avatar-dot">
                    {person.name.slice(0, 2).toUpperCase()}
                  </span>
                  <span>{person.name}</span>
                </div>
                <input
                  className="input input-sm"
                  defaultValue={person.fpsId || ''}
                  onBlur={(e) => {
                    if (e.target.value.trim() !== (person.fpsId || '')) {
                      onUpdatePerson({ ...person, fpsId: e.target.value.trim() });
                    }
                  }}
                  placeholder={t(lang, 'fpsPlaceholder')}
                  aria-label={`${person.name} FPS`}
                />
                <input
                  className="input input-sm"
                  defaultValue={person.paymeUrl || ''}
                  onBlur={(e) => {
                    if (e.target.value.trim() !== (person.paymeUrl || '')) {
                      onUpdatePerson({ ...person, paymeUrl: e.target.value.trim() });
                    }
                  }}
                  placeholder={t(lang, 'paymePlaceholder')}
                  aria-label={`${person.name} PayMe`}
                />
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => handleTryRemoveMember(person)}
                  aria-label={`${t(lang, 'delete')} ${person.name}`}
                  title={t(lang, 'delete')}
                >
                  <Trash2 size={15} style={{ color: 'var(--ink-400)' }} />
                </button>
              </div>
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

          <div className="proxy-form-row">
            <div className="field">
              <label htmlFor="proxy-covered">{t(lang, 'coveredPersonLabel')}</label>
              <select
                id="proxy-covered"
                className="select"
                value={coveredId}
                onChange={(e) => setCoveredId(e.target.value)}
              >
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="proxy-payer">{t(lang, 'proxyPayerLabel')}</label>
              <select
                id="proxy-payer"
                className="select"
                value={proxyPayerId}
                onChange={(e) => setProxyPayerId(e.target.value)}
              >
                <option value="">—</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              id="btn-add-proxy"
              type="button"
              className="btn btn-primary"
              disabled={!coveredId || !proxyPayerId}
              onClick={handleAddProxy}
            >
              <Plus size={16} />
              {t(lang, 'addProxyBtn')}
            </button>
          </div>

          {proxyError && (
            <div className="error-box" style={{ marginBottom: 12 }}>
              {proxyError}
            </div>
          )}

          {model.proxyRules.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-400)' }}>
              {t(lang, 'noProxies')}
            </p>
          ) : (
            model.proxyRules.map((rule) => (
              <div key={rule.coveredPersonId} className="proxy-rule-item">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>
                    {t(lang, 'proxyRuleText', {
                      covered: namesMap.get(rule.coveredPersonId) || rule.coveredPersonId,
                      proxy: namesMap.get(rule.proxyPayerId) || rule.proxyPayerId,
                    })}
                  </span>
                  <ArrowRight size={14} style={{ color: 'var(--ink-400)' }} />
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-icon"
                  onClick={() => onRemoveProxy(rule.coveredPersonId)}
                  aria-label={t(lang, 'delete')}
                >
                  <Trash2 size={15} style={{ color: 'var(--danger-600)' }} />
                </button>
              </div>
            ))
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
                value={baseCurrency}
                onChange={(e) => onChangeBaseCurrency(e.target.value)}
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
                disabled={fetchingFx}
                onClick={handleFetchLive}
              >
                <RefreshCw size={14} />
                {fetchingFx ? t(lang, 'fetchingRates') : t(lang, 'fetchLiveRates')}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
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
                  <input
                    id={`fx-${code}`}
                    type="number"
                    step="0.0001"
                    min="0"
                    className="input input-sm num"
                    value={model.fxRates?.[code] ?? ''}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val) && val > 0) {
                        onSetFxRate(code, val);
                      }
                    }}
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
            {(!model.auditLog || model.auditLog.length === 0) ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-400)' }}>
                {t(lang, 'auditEmpty')}
              </p>
            ) : (
              <div className="audit-list">
                {model.auditLog.slice(0, 20).map((entry) => (
                  <div key={entry.id} className="audit-item">
                    <span>
                      <strong>{entry.action}</strong>
                      {entry.detail ? ` — ${entry.detail}` : ''}
                      {entry.actor && entry.actor !== 'system' ? ` (${entry.actor})` : ''}
                    </span>
                    <span className="num" style={{ color: 'var(--ink-400)', flexShrink: 0 }}>
                      {String(entry.ts || '').slice(5, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
