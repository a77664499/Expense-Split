import * as Y from 'yjs';
import { deflateSync, inflateSync } from 'fflate';
import { getDefaultRatesForBase } from '../core/currencies.js';
import { getLocalIsoDate, maskPaymentValue, normalizeSafeHttpUrl } from '../core/utils.js';
import { bytesToBase64Url, base64UrlToBytes } from './crypto.js';
import { hasPinLockEnabled, saveEncryptedIndex } from './devicePrivacy.js';

const INDEX_KEY = 'splitledger_index_v1';
const DEVICE_KEY = 'splitledger_device_id_v1';
const IDENTITY_KEY_PREFIX = 'splitledger_me_v1_';
const MAX_AUDIT_ENTRIES = 80;
export const MAX_SNAPSHOT_PARAM_LEN = 8000;

export function makeId(prefix = 'id') {
  const rand = new Uint8Array(8);
  globalThis.crypto.getRandomValues(rand);
  let hex = '';
  for (let i = 0; i < rand.length; i += 1) hex += rand[i].toString(16).padStart(2, '0');
  return `${prefix}_${hex}`;
}

export function createActivityDoc() {
  return new Y.Doc();
}

export function getMaps(doc) {
  return {
    meta: doc.getMap('meta'),
    people: doc.getMap('people'),
    expenses: doc.getMap('expenses'),
    proxies: doc.getMap('proxies'),
    groups: doc.getMap('groups'),
    fxRates: doc.getMap('fxRates'),
    settledTransfers: doc.getMap('settledTransfers'),
    auditLog: doc.getArray('auditLog'),
  };
}

export function mutateDoc(doc, fn, origin = 'local') {
  doc.transact(() => {
    fn(getMaps(doc));
  }, origin);
}

export function initializeActivityMeta(doc, {
  id,
  name,
  date,
  baseCurrency = 'HKD',
  settlementMode = 'coordinator',
  initialMembers = [],
  initialGroups = [],
  isDemo = false,
}) {
  const now = new Date().toISOString();
  const base = String(baseCurrency || 'HKD').toUpperCase();
  const defaultRates = getDefaultRatesForBase(base);

  mutateDoc(doc, ({ meta, people, proxies, groups, fxRates, auditLog }) => {
    meta.set('id', id);
    meta.set('name', name);
    meta.set('date', date);
    meta.set('baseCurrency', base);
    meta.set('coordinatorPersonId', '');
    meta.set('settlementMode', settlementMode);
    meta.set('isDemo', Boolean(isDemo));
    meta.set('createdAt', now);
    meta.set('updatedAt', now);

    for (const [code, rate] of Object.entries(defaultRates)) {
      fxRates.set(code, rate);
    }

    const nameToId = new Map();
    let nextOrder = 0;
    initialMembers.forEach((member) => {
      const cleanName = typeof member === 'string' ? member.trim() : String(member.name || '').trim();
      if (!cleanName) return;
      const lower = cleanName.toLowerCase();
      if (nameToId.has(lower)) return;
      nextOrder += 1;
      const personId = typeof member === 'object' && member.id ? member.id : makeId('person');
      people.set(personId, {
        id: personId,
        name: cleanName,
        order: typeof member === 'object' && Number.isFinite(member.order) ? member.order : nextOrder,
        fpsId: (typeof member === 'object' && member.fpsId) || '',
        paymeUrl: (typeof member === 'object' && member.paymeUrl) || '',
        isChild: Boolean(typeof member === 'object' && member.isChild),
        createdAt: now,
      });
      nameToId.set(lower, personId);
    });

    const wouldCreateProxyCycle = (coveredId, payerId) => {
      if (coveredId === payerId) return true;
      const seen = new Set([coveredId]);
      let curr = payerId;
      while (proxies.has(curr)) {
        if (seen.has(curr)) return true;
        seen.add(curr);
        curr = proxies.get(curr)?.proxyPayerId;
        if (!curr) break;
      }
      return false;
    };

    (initialGroups || []).forEach((grp) => {
      if (!grp || !Array.isArray(grp.members)) return;
      const childSet = new Set(
        (grp.childMembers || [])
          .map((s) => String(s || '').trim().toLowerCase())
          .filter(Boolean),
      );
      const memberIds = [];
      const seenMemberIds = new Set();
      for (const rawName of grp.members) {
        const cleanMemberName = String(rawName || '').trim();
        if (!cleanMemberName) continue;
        const lower = cleanMemberName.toLowerCase();
        const isChild = childSet.has(lower);
        let pid = nameToId.get(lower);
        if (!pid) {
          nextOrder += 1;
          pid = makeId('person');
          people.set(pid, {
            id: pid,
            name: cleanMemberName,
            order: nextOrder,
            fpsId: '',
            paymeUrl: '',
            isChild,
            createdAt: now,
          });
          nameToId.set(lower, pid);
        } else if (isChild) {
          const existing = people.get(pid);
          if (existing && !existing.isChild) {
            people.set(pid, { ...existing, isChild: true });
          }
        }
        if (!seenMemberIds.has(pid)) {
          seenMemberIds.add(pid);
          memberIds.push(pid);
        }
      }
      if (memberIds.length < 2) return;

      const payerId = memberIds[0];
      const payerName = people.get(payerId)?.name || payerId;
      const groupName = String(grp.name || '').trim() || (
        grp.mergeBilling ? `${payerName} 一家` : `${payerName} (${memberIds.length})`
      );
      const grpId = makeId('grp');

      if (grp.mergeBilling) {
        for (const coveredId of memberIds.slice(1)) {
          if (!wouldCreateProxyCycle(coveredId, payerId)) {
            proxies.set(coveredId, {
              coveredPersonId: coveredId,
              proxyPayerId: payerId,
              updatedAt: now,
            });
          }
        }
        groups.set(grpId, {
          id: grpId,
          name: groupName,
          memberIds,
          linkedProxyPayerId: payerId,
          createdAt: now,
          updatedAt: now,
        });
      } else {
        groups.set(grpId, {
          id: grpId,
          name: groupName,
          memberIds,
          linkedProxyPayerId: '',
          createdAt: now,
          updatedAt: now,
        });
      }
    });

    auditLog.push([
      {
        id: makeId('aud'),
        ts: now,
        actor: 'system',
        action: 'CREATE_ACTIVITY',
        detail: name,
      },
    ]);
  });
}

