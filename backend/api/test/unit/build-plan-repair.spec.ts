import { repairBuildPlan, validateBuildPlan } from '../../src/generated-catalog/build-plan';
import { parseCompactResponse } from '../../src/generated-catalog/compact-component';

describe('generic build plan repair', () => {
  const parts = [{ type: 'pcb' }, { type: 'header' }, { type: 'pad' }];
  it('keeps the most specific of duplicate operations and re-points parents (INA219 pattern)', () => {
    const plan = [
      { builder: 'pcb', part: 0 },
      { builder: 'ring', part: 2, parent: 0, anchor: 'top', count: 2, step: [20, 0, 0] },
      { builder: 'ring', part: 2, parent: 0, anchor: 'top', count: 2, step: [20, 0, 0], position: [-10, 0, 7] },
      { builder: 'maleHeader', part: 1, parent: 0, anchor: 'top' },
    ];
    const { raw, repairs } = repairBuildPlan({ parts, buildPlan: plan }) as any;
    expect(repairs).toEqual(['removed redundant operation 1 for part 2']);
    expect(raw.buildPlan.map((o: any) => o.part)).toEqual([0, 2, 1]);
    expect(raw.buildPlan[1].position).toEqual([-10, 0, 7]);
    expect(validateBuildPlan(raw.buildPlan, ['a', 'b', 'c']).error).toBeUndefined();
  });
  it('leaves conflicting geometry and invalid operations for validation to reject', () => {
    const conflict = { parts, buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1, parent: 0, position: [1, 0, 0] }, { builder: 'box', part: 1, parent: 0, position: [2, 0, 0] }, { builder: 'box', part: 2, parent: 0 }] };
    expect(repairBuildPlan(conflict)).toEqual({ raw: conflict, repairs: [] });
    expect(validateBuildPlan(conflict.buildPlan, ['a', 'b', 'c']).error).toMatch(/operation 2/);
    const builder = { parts, buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1, parent: 0 }, { builder: 'cylinder', part: 1, parent: 0 }, { builder: 'box', part: 2, parent: 0 }] };
    expect(repairBuildPlan(builder).repairs).toEqual([]);
    const invalid = { parts, buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'laser', part: 1 }, { builder: 'box', part: 1, parent: 0 }, { builder: 'box', part: 2, parent: 0 }] };
    expect(repairBuildPlan(invalid).repairs).toEqual([]);
  });
  it('applies at parse time and records the repairs without adding JSON fields', () => {
    const text = JSON.stringify({ parts, buildPlan: [{ builder: 'pcb', part: 0 }, { builder: 'box', part: 1, parent: 0 }, { builder: 'box', part: 1, parent: 0, position: [1, 0, 0] }, { builder: 'box', part: 2, parent: 2 }] });
    const parsed = parseCompactResponse(text) as any;
    expect(parsed.buildPlanRepairs).toEqual(['removed redundant operation 1 for part 1', 'operation 3 parent 2 -> 1']);
    expect(parsed.buildPlan[2].parent).toBe(1);
    expect(Object.keys(parsed)).toEqual(['parts', 'buildPlan']);
  });
});
