import { getCurrencyMeta, getDefaultRatesForBase, roundRate } from './currencies.js';

export function applyServiceCharge(amountMinor, serviceChargeBps = 0) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error('Amount must be a positive integer in minor units.');
  }
  const bps = Number(serviceChargeBps || 0);
  if (!Number.isFinite(bps) || bps <= -10000) {
    throw new Error('Invalid service charge basis points.');
  }
  const adjusted = Math.round((amountMinor * (10000 + bps)) / 10000);
  if (!Number.isSafeInteger(adjusted) || adjusted <= 0) {
    throw new Error('Adjusted amount must be positive.');
  }
  return adjusted;
}

export function resolveExpenseBaseMinor(expense, baseCurrency = 'HKD', fxRates = {}) {
  const baseCode = String(baseCurrency || 'HKD').toUpperCase();
  const originalCurrency = String(expense.originalCurrency || expense.currency || baseCode).toUpperCase();
  const rawOriginalMinor = expense.originalAmountMinor ?? expense.amountMinor;

  if (!Number.isSafeInteger(rawOriginalMinor) || rawOriginalMinor <= 0) {
    throw new Error('Amount must be a positive integer in minor units.');
  }

  const serviceChargeBps = Number(expense.serviceChargeBps || 0);
  const grossOriginalMinor = serviceChargeBps ? applyServiceCharge(rawOriginalMinor, serviceChargeBps) : rawOriginalMinor;

  const origMeta = getCurrencyMeta(originalCurrency);
  const baseMeta = getCurrencyMeta(baseCode);

  if (Number.isSafeInteger(expense.settledBaseMinor) && expense.settledBaseMinor > 0) {
    const grossOriginalMajor = grossOriginalMinor / 10 ** origMeta.decimals;
    const baseMajor = expense.settledBaseMinor / 10 ** baseMeta.decimals;
    return {
      originalCurrency,
      originalAmountMinor: rawOriginalMinor,
      grossOriginalMinor,
      baseCurrency: baseCode,
      baseAmountMinor: expense.settledBaseMinor,
      effectiveRate: grossOriginalMajor > 0 ? roundRate(baseMajor / grossOriginalMajor) : 1,
      usedOverride: true,
      overrideType: 'settled',
    };
  }

  if (originalCurrency === baseCode) {
    return {
      originalCurrency,
      originalAmountMinor: rawOriginalMinor,
      grossOriginalMinor,
      baseCurrency: baseCode,
      baseAmountMinor: grossOriginalMinor,
      effectiveRate: 1,
      usedOverride: false,
      overrideType: null,
    };
  }

  const hasCustomRate = Number.isFinite(Number(expense.fxRateOverride)) && Number(expense.fxRateOverride) > 0;
  const fallbackRates = getDefaultRatesForBase(baseCode);
  const candidateRate = hasCustomRate
    ? Number(expense.fxRateOverride)
    : Number(fxRates?.[originalCurrency] ?? fallbackRates[originalCurrency]);

  if (!Number.isFinite(candidateRate) || candidateRate <= 0) {
    throw new Error(`Missing exchange rate for ${originalCurrency} to ${baseCode}.`);
  }

  const grossOriginalMajor = grossOriginalMinor / 10 ** origMeta.decimals;
  const convertedMinor = Math.round(grossOriginalMajor * candidateRate * 10 ** baseMeta.decimals);
  if (!Number.isSafeInteger(convertedMinor) || convertedMinor <= 0) {
    throw new Error('Converted base amount must be positive.');
  }

  return {
    originalCurrency,
    originalAmountMinor: rawOriginalMinor,
    grossOriginalMinor,
    baseCurrency: baseCode,
    baseAmountMinor: convertedMinor,
    effectiveRate: candidateRate,
    usedOverride: hasCustomRate,
    overrideType: hasCustomRate ? 'fx' : null,
  };
}

