import { describe, expect, it } from 'vitest';
import { EMPTY_STATE, normalizeState } from '../stateSchema.js';

const action = (overrides = {}) => ({
  id: 'custom_1',
  name: 'Test action',
  skill: 'Smithing',
  level: 10,
  xp: 25,
  interval: 2.5,
  directGp: 5,
  ...overrides,
});

const importState = (value, options = {}) => normalizeState(value, { base: EMPTY_STATE, ...options });

describe('state import validation', () => {
  it('keeps valid custom action inputs and outputs', () => {
    const result = importState({
      customActions: [action({
        inputs: [{ item: 'copper_ore', qty: 2 }],
        outputs: [{ item: 'bronze_bar', qty: 1 }],
      })],
    }, { strict: true });

    expect(result.ok).toBe(true);
    expect(result.state.customActions[0].inputs).toEqual([{ item: 'copper_ore', qty: 2 }]);
    expect(result.state.customActions[0].outputs).toEqual([{ item: 'bronze_bar', qty: 1 }]);
  });

  it('defaults missing inputs and outputs to empty arrays', () => {
    const result = importState({ customActions: [action()] }, { strict: true });

    expect(result.ok).toBe(true);
    expect(result.state.customActions[0].inputs).toEqual([]);
    expect(result.state.customActions[0].outputs).toEqual([]);
  });

  it('rejects malformed item quantities in strict imports', () => {
    const result = importState({
      customActions: [action({ inputs: [{ item: 'copper_ore', qty: -1 }] })],
    }, { strict: true });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('customActions[0].inputs[0] must have an item id and a non-negative quantity.');
  });

  it('rejects unsafe item ids in strict imports', () => {
    const result = importState({
      customActions: [action({ outputs: [{ item: '__proto__', qty: 1 }] })],
    }, { strict: true });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('customActions[0].outputs[0] must have an item id and a non-negative quantity.');
  });

  it('rejects non-array outputs in strict imports', () => {
    const result = importState({
      customActions: [action({ outputs: { item: 'bronze_bar', qty: 1 } })],
    }, { strict: true });

    expect(result.ok).toBe(false);
    expect(result.error).toBe('customActions[0].outputs must be an array.');
  });

  it('drops only the malformed entries during lenient loading', () => {
    const result = importState({
      customActions: [action({
        inputs: [{ item: 'copper_ore', qty: 2 }, { item: 'bad', qty: 'many' }, null],
      })],
    });

    expect(result.ok).toBe(true);
    expect(result.state.customActions[0].inputs).toEqual([{ item: 'copper_ore', qty: 2 }]);
  });

  it('drops malformed custom actions without discarding valid state', () => {
    const result = importState({
      gp: 1234,
      customActions: [action({ xp: 'lots' }), action({ id: 'custom_2', name: 'Valid' })],
    });

    expect(result.ok).toBe(true);
    expect(result.state.gp).toBe(1234);
    expect(result.state.customActions.map((entry) => entry.id)).toEqual(['custom_2']);
  });
});
