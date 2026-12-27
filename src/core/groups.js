export function buildQuickSelectGroups(model, lang = 'zh-HK') {
  const people = model?.people || [];
  const orderMap = new Map(people.map((p, idx) => [p.id, idx]));
  const namesMap = new Map(people.map((p) => [p.id, p.name]));
  const validIds = new Set(people.map((p) => p.id));

  const sortByOrder = (ids) =>
    [...ids].sort((a, b) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999));

  const coveredByPayer = new Map();
  for (const rule of model?.proxyRules || []) {
    const { coveredPersonId, proxyPayerId } = rule || {};
    if (
      !coveredPersonId ||
      !proxyPayerId ||
      coveredPersonId === proxyPayerId ||
      !validIds.has(coveredPersonId) ||
      !validIds.has(proxyPayerId)
    ) {
      continue;
    }
    if (!coveredByPayer.has(proxyPayerId)) {
      coveredByPayer.set(proxyPayerId, new Set());
    }
    coveredByPayer.get(proxyPayerId).add(coveredPersonId);
  }

  const linkedNameByPayer = new Map();
  for (const grp of model?.groups || []) {
    if (grp?.linkedProxyPayerId && String(grp.name || '').trim()) {
      linkedNameByPayer.set(grp.linkedProxyPayerId, String(grp.name).trim());
    }
  }

  const familyGroups = [...coveredByPayer.entries()]
    .sort(([a], [b]) => (orderMap.get(a) ?? 999) - (orderMap.get(b) ?? 999))
    .map(([payerId, coveredSet]) => {
      const memberIds = sortByOrder(new Set([payerId, ...coveredSet]));
      const payerName = namesMap.get(payerId) || payerId;
      const defaultName =
        lang === 'zh-HK' ? `${payerName} 一家` : `${payerName}'s Family`;
      return {
        id: `family:${payerId}`,
        name: linkedNameByPayer.get(payerId) || defaultName,
        memberIds,
        kind: 'family',
        linkedProxyPayerId: payerId,
      };
    });

  const customGroups = [];
  for (const grp of model?.groups || []) {
    if (!grp || grp.linkedProxyPayerId) continue;
    const cleanName = String(grp.name || '').trim();
    if (!cleanName) continue;
    const uniqueValid = new Set(
      (grp.memberIds || []).filter((id) => validIds.has(id)),
    );
    if (uniqueValid.size === 0) continue;
    customGroups.push({
      id: String(grp.id),
      name: cleanName,
      memberIds: sortByOrder(uniqueValid),
      kind: 'custom',
      linkedProxyPayerId: '',
    });
  }

  return [...familyGroups, ...customGroups];
}

export function toggleGroupSelection(currentIds, groupMemberIds, allOrderedIds = []) {
  const currentSet = new Set(currentIds || []);
  const validGroup = [...new Set(groupMemberIds || [])];
  if (validGroup.length === 0) {
    return [...currentSet];
  }

  const selectedCount = validGroup.filter((id) => currentSet.has(id)).length;
  if (selectedCount === validGroup.length) {
    for (const id of validGroup) {
      currentSet.delete(id);
    }
  } else {
    for (const id of validGroup) {
      currentSet.add(id);
    }
  }

  if (allOrderedIds.length > 0) {
    const orderedSet = new Set(allOrderedIds);
    const ordered = allOrderedIds.filter((id) => currentSet.has(id));
    const extras = [...currentSet].filter((id) => !orderedSet.has(id));
    return [...ordered, ...extras];
  }
  return [...currentSet];
}