function allocateByLargestRemainder(totalMinor, items, payerId) {
  const sumUnits = items.reduce((sum, item) => sum + item.units, 0);
  if (sumUnits <= 0) {
    throw new Error('Allocation weights or amounts must sum to more than 0.');
  }

  const raw = items.map((item, idx) => {
    const exact = (totalMinor * item.units) / sumUnits;
    const floored = Math.floor(exact);
    return {
      personId: item.personId,
      idx,
      floored,
      fraction: exact - floored,
    };
  });

  const assigned = raw.reduce((sum, row) => sum + row.floored, 0);
  const remainder = totalMinor - assigned;

  const sortedForRemainder = [...raw].sort((a, b) => {
    if (Math.abs(b.fraction - a.fraction) > 1e-12) return b.fraction - a.fraction;
    const aIsPayer = a.personId === payerId ? 0 : 1;
    const bIsPayer = b.personId === payerId ? 0 : 1;
    if (aIsPayer !== bIsPayer) return aIsPayer - bIsPayer;
    return a.idx - b.idx;
  });

  const extraSet = new Set(sortedForRemainder.slice(0, remainder).map((row) => row.personId));

  return raw.map((row) => {
    const adj = extraSet.has(row.personId) ? 1 : 0;
    return {
      personId: row.personId,
      shareMinor: row.floored + adj,
      roundingAdjustmentMinor: adj,
    };
  });
}

export function splitExpense(baseAmountMinor, participantIds, payerId, options = {}) {
  if (!Number.isSafeInteger(baseAmountMinor) || baseAmountMinor <= 0) {
    throw new Error('Amount must be a positive integer in minor units.');
  }
  if (!Array.isArray(participantIds) || participantIds.length === 0) {
    throw new Error('At least one participant is required.');
  }
  const uniqueIds = [...new Set(participantIds)];
  if (uniqueIds.length !== participantIds.length) {
    throw new Error('Participants must be unique.');
  }

  const mode = options.splitMode || 'equal';

  if (mode === 'weights') {
    const weights = options.weights || {};
    const items = participantIds.map((personId) => {
      const w = Number(weights[personId] ?? 1);
      if (!Number.isFinite(w) || w < 0) {
        throw new Error('Weights must be non-negative numbers.');
      }
      return { personId, units: w };
    });
    return allocateByLargestRemainder(baseAmountMinor, items, payerId);
  }

  if (mode === 'exact') {
    const exactSharesMinor = options.exactSharesMinor || {};
    const items = participantIds.map((personId) => {
      const val = Number(exactSharesMinor[personId] ?? 0);
      if (!Number.isSafeInteger(val) || val < 0) {
        throw new Error('Exact shares must be non-negative integers in minor units.');
      }
      return { personId, units: val };
    });
    const sumExact = items.reduce((sum, item) => sum + item.units, 0);
    if (sumExact <= 0) {
      throw new Error('Exact shares must sum to more than 0.');
    }
    if (sumExact === baseAmountMinor) {
      return items.map((item) => ({
        personId: item.personId,
        shareMinor: item.units,
        roundingAdjustmentMinor: 0,
      }));
    }
    // Scale proportionally (e.g., exact shares entered in foreign currency or slightly off after FX/service charge)
    return allocateByLargestRemainder(baseAmountMinor, items, payerId);
  }

  // Default: equal split preserving exact Google Apps Script remainder rule (extras start with payerId)
  const base = Math.floor(baseAmountMinor / participantIds.length);
  const remainder = baseAmountMinor - base * participantIds.length;
  const remainderOrder = participantIds.includes(payerId)
    ? [payerId, ...participantIds.filter((id) => id !== payerId)]
    : [...participantIds];
  const extras = new Set(remainderOrder.slice(0, remainder));

  return participantIds.map((personId) => ({
    personId,
    shareMinor: base + (extras.has(personId) ? 1 : 0),
    roundingAdjustmentMinor: extras.has(personId) ? 1 : 0,
  }));
}

