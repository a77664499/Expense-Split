import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Plus,
  ReceiptText,
  RotateCcw,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import { t } from '../i18n/translations.js';
import { formatMoney } from '../core/currencies.js';
import { formatLocalDateTime } from '../core/utils.js';
import ConfirmWarningModal from './ConfirmWarningModal.jsx';

function formatWeight(w) {
  const num = Number(w);
  if (!Number.isFinite(num)) return '1×';
  return `${Number(num.toFixed(4))}×`;
}

function buildSplitTooltip(row, baseCurrency) {
  const details = row.allocationDetails || [];
  if (!details.length) return '';
  return details
    .map((a) => {
      const wPart = row.splitMode === 'weights' && a.weight !== null ? ` (${formatWeight(a.weight)})` : '';
      return `${a.personName}${wPart}: ${formatMoney(a.shareMinor, baseCurrency)}`;
    })
    .join('\n');
}

function ParticipantsCell({ row, baseCurrency, lang }) {
  const mode = row.splitMode || 'equal';
  const details = row.allocationDetails || [];
  if (mode === 'weights' && details.length > 0) {
    return (
      <div className="participant-chip-list">
        {details.map((a) => {
          const isCustom = a.weight !== null && a.weight !== 1;
          const isZero = a.shareMinor === 0;
          return (
            <span
              key={a.personId}
              className={`participant-weight-item ${isCustom ? 'is-custom' : ''} ${isZero ? 'is-zero-share' : ''}`}
              title={`${a.personName}: ${formatMoney(a.shareMinor, baseCurrency)}`}
            >
              <span>{a.personName}</span>
              <span className="participant-weight-badge num">
                ({isZero ? t(lang, 'zeroShareTag') : formatWeight(a.weight)})
              </span>
            </span>
          );
        })}
      </div>
    );
  }
  if (mode === 'exact' && details.length > 0) {
    return (
      <div className="participant-chip-list">
        {details.map((a) => {
          const isZero = a.shareMinor === 0;
          return (
            <span
              key={a.personId}
              className={`participant-weight-item is-custom ${isZero ? 'is-zero-share' : ''}`}
            >
              <span>{a.personName}</span>
              <span className="participant-weight-badge num">
                {isZero ? t(lang, 'zeroShareTag') : formatMoney(a.shareMinor, baseCurrency, { showCode: false })}
              </span>
            </span>
          );
        })}
      </div>
    );
  }
  return row.participantNames.join(', ');
}

function SplitDetailCell({ row, baseCurrency, lang }) {
  const mode = row.splitMode || 'equal';
  const tooltip = buildSplitTooltip(row, baseCurrency);

  if (mode === 'weights') {
    const tiers = row.weightTiers || [];
    const totalW = row.totalWeight !== null ? Number(row.totalWeight.toFixed(4)) : 0;
    return (
      <div className="split-tier-list" title={tooltip}>
        {tiers.length > 0 && tiers.length <= 3 ? (
          tiers.map((tier) => (
            <div key={tier.weight} className="split-tier-line num">
              <span className="tier-label">{formatWeight(tier.weight)}:</span>
              <span>
                {formatMoney(tier.sampleShareMinor, baseCurrency)}
                {tier.hasRounding ? '*' : ''}
              </span>
              {tier.count > 1 && <span className="tier-count">({tier.count})</span>}
            </div>
          ))
        ) : (
          <div className="split-tier-line num">
            {row.minShareMinor === row.maxShareMinor
              ? formatMoney(row.minShareMinor, baseCurrency)
              : `${formatMoney(row.minShareMinor, baseCurrency)} – ${formatMoney(row.maxShareMinor, baseCurrency, { showCode: false })}`}
          </div>
        )}
        <div className="split-sub-note num">
          {t(lang, 'weightedSummarySub', { total: totalW })}
        </div>
      </div>
    );
  }

  if (mode === 'exact') {
    return (
      <div className="split-tier-list" title={tooltip}>
        <div className="split-tier-line num">
          {row.minShareMinor === row.maxShareMinor
            ? formatMoney(row.minShareMinor, baseCurrency)
            : `${formatMoney(row.minShareMinor, baseCurrency)} – ${formatMoney(row.maxShareMinor, baseCurrency, { showCode: false })}`}
        </div>
        <div className="split-sub-note">{t(lang, 'exactSummarySub')}</div>
      </div>
    );
  }

  return (
    <span title={row.hasRounding ? t(lang, 'roundingTooltip') : undefined}>
      {formatMoney(row.perPersonMinor, baseCurrency)}
      {row.hasRounding && <span style={{ color: 'var(--ink-400)' }}>*</span>}
    </span>
  );
}

