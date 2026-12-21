import { describe, expect, it } from 'vitest';
import { pagesShown } from './pageView';

describe('the page switch', () => {
  it('offers the Audits page only where the prefs show it, or it is the page shown', () => {
    expect(pagesShown(false, 'saturation').map((p) => p.value)).toEqual(['saturation', 'questions', 'dredge']);
    expect(pagesShown(true, 'dredge').map((p) => p.value)).toEqual(['saturation', 'questions', 'dredge', 'audits']);
    expect(pagesShown(false, 'audits').map((p) => p.value)).toEqual(['saturation', 'questions', 'dredge', 'audits']);
  });
});
