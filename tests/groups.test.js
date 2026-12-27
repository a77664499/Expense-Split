import { describe, expect, it } from 'vitest';
import { buildQuickSelectGroups, toggleGroupSelection } from '../src/core/groups.js';

const samplePeople = [
  { id: 'stephen', name: 'Stephen', order: 1 },
  { id: 'helen', name: 'Helen', order: 2 },
  { id: 'c1', name: 'Child 1', order: 3 },
  { id: 'c2', name: 'Child 2', order: 4 },
  { id: 'peter', name: 'Peter', order: 5 },
];

describe('Quick-select groups helpers', () => {
  it('auto-derives family groups from proxyRules, respects linked group names, and keeps custom groups separate', () => {
    const model = {
      people: samplePeople,
      proxyRules: [
        { coveredPersonId: 'helen', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c1', proxyPayerId: 'stephen' },
        { coveredPersonId: 'c2', proxyPayerId: 'stephen' },
      ],
      groups: [
        {
          id: 'grp_family_custom',
          name: 'Stephen 一家四口',
          memberIds: ['stephen', 'helen'], // intentionally stale; proxyRules is source of truth
          linkedProxyPayerId: 'stephen',
        },
        {
          id: 'grp_car_a',
          name: 'A車',
          memberIds: ['peter', 'stephen', 'deleted_id'],
          linkedProxyPayerId: '',
        },
        {
          id: 'grp_adults',
          name: '大人組',
          memberIds: ['stephen', 'helen', 'peter'],
          linkedProxyPayerId: '',
        },
        {
          id: 'grp_empty',
          name: 'Empty Group',
          memberIds: ['missing_1'],
          linkedProxyPayerId: '',
        },
      ],
    };

    const groups = buildQuickSelectGroups(model, 'zh-HK');
    expect(groups).toHaveLength(3);

    expect(groups[0]).toEqual({
      id: 'family:stephen',
      name: 'Stephen 一家四口',
      memberIds: ['stephen', 'helen', 'c1', 'c2'],
      kind: 'family',
      linkedProxyPayerId: 'stephen',
    });

    expect(groups[1]).toEqual({
      id: 'grp_car_a',
      name: 'A車',
      memberIds: ['stephen', 'peter'], // sorted by people order and pruned invalid ID
      kind: 'custom',
      linkedProxyPayerId: '',
    });

    expect(groups[2].name).toBe('大人組');
  });

  it('uses localized default names when a family group has no linked custom name', () => {
    const model = {
      people: samplePeople,
      proxyRules: [{ coveredPersonId: 'helen', proxyPayerId: 'stephen' }],
      groups: [],
    };
    expect(buildQuickSelectGroups(model, 'zh-HK')[0].name).toBe('Stephen 一家');
    expect(buildQuickSelectGroups(model, 'en')[0].name).toBe("Stephen's Family");
  });

  it('toggles group selection cleanly across empty, full, and partial states preserving canonical order', () => {
    const allIds = ['stephen', 'helen', 'c1', 'c2', 'peter'];
    const family = ['stephen', 'helen', 'c1', 'c2'];

    // Empty -> Full
    expect(toggleGroupSelection([], family, allIds)).toEqual(['stephen', 'helen', 'c1', 'c2']);
    // Partial (e.g., Child 2 was unticked) -> Full
    expect(toggleGroupSelection(['stephen', 'helen', 'c1'], family, allIds)).toEqual(['stephen', 'helen', 'c1', 'c2']);
    // Full -> Empty (preserving outsiders like Peter)
    expect(toggleGroupSelection(['stephen', 'helen', 'c1', 'c2', 'peter'], family, allIds)).toEqual(['peter']);
  });
});