function MobileSplitSummary({ row, baseCurrency, lang }) {
  const mode = row.splitMode || 'equal';
  if (mode === 'weights') {
    const tiers = row.weightTiers || [];
    const tierText = tiers
      .slice(0, 3)
      .map((tier) => `${formatWeight(tier.weight)}: ${formatMoney(tier.sampleShareMinor, baseCurrency)}${tier.hasRounding ? '*' : ''}`)
      .join(' · ');
    return (
      <div className="exp-card-split-line num">
        <span>{tierText || t(lang, 'weightedSummarySub', { total: row.totalWeight ?? 0 })}</span>
      </div>
    );
  }
  if (mode === 'exact') {
    const rangeText =
      row.minShareMinor === row.maxShareMinor
        ? formatMoney(row.minShareMinor, baseCurrency)
        : `${formatMoney(row.minShareMinor, baseCurrency)} – ${formatMoney(row.maxShareMinor, baseCurrency, { showCode: false })}`;
    return (
      <div className="exp-card-split-line num">
        <span>{rangeText}</span>
        <span style={{ color: 'var(--ink-400)' }}>· {t(lang, 'exactSummarySub')}</span>
      </div>
    );
  }
  return (
    <div className="exp-card-split-line num">
      <span>
        {t(lang, 'mobilePerPerson', { amount: formatMoney(row.perPersonMinor, baseCurrency) })}
        {row.hasRounding ? '*' : ''}
      </span>
    </div>
  );
}

function ExpenseBadges({ row, baseCurrency, lang }) {
  const badges = [];
  if (row.originalCurrency !== baseCurrency) {
    badges.push(
      <span key="fx" className="badge badge-ice num">
        {row.originalCurrency}
        {row.overrideType === 'fx' ? ` · ${t(lang, 'fxOverrideBadge')}` : ''}
      </span>,
    );
  }
  if (row.overrideType === 'settled') {
    badges.push(
      <span key="settled" className="badge badge-amber">
        {t(lang, 'settledOverrideBadge')}
      </span>,
    );
  }
  if (row.serviceChargeBps > 0) {
    badges.push(
      <span key="svc" className="badge badge-mint num">
        {t(lang, 'servicePlus', { pct: Number((row.serviceChargeBps / 100).toFixed(1)) })}
      </span>,
    );
  } else if (row.serviceChargeBps < 0) {
    badges.push(
      <span key="disc" className="badge badge-danger num">
        {t(lang, 'discountPct', { pct: Number((row.serviceChargeBps / 100).toFixed(1)) })}
      </span>,
    );
  }
  if (row.splitMode === 'weights') {
    badges.push(
      <span key="w" className="badge badge-neutral">
        {t(lang, 'splitWeightsBadge')}
      </span>,
    );
  } else if (row.splitMode === 'exact') {
    badges.push(
      <span key="ex" className="badge badge-neutral">
        {t(lang, 'splitExactBadge')}
      </span>,
    );
  }
  return badges.length > 0 ? <div className="exp-sub-badges">{badges}</div> : null;
}