export function readModelFromDoc(doc) {
  const { meta, people, expenses, proxies, groups, fxRates, settledTransfers, auditLog } = getMaps(doc);
  const baseCurrency = String(meta.get('baseCurrency') || 'HKD').toUpperCase();
  const defaultRates = getDefaultRatesForBase(baseCurrency);

  const fxObj = { ...defaultRates };
  fxRates.forEach((val, key) => {
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      fxObj[String(key).toUpperCase()] = num;
    }
  });
  fxObj[baseCurrency] = 1;

  const peopleList = [];
  people.forEach((val) => {
    if (val && typeof val === 'object' && val.id) {
      peopleList.push({ ...val });
    }
  });
  peopleList.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));

  const expenseList = [];
  const deletedExpenseList = [];
  expenses.forEach((val) => {
    if (val && typeof val === 'object' && val.id) {
      const normalized = {
        ...val,
        participantIds: Array.isArray(val.participantIds) ? [...val.participantIds] : [],
      };
      if (normalized.deletedAt) {
        deletedExpenseList.push(normalized);
      } else {
        expenseList.push(normalized);
      }
    }
  });
  expenseList.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  deletedExpenseList.sort((a, b) => String(b.deletedAt || '').localeCompare(String(a.deletedAt || '')));

  const proxyList = [];
  proxies.forEach((val) => {
    if (val && typeof val === 'object' && val.coveredPersonId && val.proxyPayerId) {
      proxyList.push({ ...val });
    }
  });

  const groupList = [];
  groups.forEach((val) => {
    if (val && typeof val === 'object' && val.id) {
      groupList.push({
        ...val,
        memberIds: Array.isArray(val.memberIds) ? [...val.memberIds] : [],
      });
    }
  });
  groupList.sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')) || String(a.name || '').localeCompare(String(b.name || '')));

  const settledObj = {};
  settledTransfers.forEach((val, key) => {
    if (val && typeof val === 'object') {
      settledObj[key] = { ...val };
    }
  });

  const auditList = auditLog.toArray().slice(-MAX_AUDIT_ENTRIES).reverse();

  return {
    activity: {
      id: String(meta.get('id') || ''),
      name: String(meta.get('name') || ''),
      date: String(meta.get('date') || getLocalIsoDate()),
      baseCurrency,
      coordinatorPersonId: String(meta.get('coordinatorPersonId') || ''),
      settlementMode: meta.get('settlementMode') === 'direct' ? 'direct' : 'coordinator',
      isDemo: Boolean(meta.get('isDemo')),
      revokedAt: String(meta.get('revokedAt') || ''),
      revokedBy: String(meta.get('revokedBy') || ''),
      createdAt: String(meta.get('createdAt') || ''),
      updatedAt: String(meta.get('updatedAt') || ''),
    },
    people: peopleList,
    expenses: expenseList,
    deletedExpenses: deletedExpenseList,
    proxyRules: proxyList,
    groups: groupList,
    fxRates: fxObj,
    settledTransfers: settledObj,
    auditLog: auditList,
  };
}

function pushAudit(auditLog, actor, action, detail, changes = null) {
  const entry = {
    id: makeId('aud'),
    ts: new Date().toISOString(),
    actor: actor || '',
    action,
    detail,
  };
  if (Array.isArray(changes) && changes.length > 0) {
    entry.changes = changes;
  }
  auditLog.push([entry]);
  if (auditLog.length > MAX_AUDIT_ENTRIES + 20) {
    auditLog.delete(0, auditLog.length - MAX_AUDIT_ENTRIES);
  }
}

export function updateActivityMeta(doc, patch, actor = '') {
  mutateDoc(doc, ({ meta, fxRates, auditLog }) => {
    const oldBase = String(meta.get('baseCurrency') || 'HKD').toUpperCase();
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) meta.set(k, v);
    }
    if (patch.baseCurrency && String(patch.baseCurrency).toUpperCase() !== oldBase) {
      const nextBase = String(patch.baseCurrency).toUpperCase();
      meta.set('baseCurrency', nextBase);
      const nextDefaults = getDefaultRatesForBase(nextBase);
      for (const [code, rate] of Object.entries(nextDefaults)) {
        fxRates.set(code, rate);
      }
      pushAudit(auditLog, actor, 'CHANGE_BASE_CURRENCY', `${oldBase} → ${nextBase}`);
    } else if (patch.name) {
      pushAudit(auditLog, actor, 'UPDATE_ACTIVITY', patch.name);
    }
    meta.set('updatedAt', new Date().toISOString());
  });
}

