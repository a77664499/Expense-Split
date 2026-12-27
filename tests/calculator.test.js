import { describe, expect, it } from 'vitest';
import {
  applyServiceCharge,
  buildActivityReport,
  calculateBalances,
  generateCoordinatorTransfers,
  generateDirectMinimalTransfers,
  resolveExpenseBaseMinor,
  splitExpense,
  suggestCoordinator,
  validateProxyRules,
} from '../src/core/calculator.js';

describe('Calculator — exact user 20261118 DINNER dataset', () => {
  const model = {
    activity: {
      id: 'act_20261118',
      name: '20261118 DINNER',
      date: '2026-11-18',
      baseCurrency: 'HKD',
      coordinatorPersonId: 'karina',
      settlementMode: 'coordinator',
    },
    people: [
      { id: 'alice', name: 'Alice', order: 1 },
      { id: 'mandy', name: 'Mandy', order: 2 },
      { id: 'karan', name: 'Karan', order: 3 },
      { id: 'lisa', name: 'Lisa', order: 4 },
      { id: 'karina', name: 'Karina', order: 5 },
      { id: 'george', name: 'George', order: 6 },
      { id: 'mamta', name: 'Mamta', order: 7 },
      { id: 'stephen', name: 'Stephen', order: 8 },
    ],
    expenses: [
      {
        id: 'taxiA',
        date: '2026-11-18',
        description: 'Taxi A - From DB To TST',
        originalCurrency: 'HKD',
        originalAmountMinor: 20000,
        payerId: 'alice',
        participantIds: ['alice', 'karan', 'stephen'],
      },
      {
        id: 'taxiB',
        date: '2026-11-18',
        description: 'Taxi B - From DB To TST',
        originalCurrency: 'HKD',
        originalAmountMinor: 20000,
        payerId: 'karina',
        participantIds: ['mandy', 'lisa', 'karina', 'mamta'],
      },
      {
        id: 'dinner',
        date: '2026-11-18',
        description: 'Dinner',
        originalCurrency: 'HKD',
        originalAmountMinor: 303800,
        payerId: 'karina',
        participantIds: ['alice', 'mandy', 'karan', 'lisa', 'karina', 'george', 'mamta'],
      },
      {
        id: 'taxiBack',
        date: '2026-11-18',
        description: 'Taxi - Back to DB',
        originalCurrency: 'HKD',
        originalAmountMinor: 20000,
        payerId: 'alice',
        participantIds: ['karan', 'lisa', 'mamta', 'alice'],
      },
    ],
    proxyRules: [{ coveredPersonId: 'george', proxyPayerId: 'karina' }],
    fxRates: {},
  };

  it('reconciles Alice, George, and Karina exactly matching Google Sheet report', () => {
    const result = calculateBalances(model);
    const byId = Object.fromEntries(result.balances.map((b) => [b.personId, b]));

    expect(result.totalBaseMinor).toBe(363800);
    // Alice: 66.67 (Taxi A payer gets +1c remainder) + 434.00 (Dinner) + 50.00 (Taxi Back) = 550.67
    expect(byId.alice.originalShareMinor).toBe(55067);
    expect(byId.alice.paidMinor).toBe(40000);
    expect(byId.alice.netMinor).toBe(-15067);

    // George covered by Karina
    expect(byId.george.originalShareMinor).toBe(43400);
    expect(byId.george.finalResponsibilityMinor).toBe(0);
    expect(byId.george.netMinor).toBe(0);
    expect(byId.george.proxyPayerId).toBe('karina');

    // Karina: 50.00 + 434.00 + George's 434.00 = 918.00
    expect(byId.karina.finalResponsibilityMinor).toBe(91800);
    expect(byId.karina.paidMinor).toBe(323800);
    expect(byId.karina.netMinor).toBe(232000);

    // Coordinator suggestion & reconciliation
    expect(suggestCoordinator(result.balances)).toBe('karina');
    const settlement = generateCoordinatorTransfers(result.balances, 'karina');
    expect(settlement.differenceMinor).toBe(0);
    expect(settlement.collectedMinor).toBe(232000);
    expect(settlement.paidOutMinor).toBe(0);
  });

  it('produces valid direct minimal transfers summing to zero residual', () => {
    const report = buildActivityReport(model, { settlementMode: 'direct' });
    expect(report.summary.reconciled).toBe(true);
    expect(report.transferRows.length).toBeLessThanOrEqual(model.people.length - 1);
  });
});

