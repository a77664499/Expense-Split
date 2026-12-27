import { describe, expect, it } from 'vitest';
import { buildActivityReport } from '../src/core/calculator.js';
import {
  buildReportCsv,
  buildWhatsAppSummary,
  exportActivityJson,
  parseActivityJson,
} from '../src/core/export.js';

const sampleModel = {
  activity: {
    id: 'act_exp',
    name: 'Hotpot, "Friends" & Drinks',
    date: '2026-12-26',
    baseCurrency: 'HKD',
    coordinatorPersonId: 'karina',
    settlementMode: 'coordinator',
  },
  people: [
    { id: 'karina', name: 'Karina', order: 1, fpsId: '91234567', paymeUrl: 'https://payme.hsbc/karina' },
    { id: 'alice', name: 'Alice', order: 2, fpsId: '', paymeUrl: '' },
  ],
  expenses: [
    {
      id: 'e1',
      date: '2026-12-26',
      description: 'Hotpot, Beef & Veg',
      originalCurrency: 'RMB',
      originalAmountMinor: 50000,
      serviceChargeBps: 1000,
      payerId: 'karina',
      participantIds: ['karina', 'alice'],
      splitMode: 'equal',
    },
  ],
  proxyRules: [],
  fxRates: { RMB: 1.08 },
  settledTransfers: {},
};