export function addOrUpdatePerson(doc, person, actor = '') {
  const now = new Date().toISOString();
  const id = person.id || makeId('person');
  mutateDoc(doc, ({ meta, people, groups, auditLog }) => {
    const existing = people.get(id);
    const requestedName = String(person.name ?? existing?.name ?? '').trim();
    const cleanName = requestedName || existing?.name || '';
    if (!cleanName) return;
    const rawPayme = String(
      person.paymeUrl !== undefined ? person.paymeUrl : (existing?.paymeUrl ?? ''),
    ).trim();
    const safePayme = rawPayme ? normalizeSafeHttpUrl(rawPayme) : '';
    const nextOrder = existing?.order ?? person.order ?? people.size + 1;
    const nextFpsId = String(person.fpsId ?? existing?.fpsId ?? '').trim();
    const oldFps = existing?.fpsId || '';
    const oldPayme = existing?.paymeUrl || '';
    const paymentChanges = [];
    const paymentDetailParts = [];
    if (existing ? oldFps !== nextFpsId : Boolean(nextFpsId)) {
      const fromFps = oldFps ? maskPaymentValue(oldFps, 'fps') : '—';
      const toFps = nextFpsId ? maskPaymentValue(nextFpsId, 'fps') : '—';
      paymentChanges.push({ field: 'FPS', from: fromFps, to: toFps });
      paymentDetailParts.push(`FPS: ${fromFps} → ${toFps}`);
    }
    if (existing ? oldPayme !== safePayme : Boolean(safePayme)) {
      const fromPayme = oldPayme ? maskPaymentValue(oldPayme, 'payme') : '—';
      const toPayme = safePayme ? maskPaymentValue(safePayme, 'payme') : '—';
      paymentChanges.push({ field: 'PayMe', from: fromPayme, to: toPayme });
      paymentDetailParts.push(`PayMe: ${fromPayme} → ${toPayme}`);
    }
    const paymentChanged = paymentChanges.length > 0;
    const record = {
      id,
      name: cleanName,
      order: nextOrder,
      fpsId: nextFpsId,
      paymeUrl: safePayme,
      isChild: person.isChild !== undefined ? Boolean(person.isChild) : Boolean(existing?.isChild),
      paymentUpdatedAt: paymentChanged ? now : existing?.paymentUpdatedAt || '',
      paymentUpdatedBy: paymentChanged ? actor || '' : existing?.paymentUpdatedBy || '',
      createdAt: existing?.createdAt || now,
    };
    people.set(id, record);
    meta.set('updatedAt', now);
    if (!existing) {
      pushAudit(auditLog, actor, 'ADD_PERSON', record.name);
      if (paymentChanged) {
        pushAudit(
          auditLog,
          actor,
          'UPDATE_PAYMENT_INFO',
          `${record.name} · ${paymentDetailParts.join(' / ')}`,
          paymentChanges,
        );
      }
    } else {
      if (existing.name !== record.name) {
        const oldName = existing.name;
        const newName = record.name;
        const groupUpdates = [];
        groups.forEach((val, key) => {
          if (val?.linkedProxyPayerId !== id) return;
          let nextGroupName = val.name;
          if (val.name === `${oldName} 一家`) {
            nextGroupName = `${newName} 一家`;
          } else if (val.name === `${oldName}'s Family` || val.name === `${oldName}’s Family`) {
            nextGroupName = `${newName}'s Family`;
          }
          if (nextGroupName !== val.name) {
            groupUpdates.push([key, { ...val, name: nextGroupName, updatedAt: now }]);
          }
        });
        for (const [key, nextVal] of groupUpdates) {
          groups.set(key, nextVal);
        }
        pushAudit(auditLog, actor, 'RENAME_PERSON', `${oldName} → ${newName}`);
      }
      if (paymentChanged) {
        pushAudit(
          auditLog,
          actor,
          'UPDATE_PAYMENT_INFO',
          `${record.name} · ${paymentDetailParts.join(' / ')}`,
          paymentChanges,
        );
      }
    }
  });
  return id;
}

export function removePerson(doc, personId, actor = '') {
  mutateDoc(doc, ({ meta, people, groups, auditLog }) => {
    const existing = people.get(personId);
    if (!existing) return;
    people.delete(personId);
    if (meta.get('coordinatorPersonId') === personId) {
      meta.set('coordinatorPersonId', '');
    }
    const now = new Date().toISOString();
    const toDelete = [];
    const toUpdate = [];
    groups.forEach((val, key) => {
      if (!val || !Array.isArray(val.memberIds) || !val.memberIds.includes(personId)) return;
      const remaining = val.memberIds.filter((id) => id !== personId);
      if (remaining.length < 2) {
        toDelete.push(key);
      } else {
        toUpdate.push([key, { ...val, memberIds: remaining, updatedAt: now }]);
      }
    });
    for (const key of toDelete) groups.delete(key);
    for (const [key, nextVal] of toUpdate) groups.set(key, nextVal);
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, 'REMOVE_PERSON', existing.name);
  });
}

export function addOrUpdateExpense(doc, expense, actor = '') {
  const origMinor = Number(expense.originalAmountMinor);
  if (!Number.isSafeInteger(origMinor) || origMinor <= 0) {
    throw new Error('Expense amount must be a positive integer in minor units.');
  }
  const hasSettled =
    expense.settledBaseMinor !== null &&
    expense.settledBaseMinor !== undefined &&
    expense.settledBaseMinor !== '';
  const settledMinor = hasSettled ? Number(expense.settledBaseMinor) : null;
  if (hasSettled && (!Number.isSafeInteger(settledMinor) || settledMinor <= 0)) {
    throw new Error('Settled base amount must be a positive integer in minor units.');
  }
  const now = new Date().toISOString();
  const id = expense.id || makeId('exp');
  mutateDoc(doc, ({ meta, expenses, auditLog }) => {
    const existing = expenses.get(id);
    const record = {
      id,
      date: expense.date || getLocalIsoDate(),
      description: String(expense.description || '').trim(),
      remark: String(expense.remark || '').trim(),
      originalCurrency: String(expense.originalCurrency || meta.get('baseCurrency') || 'HKD').toUpperCase(),
      originalAmountMinor: origMinor,
      serviceChargeBps: Number(expense.serviceChargeBps || 0),
      fxRateOverride: expense.fxRateOverride ? Number(expense.fxRateOverride) : null,
      settledBaseMinor: settledMinor,
      payerId: String(expense.payerId),
      participantIds: [...new Set(expense.participantIds || [])],
      splitMode: expense.splitMode || 'equal',
      weights: expense.weights || null,
      exactSharesMinor: expense.exactSharesMinor || null,
      updatedBy: actor || existing?.updatedBy || '',
      deletedAt: null,
      deletedBy: '',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    expenses.set(id, record);
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, existing ? 'UPDATE_EXPENSE' : 'ADD_EXPENSE', record.description);
  });
  return id;
}