describe('Calculator — multi-currency, service charge, and overrides', () => {
  it('converts RMB -> HKD using activity FX rate', () => {
    const res = resolveExpenseBaseMinor(
      { originalCurrency: 'RMB', originalAmountMinor: 10000, serviceChargeBps: 0 },
      'HKD',
      { RMB: 1.08 },
    );
    expect(res.baseAmountMinor).toBe(10800);
    expect(res.effectiveRate).toBe(1.08);
  });

  it('converts JPY (0 decimals) -> HKD (2 decimals)', () => {
    const res = resolveExpenseBaseMinor(
      { originalCurrency: 'JPY', originalAmountMinor: 3200, serviceChargeBps: 0 },
      'HKD',
      { JPY: 0.051 },
    );
    expect(res.baseAmountMinor).toBe(16320); // HKD 163.20
  });

  it('applies +10% service charge and -10% discount', () => {
    expect(applyServiceCharge(10000, 1000)).toBe(11000);
    expect(applyServiceCharge(10000, -1000)).toBe(9000);
  });

  it('prefers settledBaseMinor card charge override over FX rate', () => {
    const res = resolveExpenseBaseMinor(
      {
        originalCurrency: 'RMB',
        originalAmountMinor: 79600,
        settledBaseMinor: 86800,
        fxRateOverride: 1.2,
      },
      'HKD',
      { RMB: 1.08 },
    );
    expect(res.baseAmountMinor).toBe(86800);
    expect(res.overrideType).toBe('settled');
    expect(res.usedOverride).toBe(true);
  });

  it('uses per-expense fxRateOverride when no settledBaseMinor is set', () => {
    const res = resolveExpenseBaseMinor(
      { originalCurrency: 'RMB', originalAmountMinor: 10000, fxRateOverride: 1.1 },
      'HKD',
      { RMB: 1.08 },
    );
    expect(res.baseAmountMinor).toBe(11000);
    expect(res.overrideType).toBe('fx');
  });
});

