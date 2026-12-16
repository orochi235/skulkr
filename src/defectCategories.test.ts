import { describe, expect, it } from 'vitest';
import { CATEGORIES, categoriesOf, categoryPrompt } from './defectCategories.mjs';

describe('defect categories', () => {
  it('asks for every defect by id, with its claim and triage, and lists every category', () => {
    const prompt = categoryPrompt([{ id: 'd-1', claim: 'A\nleak', triage: { cause: 'no dispose', scenario: 'close twice' } }, { id: 'd-2', claim: 'NaN width' }]);
    expect(prompt).toContain('d-1 | A leak | no dispose | close twice');
    expect(prompt).toContain('d-2 | NaN width |  | ');
    for (const [c] of CATEGORIES) expect(prompt).toContain(`- ${c}: `);
  });

  it('keeps only the asked ids with known categories, from a reply that wraps its JSON in prose', () => {
    const reply = 'Here:\n```json\n{"d-1": "lifecycle", "d-2": "made-up", "d-9": "ui"}\n```';
    expect(categoriesOf(reply, ['d-1', 'd-2'])).toEqual({ 'd-1': 'lifecycle' });
    expect(() => categoriesOf('none', ['d-1'])).toThrow('no JSON object');
  });
});