export function removeExpense(doc, expenseId, actor = '') {
  let trashed = null;
  mutateDoc(doc, ({ meta, expenses, auditLog }) => {
    const existing = expenses.get(expenseId);
    if (!existing || existing.deletedAt) return;
    const now = new Date().toISOString();
    trashed = {
      ...existing,
      deletedAt: now,
      deletedBy: actor || '',
      updatedAt: now,
    };
    expenses.set(expenseId, trashed);
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, 'TRASH_EXPENSE', existing.description);
  });
  return trashed;
}

export function restoreExpense(doc, expenseId, actor = '') {
  let restored = null;
  mutateDoc(doc, ({ meta, expenses, auditLog }) => {
    const existing = expenses.get(expenseId);
    if (!existing || !existing.deletedAt) return;
    const now = new Date().toISOString();
    restored = {
      ...existing,
      deletedAt: null,
      deletedBy: '',
      updatedAt: now,
    };
    expenses.set(expenseId, restored);
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, 'RESTORE_EXPENSE', existing.description);
  });
  return restored;
}

export function purgeExpense(doc, expenseId, actor = '') {
  let purged = null;
  mutateDoc(doc, ({ meta, expenses, auditLog }) => {
    const existing = expenses.get(expenseId);
    if (!existing) return;
    purged = existing;
    expenses.delete(expenseId);
    meta.set('updatedAt', new Date().toISOString());
    pushAudit(auditLog, actor, 'PURGE_EXPENSE', existing.description);
  });
  return purged;
}

export function emptyTrash(doc, actor = '') {
  let count = 0;
  mutateDoc(doc, ({ meta, expenses, auditLog }) => {
    const toDelete = [];
    expenses.forEach((val, key) => {
      if (val && val.deletedAt) toDelete.push(key);
    });
    if (toDelete.length === 0) return;
    for (const key of toDelete) {
      expenses.delete(key);
    }
    count = toDelete.length;
    meta.set('updatedAt', new Date().toISOString());
    pushAudit(auditLog, actor, 'EMPTY_TRASH', `${count}`);
  });
  return count;
}

export function setProxyRule(doc, coveredPersonId, proxyPayerId, actor = '') {
  const now = new Date().toISOString();
  mutateDoc(doc, ({ meta, people, proxies, auditLog }) => {
    proxies.set(coveredPersonId, { coveredPersonId, proxyPayerId, updatedAt: now });
    meta.set('updatedAt', now);
    const cName = people.get(coveredPersonId)?.name || coveredPersonId;
    const pName = people.get(proxyPayerId)?.name || proxyPayerId;
    pushAudit(auditLog, actor, 'SET_PROXY', `${cName} → ${pName}`);
  });
}

export function removeProxyRule(doc, coveredPersonId, actor = '') {
  mutateDoc(doc, ({ meta, people, proxies, auditLog }) => {
    if (!proxies.has(coveredPersonId)) return;
    proxies.delete(coveredPersonId);
    meta.set('updatedAt', new Date().toISOString());
    const cName = people.get(coveredPersonId)?.name || coveredPersonId;
    pushAudit(auditLog, actor, 'REMOVE_PROXY', cName);
  });
}

export function setProxyGroup(doc, proxyPayerId, coveredPersonIds, actor = '') {
  if (!proxyPayerId) return;
  const now = new Date().toISOString();
  const desired = [...new Set((coveredPersonIds || []).filter((id) => id && id !== proxyPayerId))];
  const desiredSet = new Set(desired);

  mutateDoc(doc, ({ meta, people, proxies, groups, auditLog }) => {
    const toRemove = [];
    proxies.forEach((val, key) => {
      if (val?.proxyPayerId === proxyPayerId && !desiredSet.has(key)) {
        toRemove.push(key);
      }
    });
    for (const key of toRemove) {
      proxies.delete(key);
    }
    for (const coveredId of desired) {
      proxies.set(coveredId, { coveredPersonId: coveredId, proxyPayerId, updatedAt: now });
    }
    if (desired.length === 0) {
      const linkedGroupsToRemove = [];
      groups.forEach((val, key) => {
        if (val?.linkedProxyPayerId === proxyPayerId) {
          linkedGroupsToRemove.push(key);
        }
      });
      for (const key of linkedGroupsToRemove) {
        groups.delete(key);
      }
    }
    meta.set('updatedAt', now);
    const pName = people.get(proxyPayerId)?.name || proxyPayerId;
    if (desired.length > 0) {
      const coveredNames = desired.map((id) => people.get(id)?.name || id);
      pushAudit(auditLog, actor, 'SET_PROXY_GROUP', `${pName} ← ${coveredNames.join(', ')}`);
    } else if (toRemove.length > 0) {
      pushAudit(auditLog, actor, 'REMOVE_PROXY_GROUP', pName);
    }
  });
}

export function removeProxyGroup(doc, proxyPayerId, actor = '') {
  if (!proxyPayerId) return;
  mutateDoc(doc, ({ meta, people, proxies, groups, auditLog }) => {
    const toRemove = [];
    proxies.forEach((val, key) => {
      if (val?.proxyPayerId === proxyPayerId) {
        toRemove.push(key);
      }
    });
    const linkedGroupsToRemove = [];
    groups.forEach((val, key) => {
      if (val?.linkedProxyPayerId === proxyPayerId) {
        linkedGroupsToRemove.push(key);
      }
    });
    if (toRemove.length === 0 && linkedGroupsToRemove.length === 0) return;
    for (const key of toRemove) {
      proxies.delete(key);
    }
    for (const key of linkedGroupsToRemove) {
      groups.delete(key);
    }
    meta.set('updatedAt', new Date().toISOString());
    const pName = people.get(proxyPayerId)?.name || proxyPayerId;
    pushAudit(auditLog, actor, 'REMOVE_PROXY_GROUP', pName);
  });
}