describe('Calculator — splitting modes & proxy validation', () => {
  it('handles equal split remainder prioritizing payer', () => {
    const shares = splitExpense(100, ['a', 'b', 'c'], 'b');
    expect(shares.find((s) => s.personId === 'b').shareMinor).toBe(34);
    expect(shares.find((s) => s.personId === 'a').shareMinor).toBe(33);
    expect(shares.find((s) => s.personId === 'c').shareMinor).toBe(33);
  });

  it('handles weighted split with largest remainder reconciliation', () => {
    const shares = splitExpense(1000, ['a', 'b', 'c'], 'a', {
      splitMode: 'weights',
      weights: { a: 2, b: 1, c: 1 },
    });
    expect(shares.reduce((sum, s) => sum + s.shareMinor, 0)).toBe(1000);
    expect(shares.find((s) => s.personId === 'a').shareMinor).toBe(500);
    expect(shares.find((s) => s.personId === 'b').shareMinor).toBe(250);
  });

  it('scales exact shares proportionally when converted from foreign currency', () => {
    const shares = splitExpense(10800, ['a', 'b'], 'a', {
      splitMode: 'exact',
      exactSharesMinor: { a: 7000, b: 3000 }, // RMB 70 + 30 = RMB 100 -> HKD 108
    });
    expect(shares.find((s) => s.personId === 'a').shareMinor).toBe(7560);
    expect(shares.find((s) => s.personId === 'b').shareMinor).toBe(3240);
  });

  it('supports proxy chains and rejects cycles', () => {
    const people = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(() =>
      validateProxyRules(people, [
        { coveredPersonId: 'a', proxyPayerId: 'b' },
        { coveredPersonId: 'b', proxyPayerId: 'c' },
      ]),
    ).not.toThrow();

    expect(() =>
      validateProxyRules(people, [
        { coveredPersonId: 'a', proxyPayerId: 'b' },
        { coveredPersonId: 'b', proxyPayerId: 'a' },
      ]),
    ).toThrow(/cycle/i);
  });

  it('matches exact opposing pairs first in direct minimal transfers', () => {
    const balances = [
      { personId: 'd1', netMinor: -1000 },
      { personId: 'd2', netMinor: -500 },
      { personId: 'c1', netMinor: 1000 },
      { personId: 'c2', netMinor: 500 },
    ];
    const result = generateDirectMinimalTransfers(balances);
    expect(result.transfers).toHaveLength(2);
    expect(result.totalMovedMinor).toBe(1500);
  });

  it('computes accurate weight tiers, null perPersonMinor, and remark for weighted breakfast split', () => {
    const weightedModel = {
      activity: {
        id: 'act_w',
        name: 'SZ Breakfast',
        date: '2026-12-28',
        baseCurrency: 'HKD',
        settlementMode: 'coordinator',
      },
      people: [
        { id: 'stephen', name: 'stephen', order: 1 },
        { id: 'helen', name: 'helen', order: 2 },
        { id: 'peter', name: 'peter', order: 3 },
        { id: 'tom', name: 'tom', order: 4 },
        { id: 'c1', name: 'child 1', order: 5 },
        { id: 'c2', name: 'Child 2', order: 6 },
      ],
      expenses: [
        {
          id: 'bf',
          date: '2026-12-28',
          description: '早餐',
          remark: '小朋友半價',
          originalCurrency: 'RMB',
          originalAmountMinor: 30000,
          settledBaseMinor: 35067,
          payerId: 'peter',
          participantIds: ['stephen', 'helen', 'peter', 'tom', 'c1', 'c2'],
          splitMode: 'weights',
          weights: { stephen: 1, helen: 1, peter: 1, tom: 1, c1: 0.5, c2: 0.5 },
        },
      ],
      proxyRules: [],
      fxRates: {},
    };

    const report = buildActivityReport(weightedModel);
    expect(report.summary.reconciled).toBe(true);
    const row = report.expenseRows[0];
    expect(row.perPersonMinor).toBeNull();
    expect(row.remark).toBe('小朋友半價');
    expect(row.totalWeight).toBe(5);
    expect(row.weightTiers).toHaveLength(2);
    expect(row.weightTiers[0].weight).toBe(1);
    expect(row.weightTiers[0].count).toBe(4);
    expect(row.weightTiers[1].weight).toBe(0.5);
    expect(row.weightTiers[1].count).toBe(2);
    expect(row.weightTiers[1].minShareMinor).toBe(3507);
    expect(row.allocationDetails.reduce((s, a) => s + a.shareMinor, 0)).toBe(35067);
    expect(row.allocationDetails.find((a) => a.personId === 'c1').weight).toBe(0.5);
  });

  it('allows one proxy payer (stephen) to cover multiple family members (helen, child 1, Child 2)', () => {
    const familyModel = {
      activity: {
        id: 'act_family',
        name: 'Family Trip',
        date: '2026-12-28',
        baseCurrency: 'HKD',
        coordinatorPersonId: 'peter',
        settlementMode: 'coordinator',
      },
      people: [
        { id: 'stephen', name: 'stephen', order: 1 },
        { id: 'helen', name: 'helen', order: 2 },
        { id: 'peter', name: 'peter', order: 3 },
        { id: 'tom', name: 'tom', order: 4 },
        { id: 'c1', name: 'child 1', order: 5 },
        { id: 'c2', name: 'Child 2', order: 6 },
      ],
      expenses: [
        {
          id: 'bf',
          date: '2026-12-28',
          description: '早餐',
          originalCurrency: 'RMB',
          originalAmountMinor: 30000,
          settledBaseMinor: 35067,
          payerId: 'peter',
          participantIds: ['stephen', 'helen', 'peter', 'tom', 'c1', 'c2'],
          splitMode: 'weights',
          weights: { stephen: 1, helen: 1, peter: 1, tom: 1, c1: 0.5, c2: 0.5 },
        },
      ],
      proxyRules: [
        { coveredPersonId: 'helen', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c1', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c2', proxyPayerId: 'stephen' },
      ],
      fxRates: {},
    };

    const report = buildActivityReport(familyModel);
    expect(report.summary.reconciled).toBe(true);
    const byId = Object.fromEntries(report.balanceRows.map((r) => [r.personId, r]));

    expect(byId.stephen.coveredPersonIds).toEqual(['helen', 'c1', 'c2']);
    expect(byId.stephen.coveredPersonNames).toEqual(['helen', 'child 1', 'Child 2']);
    const expectedFamilyShare =
      byId.stephen.originalShareMinor +
      byId.helen.originalShareMinor +
      byId.c1.originalShareMinor +
      byId.c2.originalShareMinor;
    expect(byId.stephen.finalResponsibilityMinor).toBe(expectedFamilyShare);
    expect(byId.stephen.netMinor).toBe(-expectedFamilyShare);

    expect(byId.helen.netMinor).toBe(0);
    expect(byId.c1.netMinor).toBe(0);
    expect(byId.c2.netMinor).toBe(0);

    const stephenTransfer = report.transferRows.find((tr) => tr.fromPersonId === 'stephen');
    expect(stephenTransfer).toBeDefined();
    expect(stephenTransfer.toPersonId).toBe('peter');
    expect(stephenTransfer.amountMinor).toBe(expectedFamilyShare);
    expect(stephenTransfer.fromCoveredNames).toEqual(['helen', 'child 1', 'Child 2']);
  });

  it('reconciles 0.7x and 0x child weights accurately with proper weight tiers', () => {
    const base = {
      activity: { id: 'act_kids', name: 'Kids Ratio', date: '2026-12-27', baseCurrency: 'HKD', settlementMode: 'coordinator' },
      people: [
        { id: 'helen', name: 'Helen', order: 1, isChild: false },
        { id: 'stephen', name: 'Stephen', order: 2, isChild: false },
        { id: 'c1', name: 'Child 1', order: 3, isChild: true },
        { id: 'c2', name: 'Child 2', order: 4, isChild: true },
      ],
      proxyRules: [],
      fxRates: {},
    };

    const report07 = buildActivityReport({
      ...base,
      expenses: [
        {
          id: 'e_07',
          date: '2026-12-27',
          description: 'Dinner',
          originalCurrency: 'HKD',
          originalAmountMinor: 34000,
          payerId: 'helen',
          participantIds: ['helen', 'stephen', 'c1', 'c2'],
          splitMode: 'weights',
          weights: { helen: 1, stephen: 1, c1: 0.7, c2: 0.7 },
        },
      ],
    });
    expect(report07.summary.reconciled).toBe(true);
    expect(report07.expenseRows[0].totalWeight).toBe(3.4);
    expect(report07.expenseRows[0].weightTiers[0]).toMatchObject({ weight: 1, count: 2, minShareMinor: 10000 });
    expect(report07.expenseRows[0].weightTiers[1]).toMatchObject({ weight: 0.7, count: 2, minShareMinor: 7000 });

    const report0 = buildActivityReport({
      ...base,
      expenses: [
        {
          id: 'e_free',
          date: '2026-12-27',
          description: 'Free Kids Meal',
          originalCurrency: 'HKD',
          originalAmountMinor: 20000,
          payerId: 'helen',
          participantIds: ['helen', 'stephen', 'c1', 'c2'],
          splitMode: 'weights',
          weights: { helen: 1, stephen: 1, c1: 0, c2: 0 },
        },
      ],
    });
    expect(report0.summary.reconciled).toBe(true);
    const byId = Object.fromEntries(report0.balanceRows.map((b) => [b.personId, b]));
    expect(byId.helen.originalShareMinor).toBe(10000);
    expect(byId.stephen.originalShareMinor).toBe(10000);
    expect(byId.c1.originalShareMinor).toBe(0);
    expect(byId.c2.originalShareMinor).toBe(0);
  });
});
