import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildActivityReport } from '../src/core/calculator.js';
import { buildWhatsAppSummary } from '../src/core/export.js';
import {
  addOrUpdatePerson,
  createActivityDoc,
  initializeActivityMeta,
  readModelFromDoc,
  toggleTransferSettled,
} from '../src/sync/docModel.js';
import { DEFAULT_RELAYS } from '../src/sync/syncManager.js';

const ROOT = path.resolve(import.meta.dirname, '..');

describe('Security hardening (CSP, changelog, safe WhatsApp defaults, payment audit trail)', () => {
  it('defines a strict Content-Security-Policy meta tag in index.html pinned to DEFAULT_RELAYS', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const match = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]+)"/i);
    expect(match).not.toBeNull();
    const csp = match[1];

    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-inline'/);
    expect(csp).not.toMatch(/connect-src[^;]*\*/);
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("base-uri 'self'");
    expect(csp).toContain("form-action 'self'");

    for (const relay of DEFAULT_RELAYS) {
      expect(csp).toContain(relay);
    }
    expect(csp).toContain('https://cdn.jsdelivr.net');
  });

  it('includes a non-empty public CHANGELOG.md', () => {
    const changelog = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
    expect(changelog.trim().length).toBeGreaterThan(200);
    expect(changelog).toContain('Content-Security-Policy');
  });

  it('omits FPS, PayMe, and room links when WhatsApp summary is generated with safe defaults', () => {
    const model = {
      activity: {
        id: 'sec_room',
        name: 'Safe WA Test',
        date: '2026-12-27',
        baseCurrency: 'HKD',
        coordinatorPersonId: 'alice',
        settlementMode: 'coordinator',
      },
      people: [
        { id: 'alice', name: 'Alice', order: 1, fpsId: '91234567', paymeUrl: 'https://payme.hsbc/alice' },
        { id: 'bob', name: 'Bob', order: 2, fpsId: '', paymeUrl: '' },
      ],
      expenses: [
        {
          id: 'e1',
          date: '2026-12-27',
          description: 'Dinner',
          originalCurrency: 'HKD',
          originalAmountMinor: 20000,
          payerId: 'alice',
          participantIds: ['alice', 'bob'],
        },
      ],
      proxyRules: [],
      fxRates: {},
      settledTransfers: {},
    };
    const report = buildActivityReport(model);
    const safeSummary = buildWhatsAppSummary(report, model, {
      lang: 'zh-HK',
      includePaymentInfo: false,
      shareUrl: '',
    });

    expect(safeSummary).toContain('Bob → Alice');
    expect(safeSummary).not.toContain('91234567');
    expect(safeSummary).not.toContain('payme.hsbc');
    expect(safeSummary).not.toContain('http');
    expect(safeSummary).not.toContain('#r=');
    expect(safeSummary).not.toContain('&k=');
  });

  it('records paymentUpdatedAt/paymentUpdatedBy, UPDATE_PAYMENT_INFO, and MARK_SETTLED/UNMARK_SETTLED in audit log', () => {
    const doc = createActivityDoc();
    initializeActivityMeta(doc, {
      id: 'audit_sec',
      name: 'Audit Test',
      date: '2026-12-27',
      baseCurrency: 'HKD',
      initialMembers: [{ id: 'p1', name: 'Alice' }],
    });

    addOrUpdatePerson(doc, { id: 'p1', name: 'Alice', fpsId: '99887766' }, 'Bob');
    let model = readModelFromDoc(doc);
    const alice = model.people.find((p) => p.id === 'p1');
    expect(alice.paymentUpdatedBy).toBe('Bob');
    expect(alice.paymentUpdatedAt).toBeTruthy();
    expect(model.auditLog.some((e) => e.action === 'UPDATE_PAYMENT_INFO' && e.detail.includes('FPS'))).toBe(true);

    addOrUpdatePerson(doc, { id: 'p1', name: 'Alice', paymeUrl: 'payme.hsbc/alice' }, 'Charlie');
    model = readModelFromDoc(doc);
    const alice2 = model.people.find((p) => p.id === 'p1');
    expect(alice2.paymentUpdatedBy).toBe('Charlie');
    expect(model.auditLog.some((e) => e.action === 'UPDATE_PAYMENT_INFO' && e.detail.includes('PayMe'))).toBe(true);

    toggleTransferSettled(doc, 'collect:p2->p1:10000', true, 'Bob', 'Bob → Alice: HKD 100.00');
    toggleTransferSettled(doc, 'collect:p2->p1:10000', false, 'Alice', 'Bob → Alice: HKD 100.00');
    model = readModelFromDoc(doc);
    expect(model.auditLog.some((e) => e.action === 'MARK_SETTLED' && e.actor === 'Bob')).toBe(true);
    expect(model.auditLog.some((e) => e.action === 'UNMARK_SETTLED' && e.actor === 'Alice')).toBe(true);
  });
});