export function transferProxyGroupPayer(doc, oldPayerId, newPayerId, actor = '') {
  if (!oldPayerId || !newPayerId || oldPayerId === newPayerId) return false;
  let transferred = false;
  const now = new Date().toISOString();

  mutateDoc(doc, ({ meta, people, proxies, groups, auditLog }) => {
    const oldCoveredIds = [];
    proxies.forEach((val, key) => {
      if (val?.proxyPayerId === oldPayerId) {
        oldCoveredIds.push(key);
      }
    });
    if (oldCoveredIds.length === 0) return;

    const newCoveredIds = [
      ...new Set([oldPayerId, ...oldCoveredIds.filter((id) => id !== newPayerId)]),
    ];

    const candidateMap = new Map();
    proxies.forEach((val, key) => {
      if (val?.proxyPayerId) {
        candidateMap.set(key, val.proxyPayerId);
      }
    });
    for (const key of oldCoveredIds) {
      candidateMap.delete(key);
    }
    candidateMap.delete(newPayerId);
    for (const coveredId of newCoveredIds) {
      candidateMap.set(coveredId, newPayerId);
    }

    for (const startId of candidateMap.keys()) {
      const seen = new Set();
      let curr = startId;
      while (candidateMap.has(curr)) {
        if (seen.has(curr)) return;
        seen.add(curr);
        curr = candidateMap.get(curr);
      }
    }

    for (const key of oldCoveredIds) {
      proxies.delete(key);
    }
    proxies.delete(newPayerId);
    for (const coveredId of newCoveredIds) {
      proxies.set(coveredId, { coveredPersonId: coveredId, proxyPayerId: newPayerId, updatedAt: now });
    }

    const oldName = people.get(oldPayerId)?.name || oldPayerId;
    const newName = people.get(newPayerId)?.name || newPayerId;
    const groupUpdates = [];
    groups.forEach((val, key) => {
      if (val?.linkedProxyPayerId !== oldPayerId) return;
      let nextGroupName = val.name;
      if (val.name === `${oldName} 一家`) {
        nextGroupName = `${newName} 一家`;
      } else if (val.name === `${oldName}'s Family` || val.name === `${oldName}’s Family`) {
        nextGroupName = `${newName}'s Family`;
      }
      groupUpdates.push([
        key,
        {
          ...val,
          name: nextGroupName,
          linkedProxyPayerId: newPayerId,
          memberIds: [newPayerId, ...newCoveredIds],
          updatedAt: now,
        },
      ]);
    });
    for (const [key, nextVal] of groupUpdates) {
      groups.set(key, nextVal);
    }

    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, 'TRANSFER_PROXY_PAYER', `${oldName} → ${newName}`);
    transferred = true;
  });

  return transferred;
}

export function addOrUpdateGroup(doc, group, actor = '') {
  const now = new Date().toISOString();
  const id = group?.id || makeId('grp');
  const cleanName = String(group?.name || '').trim();
  const memberIds = [...new Set((group?.memberIds || []).filter(Boolean))];
  if (!cleanName || memberIds.length < 2) return null;
  mutateDoc(doc, ({ meta, groups, auditLog }) => {
    const existing = groups.get(id);
    const record = {
      id,
      name: cleanName,
      memberIds,
      linkedProxyPayerId: String(group?.linkedProxyPayerId ?? existing?.linkedProxyPayerId ?? ''),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    groups.set(id, record);
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, existing ? 'UPDATE_GROUP' : 'ADD_GROUP', cleanName);
  });
  return id;
}

export function removeGroup(doc, groupId, actor = '') {
  if (!groupId) return;
  mutateDoc(doc, ({ meta, groups, auditLog }) => {
    const existing = groups.get(groupId);
    if (!existing) return;
    groups.delete(groupId);
    meta.set('updatedAt', new Date().toISOString());
    pushAudit(auditLog, actor, 'REMOVE_GROUP', existing.name || groupId);
  });
}

export function setFxRate(doc, currencyCode, rate, actor = '') {
  const code = String(currencyCode || '').toUpperCase();
  const num = Number(rate);
  if (!code || !Number.isFinite(num) || num <= 0) return;
  mutateDoc(doc, ({ meta, fxRates, auditLog }) => {
    const base = String(meta.get('baseCurrency') || 'HKD').toUpperCase();
    const defaults = getDefaultRatesForBase(base);
    const prevVal = fxRates.has(code) ? Number(fxRates.get(code)) : Number(defaults[code]);
    if (Number.isFinite(prevVal) && Math.abs(prevVal - num) <= 1e-12) return;
    const fromStr = Number.isFinite(prevVal) ? String(prevVal) : '—';
    fxRates.set(code, num);
    meta.set('updatedAt', new Date().toISOString());
    pushAudit(auditLog, actor, 'UPDATE_FX', `${code}: ${fromStr} → ${num}`, [
      { field: code, from: fromStr, to: String(num) },
    ]);
  });
}

export function setMultipleFxRates(doc, ratesMap, actor = '') {
  mutateDoc(doc, ({ meta, fxRates, auditLog }) => {
    const base = String(meta.get('baseCurrency') || 'HKD').toUpperCase();
    const defaults = getDefaultRatesForBase(base);
    const changes = [];
    for (const [code, rate] of Object.entries(ratesMap || {})) {
      const upper = code.toUpperCase();
      if (upper === base) {
        fxRates.set(upper, 1);
      } else {
        const nextVal = Number(rate);
        if (Number.isFinite(nextVal) && nextVal > 0) {
          const prevVal = fxRates.has(upper) ? Number(fxRates.get(upper)) : Number(defaults[upper]);
          if (!Number.isFinite(prevVal) || Math.abs(prevVal - nextVal) > 1e-12) {
            const fromStr = Number.isFinite(prevVal) ? String(prevVal) : '—';
            changes.push({ field: upper, from: fromStr, to: String(nextVal) });
          }
          fxRates.set(upper, nextVal);
        }
      }
    }
    meta.set('updatedAt', new Date().toISOString());
    let detail = base;
    if (changes.length > 0) {
      const shown = changes.slice(0, 4).map((c) => `${c.field}: ${c.from} → ${c.to}`).join(', ');
      const extra = changes.length > 4 ? ` (+${changes.length - 4})` : '';
      detail = `${shown}${extra}`;
    }
    pushAudit(auditLog, actor, 'BATCH_FX_UPDATE', detail, changes);
  });
}