export function validateProxyRules(people, proxyRules) {
  const personIds = new Set(people.map((person) => person.id));
  const byCovered = new Map();
  for (const rule of proxyRules || []) {
    if (!personIds.has(rule.coveredPersonId) || !personIds.has(rule.proxyPayerId)) {
      throw new Error('Proxy rule references an unknown person.');
    }
    if (rule.coveredPersonId === rule.proxyPayerId) {
      throw new Error('A person cannot be their own proxy payer.');
    }
    if (byCovered.has(rule.coveredPersonId)) {
      throw new Error('A covered person can have only one proxy payer.');
    }
    byCovered.set(rule.coveredPersonId, rule.proxyPayerId);
  }

  for (const personId of personIds) {
    const seen = new Set();
    let current = personId;
    while (byCovered.has(current)) {
      if (seen.has(current)) {
        throw new Error('Proxy payment cycle detected.');
      }
      seen.add(current);
      current = byCovered.get(current);
    }
  }
  return byCovered;
}

export function calculateBalances(model, options = {}) {
  const { allowInvalidExpenses = false } = options;
  const baseCurrency = String(model.activity?.baseCurrency || model.activity?.currency || 'HKD').toUpperCase();
  const fxRates = model.fxRates || {};
  const people = [...(model.people || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  const balancesMap = new Map(
    people.map((person) => [
      person.id,
      {
        personId: person.id,
        originalShareMinor: 0,
        paidMinor: 0,
        finalResponsibilityMinor: 0,
        netMinor: 0,
        proxyPayerId: null,
        coveredPersonIds: [],
      },
    ]),
  );

  const resolvedExpenses = [];
  const flaggedExpenses = [];
  let totalBaseMinor = 0;

  for (const expense of model.expenses || []) {
    let resolved;
    let allocations;
    if (allowInvalidExpenses) {
      try {
        if (!balancesMap.has(expense.payerId)) {
          throw new Error(`Expense payer is unknown: ${expense.payerId}`);
        }
        resolved = resolveExpenseBaseMinor(expense, baseCurrency, fxRates);
        allocations = splitExpense(resolved.baseAmountMinor, expense.participantIds, expense.payerId, {
          splitMode: expense.splitMode || 'equal',
          weights: expense.weights,
          exactSharesMinor: expense.exactSharesMinor,
        });
        for (const allocation of allocations) {
          if (!balancesMap.has(allocation.personId)) {
            throw new Error(`Expense participant is unknown: ${allocation.personId}`);
          }
        }
      } catch (err) {
        const msg = err?.message || String(err);
        const rawMinor = Number(expense.originalAmountMinor ?? expense.amountMinor);
        let flagReason = 'invalid_expense';
        if (!Number.isSafeInteger(rawMinor) || rawMinor <= 0) {
          flagReason = 'zero_amount';
        } else if (/Converted base amount|Adjusted amount/i.test(msg)) {
          flagReason = 'converted_zero';
        }
        flaggedExpenses.push({
          ...expense,
          flagReason,
          flagError: msg,
        });
        continue;
      }
    } else {
      if (!balancesMap.has(expense.payerId)) {
        throw new Error(`Expense payer is unknown: ${expense.payerId}`);
      }
      resolved = resolveExpenseBaseMinor(expense, baseCurrency, fxRates);
      allocations = splitExpense(resolved.baseAmountMinor, expense.participantIds, expense.payerId, {
        splitMode: expense.splitMode || 'equal',
        weights: expense.weights,
        exactSharesMinor: expense.exactSharesMinor,
      });
      for (const allocation of allocations) {
        if (!balancesMap.has(allocation.personId)) {
          throw new Error(`Expense participant is unknown: ${allocation.personId}`);
        }
      }
    }

    balancesMap.get(expense.payerId).paidMinor += resolved.baseAmountMinor;
    totalBaseMinor += resolved.baseAmountMinor;

    for (const allocation of allocations) {
      balancesMap.get(allocation.personId).originalShareMinor += allocation.shareMinor;
    }

    const participantCount = expense.participantIds.length;
    const splitMode = expense.splitMode || 'equal';
    const shareValues = allocations.map((a) => a.shareMinor);
    const minShareMinor = Math.min(...shareValues);
    const maxShareMinor = Math.max(...shareValues);
    const perPersonMinor = splitMode === 'equal' ? Math.floor(resolved.baseAmountMinor / participantCount) : null;

    let totalWeight = null;
    let weightTiers = [];
    if (splitMode === 'weights') {
      const tierMap = new Map();
      let sumW = 0;
      for (const allocation of allocations) {
        const rawW = Number(expense.weights?.[allocation.personId] ?? 1);
        const w = Number.isFinite(rawW) ? Number(rawW.toFixed(4)) : 1;
        sumW += w;
        if (!tierMap.has(w)) {
          tierMap.set(w, {
            weight: w,
            count: 0,
            minShareMinor: allocation.shareMinor,
            maxShareMinor: allocation.shareMinor,
            personIds: [],
          });
        }
        const tier = tierMap.get(w);
        tier.count += 1;
        tier.minShareMinor = Math.min(tier.minShareMinor, allocation.shareMinor);
        tier.maxShareMinor = Math.max(tier.maxShareMinor, allocation.shareMinor);
        tier.personIds.push(allocation.personId);
      }
      totalWeight = Number(sumW.toFixed(4));
      weightTiers = [...tierMap.values()]
        .sort((a, b) => b.weight - a.weight)
        .map((tier) => ({
          ...tier,
          sampleShareMinor: tier.minShareMinor,
          hasRounding: tier.minShareMinor !== tier.maxShareMinor,
        }));
    }

    resolvedExpenses.push({
      ...expense,
      ...resolved,
      remark: String(expense.remark || '').trim(),
      allocations,
      perPersonMinor,
      minShareMinor,
      maxShareMinor,
      totalWeight,
      weightTiers,
      hasRounding: splitMode === 'equal'
        ? resolved.baseAmountMinor % participantCount !== 0
        : minShareMinor !== maxShareMinor,
    });
  }

  const proxyMap = validateProxyRules(people, model.proxyRules || []);
  function ultimatePayer(personId) {
    let current = personId;
    while (proxyMap.has(current)) current = proxyMap.get(current);
    return current;
  }

  for (const person of people) {
    const row = balancesMap.get(person.id);
    const responsibleId = ultimatePayer(person.id);
    balancesMap.get(responsibleId).finalResponsibilityMinor += row.originalShareMinor;
    if (responsibleId !== person.id) {
      row.proxyPayerId = responsibleId;
      balancesMap.get(responsibleId).coveredPersonIds.push(person.id);
    }
  }

  for (const row of balancesMap.values()) {
    row.netMinor = row.paidMinor - row.finalResponsibilityMinor;
  }

  const totalNet = [...balancesMap.values()].reduce((sum, row) => sum + row.netMinor, 0);
  if (totalNet !== 0) {
    throw new Error('Balances do not reconcile to zero.');
  }

  return {
    balances: people.map((person) => balancesMap.get(person.id)),
    resolvedExpenses,
    flaggedExpenses,
    totalBaseMinor,
    baseCurrency,
  };
}

export function suggestCoordinator(balances) {
  if (!balances.length) throw new Error('At least one balance is required.');
  return balances.reduce((best, row) => (row.netMinor > best.netMinor ? row : best)).personId;
}

export function generateCoordinatorTransfers(balances, coordinatorId) {
  const coordinator = balances.find((row) => row.personId === coordinatorId);
  if (!coordinator) throw new Error('Coordinator is unknown.');
  const totalNet = balances.reduce((sum, row) => sum + row.netMinor, 0);
  if (totalNet !== 0) throw new Error('Balances do not reconcile to zero.');

  const transfers = [];
  for (const row of balances) {
    if (row.personId !== coordinatorId && row.netMinor < 0) {
      transfers.push({
        fromPersonId: row.personId,
        toPersonId: coordinatorId,
        amountMinor: -row.netMinor,
        type: 'collect',
      });
    }
  }
  for (const row of balances) {
    if (row.personId !== coordinatorId && row.netMinor > 0) {
      transfers.push({
        fromPersonId: coordinatorId,
        toPersonId: row.personId,
        amountMinor: row.netMinor,
        type: 'payout',
      });
    }
  }

  const collectedMinor = transfers
    .filter((row) => row.type === 'collect')
    .reduce((sum, row) => sum + row.amountMinor, 0);
  const paidOutMinor = transfers
    .filter((row) => row.type === 'payout')
    .reduce((sum, row) => sum + row.amountMinor, 0);
  const differenceMinor = collectedMinor - paidOutMinor - coordinator.netMinor;
  if (differenceMinor !== 0) {
    throw new Error('Coordinator settlement does not reconcile.');
  }

  return {
    mode: 'coordinator',
    coordinatorId,
    transfers,
    collectedMinor,
    paidOutMinor,
    totalMovedMinor: collectedMinor + paidOutMinor,
    coordinatorNetMinor: coordinator.netMinor,
    differenceMinor,
  };
}

export function generateDirectMinimalTransfers(balances) {
  const totalNet = balances.reduce((sum, row) => sum + row.netMinor, 0);
  if (totalNet !== 0) throw new Error('Balances do not reconcile to zero.');

  const debtors = balances
    .filter((row) => row.netMinor < 0)
    .map((row) => ({ personId: row.personId, remaining: -row.netMinor }))
    .sort((a, b) => b.remaining - a.remaining);
  const creditors = balances
    .filter((row) => row.netMinor > 0)
    .map((row) => ({ personId: row.personId, remaining: row.netMinor }))
    .sort((a, b) => b.remaining - a.remaining);

  const transfers = [];

  // Pass 1: exact opposing pairs eliminate two nodes in one transfer
  for (const debtor of debtors) {
    if (debtor.remaining === 0) continue;
    const match = creditors.find((c) => c.remaining === debtor.remaining);
    if (match) {
      transfers.push({
        fromPersonId: debtor.personId,
        toPersonId: match.personId,
        amountMinor: debtor.remaining,
        type: 'direct',
      });
      debtor.remaining = 0;
      match.remaining = 0;
    }
  }

  // Pass 2: greedy match largest debtor to largest creditor
  while (true) {
    debtors.sort((a, b) => b.remaining - a.remaining);
    creditors.sort((a, b) => b.remaining - a.remaining);
    const debtor = debtors.find((d) => d.remaining > 0);
    const creditor = creditors.find((c) => c.remaining > 0);
    if (!debtor || !creditor) break;
    const amountMinor = Math.min(debtor.remaining, creditor.remaining);
    transfers.push({
      fromPersonId: debtor.personId,
      toPersonId: creditor.personId,
      amountMinor,
      type: 'direct',
    });
    debtor.remaining -= amountMinor;
    creditor.remaining -= amountMinor;
  }

  const remainingDebt = debtors.reduce((sum, d) => sum + d.remaining, 0);
  const remainingCredit = creditors.reduce((sum, c) => sum + c.remaining, 0);
  if (remainingDebt !== 0 || remainingCredit !== 0) {
    throw new Error('Direct settlement does not reconcile.');
  }

  return {
    mode: 'direct',
    coordinatorId: null,
    transfers,
    totalMovedMinor: transfers.reduce((sum, tr) => sum + tr.amountMinor, 0),
    differenceMinor: 0,
  };
}

export function transferKey(transfer) {
  return `${transfer.type}:${transfer.fromPersonId}->${transfer.toPersonId}:${transfer.amountMinor}`;
}

export function buildActivityReport(model, options = {}) {
  const { expenseDate = '', settlementMode } = options;
  const people = [...(model.people || [])].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const namesMap = new Map(people.map((p) => [p.id, p.name]));
  const personMap = new Map(people.map((p) => [p.id, p]));

  const calc = calculateBalances(model, { allowInvalidExpenses: true });
  const mode = settlementMode || model.activity?.settlementMode || 'coordinator';

  let coordinatorPersonId = model.activity?.coordinatorPersonId || '';
  if (people.length > 0 && !namesMap.has(coordinatorPersonId)) {
    coordinatorPersonId = suggestCoordinator(calc.balances);
  }
  const suggestedCoordinatorId = people.length > 0 ? suggestCoordinator(calc.balances) : '';

  const settlement =
    people.length === 0
      ? { mode, coordinatorId: null, transfers: [], totalMovedMinor: 0, differenceMinor: 0 }
      : mode === 'direct'
        ? generateDirectMinimalTransfers(calc.balances)
        : generateCoordinatorTransfers(calc.balances, coordinatorPersonId);

  const expenseDates = [...new Set(calc.resolvedExpenses.map((e) => e.date))].sort();
  const filteredExpenses = calc.resolvedExpenses
    .map((expense, index) => ({ expense, index }))
    .filter(({ expense }) => !expenseDate || expense.date === expenseDate)
    .sort((a, b) => a.expense.date.localeCompare(b.expense.date) || a.index - b.index)
    .map(({ expense }) => {
      const splitMode = expense.splitMode || 'equal';
      const allocationDetails = (expense.allocations || []).map((a) => {
        const wRaw = Number(expense.weights?.[a.personId] ?? 1);
        return {
          ...a,
          personName: namesMap.get(a.personId) || '',
          weight: splitMode === 'weights' && Number.isFinite(wRaw) ? Number(wRaw.toFixed(4)) : null,
        };
      });
      const weightTiers = (expense.weightTiers || []).map((tier) => ({
        ...tier,
        personNames: tier.personIds.map((id) => namesMap.get(id) || ''),
      }));
      return {
        ...expense,
        payerName: namesMap.get(expense.payerId) || '',
        participantNames: expense.participantIds.map((id) => namesMap.get(id) || ''),
        allocationDetails,
        weightTiers,
      };
    });

  const balanceRows = calc.balances.map((row) => ({
    ...row,
    personName: namesMap.get(row.personId) || '',
    proxyPayerName: row.proxyPayerId ? namesMap.get(row.proxyPayerId) || '' : null,
    coveredPersonNames: row.coveredPersonIds.map((id) => namesMap.get(id) || ''),
    status: row.netMinor > 0 ? 'Receivable' : row.netMinor < 0 ? 'Payable' : 'Settled',
  }));

  const balanceById = new Map(balanceRows.map((row) => [row.personId, row]));
  const transferRows = settlement.transfers.map((tr) => {
    const toPerson = personMap.get(tr.toPersonId) || {};
    const key = transferKey(tr);
    return {
      ...tr,
      key,
      fromName: namesMap.get(tr.fromPersonId) || '',
      toName: namesMap.get(tr.toPersonId) || '',
      fromCoveredNames: balanceById.get(tr.fromPersonId)?.coveredPersonNames || [],
      toCoveredNames: balanceById.get(tr.toPersonId)?.coveredPersonNames || [],
      toFpsId: toPerson.fpsId || '',
      toPaymeUrl: toPerson.paymeUrl || '',
      toPaymentUpdatedAt: toPerson.paymentUpdatedAt || '',
      toPaymentUpdatedBy: toPerson.paymentUpdatedBy || '',
      isSettled: Boolean(model.settledTransfers?.[key]?.paid),
    };
  });

  const totalNetMinor = balanceRows.reduce((sum, row) => sum + row.netMinor, 0);

  const flaggedExpenses = (calc.flaggedExpenses || []).map((e) => ({
    ...e,
    payerName: namesMap.get(e.payerId) || e.payerId,
    participantNames: (e.participantIds || []).map((id) => namesMap.get(id) || id),
  }));

  return {
    summary: {
      activityId: model.activity?.id || '',
      name: model.activity?.name || '',
      date: model.activity?.date || '',
      baseCurrency: calc.baseCurrency,
      totalBaseMinor: calc.totalBaseMinor,
      filteredTotalBaseMinor: filteredExpenses.reduce((sum, e) => sum + e.baseAmountMinor, 0),
      settlementMode: mode,
      coordinatorPersonId,
      coordinatorName: namesMap.get(coordinatorPersonId) || '',
      suggestedCoordinatorId,
      suggestedCoordinatorName: namesMap.get(suggestedCoordinatorId) || '',
      totalNetMinor,
      reconciled: totalNetMinor === 0 && settlement.differenceMinor === 0,
    },
    expenseDates,
    expenseRows: filteredExpenses,
    allExpenseRows: calc.resolvedExpenses,
    flaggedExpenses,
    balanceRows,
    transferRows,
    settlement,
  };
}