describe('Export utilities', () => {
  it('builds bilingual WhatsApp summaries with FPS/PayMe payment info', () => {
    const report = buildActivityReport(sampleModel);
    const zh = buildWhatsAppSummary(report, sampleModel, {
      lang: 'zh-HK',
      shareUrl: 'https://example.com/#r=1&k=2',
      includePaymentInfo: true,
    });
    expect(zh).toContain('夾數結算');
    expect(zh).toContain('Alice → Karina');
    expect(zh).toContain('FPS: 91234567');
    expect(zh).toContain('PayMe: https://payme.hsbc/karina');

    const en = buildWhatsAppSummary(report, sampleModel, {
      lang: 'en',
      includePaymentInfo: false,
    });
    expect(en).toContain('Expense Settlement');
    expect(en).not.toContain('FPS: 91234567');
  });

  it('builds UTF-8 BOM CSV with proper RFC-4180 quote escaping', () => {
    const report = buildActivityReport(sampleModel);
    const csv = buildReportCsv(report, sampleModel);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain('"Hotpot, ""Friends"" & Drinks"');
    expect(csv).toContain('"Hotpot, Beef & Veg"');
    expect(csv).toContain('RMB');
    expect(csv).toContain('594.00'); // 500 * 1.1 * 1.08
  });

  it('roundtrips JSON backup export and parse including deletedExpenses, groups, and isChild', () => {
    const modelWithTrash = {
      ...sampleModel,
      people: [
        { id: 'karina', name: 'Karina', order: 1, fpsId: '91234567', paymeUrl: 'https://payme.hsbc/karina', isChild: false },
        { id: 'alice', name: 'Alice', order: 2, fpsId: '', paymeUrl: '', isChild: true },
      ],
      groups: [
        {
          id: 'grp_adults',
          name: 'Adults',
          memberIds: ['karina', 'alice'],
          linkedProxyPayerId: '',
        },
      ],
      deletedExpenses: [
        {
          id: 'e_trash',
          date: '2026-12-26',
          description: 'Cancelled Ferry',
          originalCurrency: 'HKD',
          originalAmountMinor: 15000,
          payerId: 'alice',
          participantIds: ['alice', 'karina'],
          deletedAt: '2026-12-27T01:00:00.000Z',
          deletedBy: 'Alice',
        },
      ],
    };
    const json = exportActivityJson(modelWithTrash);
    const parsed = parseActivityJson(json);
    expect(parsed.activity.name).toBe(sampleModel.activity.name);
    expect(parsed.people).toHaveLength(2);
    expect(parsed.people[0].isChild).toBe(false);
    expect(parsed.people[1].isChild).toBe(true);
    expect(parsed.expenses).toHaveLength(1);
    expect(parsed.groups).toHaveLength(1);
    expect(parsed.groups[0].name).toBe('Adults');
    expect(parsed.deletedExpenses).toHaveLength(1);
    expect(parsed.deletedExpenses[0].description).toBe('Cancelled Ferry');
  });

  it('uses snapshot backup wording in WhatsApp summary when isSnapshotBackup is true', () => {
    const report = buildActivityReport(sampleModel);
    const zhSnap = buildWhatsAppSummary(report, sampleModel, {
      lang: 'zh-HK',
      shareUrl: 'https://example.com/#r=1&k=2&s=abc',
      isSnapshotBackup: true,
    });
    expect(zhSnap).toContain('離線備份連結');
    expect(zhSnap).toContain('&s=abc');

    const enSnap = buildWhatsAppSummary(report, sampleModel, {
      lang: 'en',
      shareUrl: 'https://example.com/#r=1&k=2&s=abc',
      isSnapshotBackup: true,
    });
    expect(enSnap).toContain('offline backup link');

    const zhLive = buildWhatsAppSummary(report, sampleModel, {
      lang: 'zh-HK',
      shareUrl: 'https://example.com/#r=1&k=2',
      isSnapshotBackup: false,
    });
    expect(zhLive).toContain('即時協作連結');
  });

  it('exports Remark, Split Details, and dash Per Person for weighted expenses in CSV', () => {
    const weightedModel = {
      ...sampleModel,
      expenses: [
        {
          id: 'e_w',
          date: '2026-12-28',
          description: 'Breakfast',
          remark: 'Kids half price',
          originalCurrency: 'RMB',
          originalAmountMinor: 30000,
          settledBaseMinor: 35067,
          payerId: 'karina',
          participantIds: ['karina', 'alice'],
          splitMode: 'weights',
          weights: { karina: 1, alice: 0.5 },
        },
      ],
    };
    const report = buildActivityReport(weightedModel);
    const csv = buildReportCsv(report, weightedModel);
    expect(csv).toContain('Remark');
    expect(csv).toContain('Split Details (HKD)');
    expect(csv).toContain('Kids half price');
    expect(csv).toContain(',weights,—,');
    expect(csv).toContain('Karina (1x): 233.78; Alice (0.5x): 116.89');
  });

  it('includes multi-person proxy coverage in WhatsApp summary and CSV Covers column', () => {
    const familyModel = {
      ...sampleModel,
      people: [
        { id: 'stephen', name: 'Stephen', order: 1, fpsId: '', paymeUrl: '' },
        { id: 'helen', name: 'Helen', order: 2, fpsId: '', paymeUrl: '' },
        { id: 'c1', name: 'Child 1', order: 3, fpsId: '', paymeUrl: '' },
        { id: 'c2', name: 'Child 2', order: 4, fpsId: '', paymeUrl: '' },
      ],
      expenses: [
        {
          id: 'e_fam',
          date: '2026-12-28',
          description: 'Dinner',
          originalCurrency: 'HKD',
          originalAmountMinor: 40000,
          payerId: 'stephen',
          participantIds: ['stephen', 'helen', 'c1', 'c2'],
          splitMode: 'equal',
        },
      ],
      proxyRules: [
        { coveredPersonId: 'helen', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c1', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c2', proxyPayerId: 'stephen' },
      ],
    };
    const report = buildActivityReport(familyModel);
    const zh = buildWhatsAppSummary(report, familyModel, { lang: 'zh-HK' });
    expect(zh).toContain('（已含代付：Helen、Child 1、Child 2）');

    const en = buildWhatsAppSummary(report, familyModel, { lang: 'en' });
    expect(en).toContain('(covers Helen, Child 1, Child 2)');

    const csv = buildReportCsv(report, familyModel);
    expect(csv).toContain('Proxy Payer,Covers');
    expect(csv).toContain('"Helen, Child 1, Child 2"');
  });

  it('normalizes bare PayMe URLs and omits unsafe schemes in WhatsApp summary and JSON import', () => {
    const bareModel = {
      ...sampleModel,
      people: [
        { id: 'karina', name: 'Karina', order: 1, fpsId: '91234567', paymeUrl: 'payme.hsbc/karina' },
        { id: 'alice', name: 'Alice', order: 2, fpsId: '', paymeUrl: 'javascript:alert(1)' },
      ],
    };
    const report = buildActivityReport(bareModel);
    const wa = buildWhatsAppSummary(report, bareModel, { lang: 'zh-HK', includePaymentInfo: true });
    expect(wa).toContain('PayMe: https://payme.hsbc/karina');
    expect(wa).not.toContain('javascript:');

    const parsed = parseActivityJson(exportActivityJson(bareModel));
    expect(parsed.people[0].paymeUrl).toBe('https://payme.hsbc/karina');
    expect(parsed.people[1].paymeUrl).toBe('');

    const unsafeOnlyModel = {
      ...sampleModel,
      people: [
        { id: 'karina', name: 'Karina', order: 1, fpsId: '', paymeUrl: 'javascript:alert(1)' },
        { id: 'alice', name: 'Alice', order: 2, fpsId: '', paymeUrl: '' },
      ],
    };
    const unsafeReport = buildActivityReport(unsafeOnlyModel);
    const unsafeWa = buildWhatsAppSummary(unsafeReport, unsafeOnlyModel, { lang: 'en', includePaymentInfo: true });
    expect(unsafeWa).not.toContain('Payment Info');
    expect(unsafeWa).not.toContain('javascript:');
  });
});
