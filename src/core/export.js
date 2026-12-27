import { formatMoney, minorToMajorNumber } from './currencies.js';
import { getLocalIsoDate, normalizeSafeHttpUrl } from './utils.js';

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildWhatsAppSummary(report, model, options = {}) {
  const { lang = 'zh-HK', shareUrl = '', includePaymentInfo = true, isSnapshotBackup = false } = options;
  const isZh = lang === 'zh-HK';
  const base = report.summary.baseCurrency;
  const lines = [];

  lines.push(isZh ? `【${report.summary.name}】夾數結算` : `[${report.summary.name}] Expense Settlement`);
  lines.push(
    isZh
      ? `總開支：${formatMoney(report.summary.totalBaseMinor, base)}（${report.allExpenseRows.length} 筆）`
      : `Total: ${formatMoney(report.summary.totalBaseMinor, base)} (${report.allExpenseRows.length} expenses)`,
  );
  if (report.summary.settlementMode === 'coordinator' && report.summary.coordinatorName) {
    lines.push(
      isZh
        ? `結算模式：大管家集中收付（${report.summary.coordinatorName}）`
        : `Mode: Coordinator Hub (${report.summary.coordinatorName})`,
    );
  } else {
    lines.push(isZh ? '結算模式：點對點最少轉帳' : 'Mode: Direct Minimal Transfers');
  }

  lines.push('');
  lines.push(isZh ? '— 最終轉帳清單 —' : '— Final Transfers —');
  if (report.transferRows.length === 0) {
    lines.push(isZh ? '全部已平數，毋須轉帳！' : 'All settled — no transfers required!');
  } else {
    for (const tr of report.transferRows) {
      const status = tr.isSettled ? (isZh ? ' [已找數]' : ' [Paid]') : '';
      lines.push(
        `• ${tr.fromName} → ${tr.toName}: ${formatMoney(tr.amountMinor, base)}${status}`,
      );
    }
  }

  if (includePaymentInfo && report.transferRows.length > 0) {
    const payees = new Map();
    for (const tr of report.transferRows) {
      const safePaymeUrl = normalizeSafeHttpUrl(tr.toPaymeUrl);
      if ((tr.toFpsId || safePaymeUrl) && !payees.has(tr.toPersonId)) {
        payees.set(tr.toPersonId, { name: tr.toName, fpsId: tr.toFpsId, paymeUrl: safePaymeUrl });
      }
    }
    if (payees.size > 0) {
      lines.push('');
      lines.push(isZh ? '— 收款資料 —' : '— Payment Info —');
      for (const p of payees.values()) {
        const parts = [];
        if (p.fpsId) parts.push(`FPS: ${p.fpsId}`);
        if (p.paymeUrl) parts.push(`PayMe: ${p.paymeUrl}`);
        lines.push(`${p.name}: ${parts.join(' | ')}`);
      }
    }
  }

  lines.push('');
  lines.push(isZh ? '— 每人淨結餘 —' : '— Net Balances —');
  for (const row of report.balanceRows) {
    const proxyNote = row.proxyPayerName
      ? isZh
        ? `（由 ${row.proxyPayerName} 代付）`
        : ` (covered by ${row.proxyPayerName})`
      : '';
    const coversNote = row.coveredPersonNames?.length
      ? isZh
        ? `（已含代付：${row.coveredPersonNames.join('、')}）`
        : ` (covers ${row.coveredPersonNames.join(', ')})`
      : '';
    const netText =
      row.netMinor === 0
        ? isZh
          ? '已平'
          : 'Settled'
        : formatMoney(row.netMinor, base, { signed: true });
    lines.push(`${row.personName}: ${netText}${proxyNote}${coversNote}`);
  }

  if (shareUrl) {
    lines.push('');
    if (isSnapshotBackup) {
      lines.push(
        isZh
          ? `明細及離線備份連結（留喺谷度隨時還原）：${shareUrl}`
          : `Details & offline backup link (keep in chat to restore anytime): ${shareUrl}`,
      );
    } else {
      lines.push(isZh ? `明細及即時協作連結：${shareUrl}` : `Details & live ledger: ${shareUrl}`);
    }
  }

  return lines.join('\n');
}

