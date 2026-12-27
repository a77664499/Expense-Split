import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, ReceiptText, RotateCcw, Trash2, Users } from 'lucide-react';
import { t } from '../i18n/translations.js';
import { formatMoney } from '../core/currencies.js';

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
  deletedExpenses = [],
  people = [],
  onRestoreExpense,
  onPurgeExpense,
  onEmptyTrash,
}) {
  const [trashOpen, setTrashOpen] = useState(false);
  const baseCurrency = report.summary.baseCurrency;
  const rows = [...report.expenseRows].sort(
    (a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')),
  );
  const displayTotal = selectedDate ? report.summary.filteredTotalBaseMinor : report.summary.totalBaseMinor;
  const namesMap = useMemo(() => new Map((people || []).map((p) => [p.id, p.name])), [people]);

  return (
    <div className="animate-in">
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
          onClick={onAddExpense}
        >
          <Plus size={18} />
          {t(lang, 'addExpense')}
        </button>
      </div>

      {report.expenseDates.length > 1 && (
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
                      <td style={{ maxWidth: 240, fontSize: 12.5, color: 'var(--ink-600)' }}>
                        {row.participantNames.join(', ')}
                      </td>
                      <td className="align-right num" style={{ whiteSpace: 'nowrap', color: 'var(--ink-700)' }}>
                        {formatMoney(row.perPersonMinor, baseCurrency)}
                        {row.hasRounding && <span style={{ color: 'var(--ink-400)' }}>*</span>}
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
                <div className="exp-card-bottom">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <span className="num">{row.date}</span>
                    <span>·</span>
                    <span>{t(lang, 'paidByLabel', { name: row.payerName })}</span>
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
                  const deletedTime = String(item.deletedAt || '').slice(5, 16).replace('T', ' ');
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
                          onClick={() => onRestoreExpense && onRestoreExpense(item)}
                        >
                          <RotateCcw size={13} />
                          {t(lang, 'restoreBtn')}
                        </button>
                        <button
                          id={`btn-purge-${item.id}`}
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => {
                            if (window.confirm(t(lang, 'purgeConfirm', { desc: item.description }))) {
                              onPurgeExpense && onPurgeExpense(item);
                            }
                          }}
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
                  onClick={() => {
                    if (window.confirm(t(lang, 'emptyTrashConfirm', { n: deletedExpenses.length }))) {
                      onEmptyTrash && onEmptyTrash();
                    }
                  }}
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
        onClick={onAddExpense}
      >
        <Plus size={19} />
        {t(lang, 'addExpense')}
      </button>
    </div>
  );
}