export function toggleTransferSettled(doc, key, nextPaid, actor = '', detail = '') {
  mutateDoc(doc, ({ meta, settledTransfers, auditLog }) => {
    const prevPaid = Boolean(settledTransfers.get(key)?.paid);
    const nextBool = Boolean(nextPaid);
    const now = new Date().toISOString();
    settledTransfers.set(key, {
      paid: nextBool,
      updatedAt: now,
      updatedBy: actor || '',
    });
    meta.set('updatedAt', now);
    const fromLabel = prevPaid ? 'Paid' : 'Unpaid';
    const toLabel = nextBool ? 'Paid' : 'Unpaid';
    pushAudit(
      auditLog,
      actor,
      nextBool ? 'MARK_SETTLED' : 'UNMARK_SETTLED',
      `${detail || key} (${fromLabel} → ${toLabel})`,
      [{ field: 'status', from: prevPaid ? 'paid' : 'unpaid', to: nextBool ? 'paid' : 'unpaid' }],
    );
  });
}

export function markRoomRevoked(doc, actor = '') {
  const now = new Date().toISOString();
  mutateDoc(doc, ({ meta, auditLog }) => {
    meta.set('revokedAt', now);
    meta.set('revokedBy', actor || '');
    meta.set('updatedAt', now);
    pushAudit(auditLog, actor, 'ROTATE_ROOM_KEY', 'Revoked');
  });
  return now;
}

export function cloneModelIntoNewDoc(doc, model, newRoomId, actor = '') {
  const now = new Date().toISOString();
  const base = String(model.activity?.baseCurrency || 'HKD').toUpperCase();
  const defaultRates = getDefaultRatesForBase(base);

  mutateDoc(doc, ({ meta, people, expenses, proxies, groups, fxRates, settledTransfers, auditLog }) => {
    meta.set('id', newRoomId);
    meta.set('name', model.activity?.name || '');
    meta.set('date', model.activity?.date || getLocalIsoDate());
    meta.set('baseCurrency', base);
    meta.set('coordinatorPersonId', model.activity?.coordinatorPersonId || '');
    meta.set('settlementMode', model.activity?.settlementMode === 'direct' ? 'direct' : 'coordinator');
    meta.set('isDemo', Boolean(model.activity?.isDemo));
    meta.set('createdAt', model.activity?.createdAt || now);
    meta.set('updatedAt', now);

    const combinedRates = { ...defaultRates, ...(model.fxRates || {}) };
    for (const [k, v] of Object.entries(combinedRates)) {
      if (Number.isFinite(Number(v)) && Number(v) > 0) {
        fxRates.set(k.toUpperCase(), Number(v));
      }
    }

    for (const p of model.people || []) {
      if (p && p.id) people.set(p.id, { ...p });
    }
    for (const e of model.expenses || []) {
      if (e && e.id) {
        expenses.set(e.id, {
          ...e,
          participantIds: Array.isArray(e.participantIds) ? [...e.participantIds] : [],
          deletedAt: null,
          deletedBy: '',
        });
      }
    }
    for (const e of model.deletedExpenses || []) {
      if (e && e.id) {
        expenses.set(e.id, {
          ...e,
          participantIds: Array.isArray(e.participantIds) ? [...e.participantIds] : [],
          deletedAt: e.deletedAt || now,
          deletedBy: e.deletedBy || '',
        });
      }
    }
    for (const r of model.proxyRules || []) {
      if (r && r.coveredPersonId && r.proxyPayerId) {
        proxies.set(r.coveredPersonId, { ...r });
      }
    }
    for (const g of model.groups || []) {
      if (g && g.id) {
        groups.set(g.id, {
          ...g,
          memberIds: Array.isArray(g.memberIds) ? [...g.memberIds] : [],
        });
      }
    }
    for (const [k, v] of Object.entries(model.settledTransfers || {})) {
      settledTransfers.set(k, { ...v });
    }

    const priorEntries = [...(model.auditLog || [])].reverse().slice(-(MAX_AUDIT_ENTRIES - 1));
    if (priorEntries.length > 0) {
      auditLog.push(priorEntries.map((entry) => ({ ...entry })));
    }
    pushAudit(auditLog, actor, 'ROTATE_ROOM_KEY', String(newRoomId || '').slice(0, 6));
  });
}

export function deleteLocalRoomDatabase(roomId) {
  try {
    if (typeof indexedDB !== 'undefined' && roomId) {
      indexedDB.deleteDatabase(`splitledger-room-${roomId}`);
    }
  } catch {
    // ignore
  }
}