export function buildReportCsv(report, model) {
  const base = report.summary.baseCurrency;
  const rows = [];

  rows.push(['SplitLedger Activity Report']);
  rows.push(['Activity', report.summary.name]);
  rows.push(['Date', report.summary.date]);
  rows.push(['Settlement Currency', base]);
  rows.push(['Settlement Mode', report.summary.settlementMode === 'coordinator' ? 'Coordinator Hub' : 'Direct Minimal']);
  if (report.summary.settlementMode === 'coordinator') {
    rows.push(['Coordinator', report.summary.coordinatorName]);
  }
  rows.push(['Total Expenses', minorToMajorNumber(report.summary.totalBaseMinor, base).toFixed(2)]);
  rows.push([]);

  rows.push(['Expense Details']);
  rows.push([
    'Date',
    'Description',
    'Remark',
    'Original Currency',
    'Original Amount',
    'Service Charge (%)',
    'FX Rate',
    `Amount (${base})`,
    'Paid By',
    'Participants',
    'Split Mode',
    `Per Person (${base})`,
    `Split Details (${base})`,
  ]);

  const sortedExpenses = [...report.allExpenseRows].sort((a, b) => a.date.localeCompare(b.date));
  const namesMap = new Map((model.people || []).map((p) => [p.id, p.name]));
  for (const exp of sortedExpenses) {
    const mode = exp.splitMode || 'equal';
    const perPersonCell =
      mode === 'equal' && Number.isFinite(exp.perPersonMinor)
        ? minorToMajorNumber(exp.perPersonMinor, base).toFixed(2)
        : '—';
    let splitDetails = '';
    if (mode === 'equal' && Number.isFinite(exp.perPersonMinor)) {
      splitDetails = `${formatMoney(exp.perPersonMinor, base)} / person`;
    } else if (mode === 'weights') {
      splitDetails = (exp.allocations || [])
        .map((a) => {
          const wRaw = Number(exp.weights?.[a.personId] ?? 1);
          const w = Number.isFinite(wRaw) ? Number(wRaw.toFixed(4)) : 1;
          return `${namesMap.get(a.personId) || a.personId} (${w}x): ${minorToMajorNumber(a.shareMinor, base).toFixed(2)}`;
        })
        .join('; ');
    } else if (mode === 'exact') {
      splitDetails = (exp.allocations || [])
        .map((a) => `${namesMap.get(a.personId) || a.personId}: ${minorToMajorNumber(a.shareMinor, base).toFixed(2)}`)
        .join('; ');
    }
    rows.push([
      exp.date,
      exp.description,
      exp.remark || '',
      exp.originalCurrency,
      minorToMajorNumber(exp.grossOriginalMinor, exp.originalCurrency),
      ((exp.serviceChargeBps || 0) / 100).toFixed(2),
      exp.effectiveRate,
      minorToMajorNumber(exp.baseAmountMinor, base).toFixed(2),
      namesMap.get(exp.payerId) || exp.payerId,
      (exp.participantIds || []).map((id) => namesMap.get(id) || id).join(', '),
      mode,
      perPersonCell,
      splitDetails,
    ]);
  }

  rows.push([]);
  rows.push(['Final Balance by Person']);
  rows.push(['Person', 'Original Share', 'Paid', 'Final Responsibility', 'Net Balance', 'Status', 'Proxy Payer', 'Covers']);
  for (const row of report.balanceRows) {
    rows.push([
      row.personName,
      minorToMajorNumber(row.originalShareMinor, base).toFixed(2),
      minorToMajorNumber(row.paidMinor, base).toFixed(2),
      minorToMajorNumber(row.finalResponsibilityMinor, base).toFixed(2),
      minorToMajorNumber(row.netMinor, base).toFixed(2),
      row.status,
      row.proxyPayerName || '',
      (row.coveredPersonNames || []).join(', '),
    ]);
  }

  rows.push([]);
  rows.push(['Final Transfers']);
  rows.push(['From', 'To', `Amount (${base})`, 'Type', 'Settled']);
  for (const tr of report.transferRows) {
    rows.push([
      tr.fromName,
      tr.toName,
      minorToMajorNumber(tr.amountMinor, base).toFixed(2),
      tr.type === 'collect' ? 'Pay coordinator' : tr.type === 'payout' ? 'Coordinator pays' : 'Direct transfer',
      tr.isSettled ? 'Yes' : 'No',
    ]);
  }

  const csvBody = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  return `\uFEFF${csvBody}`;
}

export function exportActivityJson(model) {
  return JSON.stringify(
    {
      schema: 'splitledger-backup-v1',
      exportedAt: new Date().toISOString(),
      activity: model.activity,
      people: model.people,
      expenses: model.expenses,
      deletedExpenses: model.deletedExpenses || [],
      proxyRules: model.proxyRules,
      groups: model.groups || [],
      fxRates: model.fxRates,
      settledTransfers: model.settledTransfers || {},
    },
    null,
    2,
  );
}

export function parseActivityJson(jsonStr) {
  const data = JSON.parse(jsonStr);
  if (!data || typeof data !== 'object' || !data.activity || !data.activity.name) {
    throw new Error('Missing activity metadata.');
  }
  if (!Array.isArray(data.people)) {
    throw new Error('Invalid people list.');
  }
  if (!Array.isArray(data.expenses)) {
    throw new Error('Invalid expenses list.');
  }
  return {
    activity: {
      name: String(data.activity.name),
      date: String(data.activity.date || getLocalIsoDate()),
      baseCurrency: String(data.activity.baseCurrency || data.activity.currency || 'HKD').toUpperCase(),
      coordinatorPersonId: String(data.activity.coordinatorPersonId || ''),
      settlementMode: data.activity.settlementMode === 'direct' ? 'direct' : 'coordinator',
    },
    people: data.people.map((p, idx) => ({
      id: String(p.id || `person_${idx}`),
      name: String(p.name || '').trim(),
      order: Number.isFinite(Number(p.order)) ? Number(p.order) : idx + 1,
      fpsId: String(p.fpsId || ''),
      paymeUrl: normalizeSafeHttpUrl(p.paymeUrl),
      isChild: Boolean(p.isChild),
    })).filter((p) => p.name),
    expenses: data.expenses,
    deletedExpenses: Array.isArray(data.deletedExpenses) ? data.deletedExpenses : [],
    proxyRules: Array.isArray(data.proxyRules) ? data.proxyRules : [],
    groups: Array.isArray(data.groups) ? data.groups : [],
    fxRates: data.fxRates && typeof data.fxRates === 'object' ? data.fxRates : {},
    settledTransfers: data.settledTransfers && typeof data.settledTransfers === 'object' ? data.settledTransfers : {},
  };
}

export function triggerTextDownload(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