export default function ExpensesTab({
  lang,
  report,
  selectedDate,
  onSelectDate,
  onAddExpense,
  onEditExpense,
  onTrashExpense,
  isRevoked = false,
  deletedExpenses = [],
  people = [],
  onRestoreExpense,
  onPurgeExpense,
  onEmptyTrash,
}) {
  const [trashOpen, setTrashOpen] = useState(false);
  const [confirmDialog, setConfirmDialog] = useState(null);
  const baseCurrency = report.summary.baseCurrency;
  const rows = [...report.expenseRows].sort(
    (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
  );
  const flaggedRows = report.flaggedExpenses || [];
  const displayTotal = selectedDate ? report.summary.filteredTotalBaseMinor : report.summary.totalBaseMinor;
  const namesMap = useMemo(() => new Map((people || []).map((p) => [p.id, p.name])), [people]);

  return (
    <div className="animate-in">
      {flaggedRows.length > 0 && (
        <div className="surface-card flagged-expenses-card" id="flagged-zero-expenses-banner" role="alert">
          <div className="surface-card-body">
            <div className="flagged-expenses-header">
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{t(lang, 'flaggedExpensesTitle', { n: flaggedRows.length })}</span>
            </div>
            <p className="flagged-expenses-desc">{t(lang, 'flaggedExpensesDesc')}</p>
            <div className="flagged-expense-list">
              {flaggedRows.map((item) => {
                const reasonLabel =
                  item.flagReason === 'zero_amount'
                    ? t(lang, 'flaggedZeroBadge')
                    : item.flagReason === 'converted_zero'
                      ? t(lang, 'flaggedConvertedZeroBadge')
                      : t(lang, 'flaggedInvalidBadge');
                return (
                  <div key={item.id} className="flagged-expense-row" id={`flagged-expense-${item.id}`}>
                    <div className="flagged-expense-info">
                      <div className="flagged-expense-title">
                        <span>{item.description || '—'}</span>
                        <span className="badge badge-amber">{reasonLabel}</span>
                      </div>
                      <div className="flagged-expense-meta num">
                        {item.date} · {item.originalCurrency || baseCurrency} {item.originalAmountMinor ?? 0} · {item.payerName}
                      </div>
                    </div>
                    <div className="flagged-expense-actions">
                      <button
                        type="button"
                        className="btn btn-soft btn-sm"
                        disabled={isRevoked}
                        onClick={() => onEditExpense && onEditExpense(item)}
                      >
                        {t(lang, 'flaggedFixBtn')}
                      </button>
                      {onTrashExpense && (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={isRevoked}
                          onClick={() => onTrashExpense(item)}
                        >
                          <Trash2 size={13} />
                          {t(lang, 'flaggedTrashBtn')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      <div className="summary-strip">
        <div>
          <div className="summary-stat-label">
            {t(lang, 'totalExpenses', { currency: baseCurrency })}
            {selectedDate ? ` · ${selectedDate}` : ''}
          </div>
          <div className="summary-stat-value num">{formatMoney(displayTotal, baseCurrency)}</div>
          <div className="summary-meta-pills">
            <span className="badge badge-ice num">
              {t(lang, 'expensesCount', { n: rows.length })}
            </span>
            <span className="badge badge-neutral num">
              {t(lang, 'membersCount', { n: report.balanceRows.length })}
            </span>
          </div>
        </div>
        <button
          id="btn-add-expense-desktop"
          type="button"
          className="btn btn-primary btn-lg"
          disabled={isRevoked}
          onClick={onAddExpense}
        >
          <Plus size={18} />
          {t(lang, 'addExpense')}
        </button>
      </div>

      {(report.expenseDates.length > 1 || Boolean(selectedDate)) && (
        <div className="filter-row" role="group" aria-label="Filter by date">
          <button
            type="button"
            className={`filter-chip ${selectedDate === '' ? 'active' : ''}`}
            onClick={() => onSelectDate('')}
          >
            {t(lang, 'allDates')}
          </button>
          {report.expenseDates.map((d) => (
            <button
              key={d}
              type="button"
              className={`filter-chip num ${selectedDate === d ? 'active' : ''}`}
              onClick={() => onSelectDate(d)}
            >
              {d}
            </button>
          ))}
        </div>
      )}

      {rows.length === 0 ? (
        <div className="empty-state">
          <ReceiptText size={32} style={{ color: 'var(--ink-400)' }} />
          <p>{selectedDate ? t(lang, 'noExpensesForDate') : t(lang, 'noExpenses')}</p>
        </div>
      ) : (
        <>
          {/* Desktop Audit Table */}
          <div className="surface-card expenses-desktop-table">
            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t(lang, 'colDate')}</th>
                    <th>{t(lang, 'colExpense')}</th>
                    <th className="align-right">{t(lang, 'colAmount')}</th>
                    <th>{t(lang, 'colPaidBy')}</th>
                    <th>{t(lang, 'colParticipants')}</th>
                    <th className="align-right">{t(lang, 'colPerPerson')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className="clickable"
                      onClick={() => onEditExpense(row)}
                    >
                      <td className="num" style={{ whiteSpace: 'nowrap', color: 'var(--ink-600)' }}>
                        {row.date}
                      </td>
                      <td>
                        <div className="exp-title">{row.description}</div>
                        <ExpenseBadges row={row} baseCurrency={baseCurrency} lang={lang} />
                        {row.remark && (
                          <div className="exp-remark">
                            <StickyNote size={12} style={{ flexShrink: 0 }} />
                            <span>{row.remark}</span>
                          </div>
                        )}
                        {row.updatedBy && (
                          <div style={{ fontSize: 11.5, color: 'var(--ink-400)', marginTop: 3 }}>
                            {t(lang, 'updatedByMeta', { name: row.updatedBy })}
                          </div>
                        )}
                      </td>
                      <td className="align-right num" style={{ whiteSpace: 'nowrap' }}>
                        <div className="exp-amount-primary">
                          {formatMoney(row.baseAmountMinor, baseCurrency)}
                        </div>
                        {row.originalCurrency !== baseCurrency && (
                          <div className="exp-amount-secondary">
                            {formatMoney(row.grossOriginalMinor, row.originalCurrency)}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-ice">{row.payerName}</span>
                      </td>
                      <td style={{ maxWidth: 260, fontSize: 12.5, color: 'var(--ink-600)' }}>
                        <ParticipantsCell row={row} baseCurrency={baseCurrency} lang={lang} />
                      </td>
                      <td className="align-right num" style={{ whiteSpace: 'nowrap', color: 'var(--ink-700)' }}>
                        <SplitDetailCell row={row} baseCurrency={baseCurrency} lang={lang} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards */}
          <div className="expenses-mobile-list">
            {rows.map((row) => (
              <div
                key={row.id}
                className="exp-card"
                role="button"
                tabIndex={0}
                onClick={() => onEditExpense(row)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onEditExpense(row);
                  }
                }}
              >
                <div className="exp-card-top">
                  <div style={{ minWidth: 0 }}>
                    <div className="exp-title">{row.description}</div>
                    <ExpenseBadges row={row} baseCurrency={baseCurrency} lang={lang} />
                    {row.remark && (
                      <div className="exp-remark">
                        <StickyNote size={12} style={{ flexShrink: 0 }} />
                        <span>{row.remark}</span>
                      </div>
                    )}
                  </div>
                  <div className="exp-card-amounts num">
                    <div className="exp-amount-primary">
                      {formatMoney(row.baseAmountMinor, baseCurrency)}
                    </div>
                    {row.originalCurrency !== baseCurrency && (
                      <div className="exp-amount-secondary">
                        {formatMoney(row.grossOriginalMinor, row.originalCurrency)}
                      </div>
                    )}
                  </div>
                </div>
                <MobileSplitSummary row={row} baseCurrency={baseCurrency} lang={lang} />
                <div className="exp-card-bottom">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="num">{row.date}</span>
                    <span>·</span>
                    <span>{t(lang, 'paidByLabel', { name: row.payerName })}</span>
                    {row.updatedBy && (
                      <>
                        <span>·</span>
                        <span>{t(lang, 'updatedByMeta', { name: row.updatedBy })}</span>
                      </>
                    )}
                  </span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }} className="num">
                    <Users size={13} />
                    {t(lang, 'participantsLabel', { n: row.participantIds.length })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Soft-Delete Trash Section */}
      {deletedExpenses.length > 0 && (
        <div className="surface-card trash-card" id="trash-section">
          <button
            id="btn-toggle-trash"
            type="button"
            className="trash-toggle-header"
            onClick={() => setTrashOpen((v) => !v)}
            aria-expanded={trashOpen}
          >
            <span className="trash-toggle-left">
              <Trash2 size={15} />
              <span>{t(lang, 'trashTitle')}</span>
              <span className="badge badge-neutral num">{deletedExpenses.length}</span>
            </span>
            {trashOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
          </button>

          {trashOpen && (
            <>
              <div className="trash-list">
                {deletedExpenses.map((item) => {
                  const payerName = namesMap.get(item.payerId) || item.payerId;
                  const deletedActor = item.deletedBy || t(lang, 'deletedUnknownActor');
                  const deletedTime = formatLocalDateTime(item.deletedAt);
                  return (
                    <div key={item.id} className="trash-item" id={`trash-item-${item.id}`}>
                      <div className="trash-item-info">
                        <div className="trash-item-title">{item.description}</div>
                        <div className="trash-item-meta num">
                          <span>{formatMoney(item.originalAmountMinor, item.originalCurrency)}</span>
                          <span>·</span>
                          <span>{item.date}</span>
                          <span>·</span>
                          <span>{t(lang, 'paidByLabel', { name: payerName })}</span>
                          <span>·</span>
                          <span>
                            {t(lang, 'deletedByMeta', { name: deletedActor })}
                            {deletedTime ? ` (${deletedTime})` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="trash-actions">
                        <button
                          id={`btn-restore-${item.id}`}
                          type="button"
                          className="btn btn-soft btn-sm"
                          disabled={isRevoked}
                          onClick={() => onRestoreExpense && onRestoreExpense(item)}
                        >
                          <RotateCcw size={13} />
                          {t(lang, 'restoreBtn')}
                        </button>
                        <button
                          id={`btn-purge-${item.id}`}
                          type="button"
                          className="btn btn-danger btn-sm"
                          disabled={isRevoked}
                          onClick={() =>
                            setConfirmDialog({
                              tone: 'danger',
                              title: t(lang, 'confirmPurgeExpenseTitle'),
                              summaryLines: [
                                { label: t(lang, 'colExpense'), value: item.description },
                                {
                                  label: t(lang, 'colAmount'),
                                  value: formatMoney(item.originalAmountMinor, item.originalCurrency),
                                },
                              ],
                              warnings: [
                                t(lang, 'purgeConfirm', { desc: item.description }),
                                t(lang, 'warnUnverifiedIdentity'),
                              ],
                              confirmLabel: t(lang, 'purgeBtn'),
                              onConfirm: () => {
                                setConfirmDialog(null);
                                onPurgeExpense && onPurgeExpense(item);
                              },
                            })
                          }
                        >
                          <Trash2 size={13} />
                          {t(lang, 'purgeBtn')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="trash-footer">
                <button
                  id="btn-empty-trash"
                  type="button"
                  className="btn btn-danger btn-sm"
                  disabled={isRevoked}
                  onClick={() =>
                    setConfirmDialog({
                      tone: 'danger',
                      title: t(lang, 'confirmEmptyTrashTitle'),
                      summaryLines: [
                        { label: t(lang, 'trashTitle'), value: String(deletedExpenses.length) },
                      ],
                      warnings: [
                        t(lang, 'emptyTrashConfirm', { n: deletedExpenses.length }),
                        t(lang, 'warnUnverifiedIdentity'),
                      ],
                      confirmLabel: t(lang, 'emptyTrashBtn'),
                      onConfirm: () => {
                        setConfirmDialog(null);
                        onEmptyTrash && onEmptyTrash();
                      },
                    })
                  }
                >
                  <Trash2 size={13} />
                  {t(lang, 'emptyTrashBtn')}
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <button
        id="btn-add-expense-mobile"
        type="button"
        className="mobile-fab"
        disabled={isRevoked}
        onClick={onAddExpense}
      >
        <Plus size={19} />
        {t(lang, 'addExpense')}
      </button>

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