export function importModelIntoDoc(doc, model, roomId) {
  const now = new Date().toISOString();
  const base = String(model.activity?.baseCurrency || 'HKD').toUpperCase();
  const defaultRates = getDefaultRatesForBase(base);

  mutateDoc(doc, ({ meta, people, expenses, proxies, groups, fxRates, settledTransfers, auditLog }) => {
    meta.set('id', roomId);
    meta.set('name', model.activity.name);
    meta.set('date', model.activity.date || getLocalIsoDate());
    meta.set('baseCurrency', base);
    meta.set('coordinatorPersonId', model.activity.coordinatorPersonId || '');
    meta.set('settlementMode', model.activity.settlementMode === 'direct' ? 'direct' : 'coordinator');
    meta.set('isDemo', false);
    meta.set('createdAt', now);
    meta.set('updatedAt', now);

    const combinedRates = { ...defaultRates, ...(model.fxRates || {}) };
    for (const [k, v] of Object.entries(combinedRates)) {
      if (Number.isFinite(Number(v)) && Number(v) > 0) {
        fxRates.set(k.toUpperCase(), Number(v));
      }
    }

    for (const p of model.people || []) {
      people.set(p.id, { ...p });
    }
    for (const e of model.expenses || []) {
      expenses.set(e.id, { ...e, deletedAt: null, deletedBy: '' });
    }
    for (const e of model.deletedExpenses || []) {
      if (e && e.id) {
        expenses.set(e.id, { ...e, deletedAt: e.deletedAt || now, deletedBy: e.deletedBy || '' });
      }
    }
    for (const r of model.proxyRules || []) {
      proxies.set(r.coveredPersonId, { ...r, updatedAt: now });
    }
    for (const g of model.groups || []) {
      if (g && g.id) {
        groups.set(g.id, {
          ...g,
          memberIds: Array.isArray(g.memberIds) ? [...g.memberIds] : [],
          updatedAt: g.updatedAt || now,
        });
      }
    }
    for (const [k, v] of Object.entries(model.settledTransfers || {})) {
      settledTransfers.set(k, { ...v });
    }
    pushAudit(auditLog, 'system', 'IMPORT_BACKUP', model.activity.name);
  });
}

export function encodeSnapshotToHashParam(doc) {
  const update = Y.encodeStateAsUpdate(doc);
  const compressed = deflateSync(update, { level: 6 });
  return bytesToBase64Url(compressed);
}

export function applySnapshotFromHashParam(doc, param) {
  if (!param) return false;
  const compressed = base64UrlToBytes(param);
  const update = inflateSync(compressed);
  Y.applyUpdate(doc, update, 'snapshot');
  return true;
}

export function seedDemoActivity(doc, roomId, lang = 'zh-HK') {
  const isZh = lang === 'zh-HK';
  const peopleData = [
    {
      id: 'person_karina',
      name: 'Karina',
      order: 1,
      fpsId: 'DEMO-FPS-0000',
      paymeUrl: 'https://example.com/demo-payme-not-real',
    },
    { id: 'person_george', name: 'George', order: 2, fpsId: '', paymeUrl: '' },
    { id: 'person_alice', name: 'Alice', order: 3, fpsId: 'demo-alice@example.invalid', paymeUrl: '' },
    { id: 'person_mandy', name: 'Mandy', order: 4, fpsId: '', paymeUrl: '' },
    { id: 'person_karan', name: 'Karan', order: 5, fpsId: '', paymeUrl: '' },
    { id: 'person_lisa', name: 'Lisa', order: 6, fpsId: '', paymeUrl: '' },
  ];
  const allIds = peopleData.map((p) => p.id);

  initializeActivityMeta(doc, {
    id: roomId,
    name: isZh ? '深圳週末美食團（示範）' : 'Shenzhen Weekend Trip (Demo)',
    date: '2026-12-26',
    baseCurrency: 'HKD',
    settlementMode: 'coordinator',
    initialMembers: peopleData,
    isDemo: true,
  });

  mutateDoc(doc, ({ meta, expenses, proxies, fxRates, auditLog }) => {
    fxRates.set('RMB', 1.08);
    fxRates.set('JPY', 0.051);
    meta.set('coordinatorPersonId', 'person_karina');

    const demoExpenses = [
      {
        id: 'exp_demo_hsr',
        date: '2026-12-26',
        description: isZh ? '高鐵來回西九 → 福田 (6人)' : 'High-Speed Rail West Kowloon ↔ Futian',
        originalCurrency: 'HKD',
        originalAmountMinor: 90000,
        serviceChargeBps: 0,
        payerId: 'person_karina',
        participantIds: allIds,
        splitMode: 'equal',
        updatedBy: 'Karina',
      },
      {
        id: 'exp_demo_taxi_a',
        date: '2026-12-26',
        description: isZh ? '的士 A（福田去酒店）' : 'Taxi A (Station to Hotel)',
        originalCurrency: 'RMB',
        originalAmountMinor: 4200,
        serviceChargeBps: 0,
        payerId: 'person_alice',
        participantIds: ['person_alice', 'person_karan', 'person_mandy'],
        splitMode: 'equal',
        updatedBy: 'Alice',
      },
      {
        id: 'exp_demo_hotpot',
        date: '2026-12-26',
        description: isZh ? '牛肉火鍋晚餐 (+10% 服務費)' : 'Beef Hotpot Dinner (+10% service)',
        originalCurrency: 'RMB',
        originalAmountMinor: 118000,
        serviceChargeBps: 1000,
        payerId: 'person_karina',
        participantIds: allIds,
        splitMode: 'equal',
        updatedBy: 'Karina',
      },
      {
        id: 'exp_demo_massage',
        date: '2026-12-27',
        description: isZh ? '水療按摩（信用卡實扣港幣）' : 'Spa & Massage (card billed HKD)',
        originalCurrency: 'RMB',
        originalAmountMinor: 79600,
        serviceChargeBps: 0,
        settledBaseMinor: 86800,
        payerId: 'person_alice',
        participantIds: ['person_alice', 'person_mandy', 'person_lisa', 'person_karina'],
        splitMode: 'equal',
        updatedBy: 'Alice',
      },
      {
        id: 'exp_demo_cafe',
        date: '2026-12-27',
        description: isZh ? '手搖茶飲 + 烘焙手信' : 'Milk Tea & Bakery Souvenirs',
        originalCurrency: 'RMB',
        originalAmountMinor: 21500,
        serviceChargeBps: 0,
        payerId: 'person_mandy',
        participantIds: allIds,
        splitMode: 'equal',
        updatedBy: 'Mandy',
      },
    ];

    const now = new Date().toISOString();
    demoExpenses.forEach((exp) => {
      expenses.set(exp.id, {
        ...exp,
        fxRateOverride: null,
        settledBaseMinor: exp.settledBaseMinor || null,
        weights: null,
        exactSharesMinor: null,
        createdAt: now,
        updatedAt: now,
      });
    });

    proxies.set('person_george', {
      coveredPersonId: 'person_george',
      proxyPayerId: 'person_karina',
      updatedAt: now,
    });

    pushAudit(auditLog, 'system', 'SEED_DEMO', isZh ? '已載入香港＋深圳示範活動（George 由 Karina 代付）' : 'Loaded HK + SZ demo (Karina covers George)');
  });
}

// Local device helpers
export function getOrCreateDeviceId() {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = makeId('dev');
      window.localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return makeId('dev');
  }
}

export function getRememberedIdentity(roomId) {
  try {
    return window.localStorage.getItem(IDENTITY_KEY_PREFIX + roomId) || '';
  } catch {
    return '';
  }
}

export function setRememberedIdentity(roomId, personId) {
  try {
    if (personId) {
      window.localStorage.setItem(IDENTITY_KEY_PREFIX + roomId, personId);
    } else {
      window.localStorage.removeItem(IDENTITY_KEY_PREFIX + roomId);
    }
  } catch {
    // ignore
  }
}

const SYNC_META_PREFIX = 'splitledger_sync_v1_';

export function loadRoomSyncMeta(roomId) {
  try {
    const raw = window.localStorage.getItem(SYNC_META_PREFIX + roomId);
    if (!raw) return { pendingSync: false, lastSyncedAt: null };
    const parsed = JSON.parse(raw);
    return {
      pendingSync: Boolean(parsed?.pendingSync),
      lastSyncedAt: typeof parsed?.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return { pendingSync: false, lastSyncedAt: null };
  }
}

export function saveRoomSyncMeta(roomId, meta) {
  try {
    const next = {
      pendingSync: Boolean(meta?.pendingSync),
      lastSyncedAt: typeof meta?.lastSyncedAt === 'string' ? meta.lastSyncedAt : null,
    };
    window.localStorage.setItem(SYNC_META_PREFIX + roomId, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function clearRoomSyncMeta(roomId) {
  try {
    window.localStorage.removeItem(SYNC_META_PREFIX + roomId);
  } catch {
    // ignore storage errors
  }
}

let activePinAesKey = null;
let cachedEncryptedIndex = null;
let persistChain = Promise.resolve();

export function setEncryptedIndexSession(aesKey, initialList = []) {
  activePinAesKey = aesKey || null;
  cachedEncryptedIndex = Array.isArray(initialList) ? [...initialList] : [];
}

export function clearEncryptedIndexSession() {
  activePinAesKey = null;
  cachedEncryptedIndex = null;
}

function saveActivityIndexList(list) {
  const trimmed = (Array.isArray(list) ? list : []).slice(0, 50);
  if (activePinAesKey) {
    cachedEncryptedIndex = trimmed;
    const keySnapshot = activePinAesKey;
    persistChain = persistChain
      .then(() => saveEncryptedIndex(keySnapshot, trimmed))
      .catch(() => {});
    return trimmed;
  }
  if (hasPinLockEnabled()) {
    return [];
  }
  try {
    window.localStorage.setItem(INDEX_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
  return trimmed;
}

export function loadActivityIndex() {
  if (activePinAesKey) {
    return [...(cachedEncryptedIndex || [])];
  }
  if (hasPinLockEnabled()) {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(INDEX_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function upsertActivityIndex(entry) {
  try {
    const currentList = loadActivityIndex();
    const existing = currentList.find((item) => item.roomId === entry.roomId);
    const syncMeta = loadRoomSyncMeta(entry.roomId);
    const list = currentList.filter((item) => item.roomId !== entry.roomId);
    list.unshift({
      ...entry,
      hidden: entry.hidden !== undefined ? Boolean(entry.hidden) : Boolean(existing?.hidden),
      pendingSync: entry.pendingSync !== undefined
        ? Boolean(entry.pendingSync)
        : existing?.pendingSync !== undefined
          ? Boolean(existing.pendingSync)
          : syncMeta.pendingSync,
      lastSyncedAt: entry.lastSyncedAt !== undefined
        ? entry.lastSyncedAt
        : existing?.lastSyncedAt !== undefined
          ? existing.lastSyncedAt
          : syncMeta.lastSyncedAt,
      updatedAt: new Date().toISOString(),
    });
    saveActivityIndexList(list);
  } catch {
    // ignore
  }
}

export function setActivityHidden(roomId, hidden) {
  try {
    const list = loadActivityIndex();
    let changed = false;
    const next = list.map((item) => {
      if (item.roomId !== roomId) return item;
      changed = true;
      return {
        ...item,
        hidden: Boolean(hidden),
      };
    });
    if (changed) {
      return saveActivityIndexList(next);
    }
    return list;
  } catch {
    return [];
  }
}

export function updateActivityIndexSyncState(roomId, { pendingSync, lastSyncedAt }) {
  try {
    const list = loadActivityIndex();
    let changed = false;
    const next = list.map((item) => {
      if (item.roomId !== roomId) return item;
      changed = true;
      return {
        ...item,
        pendingSync: Boolean(pendingSync),
        lastSyncedAt: lastSyncedAt !== undefined ? lastSyncedAt : (item.lastSyncedAt || null),
      };
    });
    if (changed) {
      saveActivityIndexList(next);
    }
  } catch {
    // ignore
  }
}

export function removeFromActivityIndex(roomId) {
  try {
    const list = loadActivityIndex().filter((item) => item.roomId !== roomId);
    saveActivityIndexList(list);
    clearRoomSyncMeta(roomId);
    setRememberedIdentity(roomId, '');
  } catch {
    // ignore
  }
}
