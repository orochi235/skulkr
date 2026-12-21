import { describe, expect, it } from 'vitest';
import { hashFor, readHash } from './hash';

const audits = { view: 'audits', area: null, question: null } as const;
const scour = { view: 'saturation', area: null, question: null } as const;

describe('the URL hash', () => {
  it('names the tenant and, after an @, the past round the map is shown after', () => {
    expect(readHash('#weasel/audits')).toEqual({ tenant: 'weasel', round: null, ...audits });
    expect(readHash('#weasel@41/audits')).toEqual({ tenant: 'weasel', round: 41, ...audits });
    expect(readHash('#weasel@soon/audits')).toEqual({ tenant: 'weasel', round: null, ...audits });
  });

  it('shows the Scour page for a hash naming no page, unless it names a round', () => {
    expect(readHash('#weasel')).toEqual({ tenant: 'weasel', round: null, ...scour });
    expect(readHash('')).toEqual({ tenant: '', round: null, ...scour });
    expect(readHash('#%E0%A4%A')).toEqual({ tenant: '', round: null, ...scour });
    expect(readHash('#weasel@41')).toEqual({ tenant: 'weasel', round: 41, ...audits });
  });

  it('names the saturation page after a slash, and the area picked on it after another', () => {
    expect(readHash('#weasel/saturation')).toEqual({ tenant: 'weasel', round: null, view: 'saturation', area: null, question: null });
    expect(readHash('#weasel/saturation/core.animation')).toEqual({ tenant: 'weasel', round: null, view: 'saturation', area: 'core.animation', question: null });
    expect(readHash('#weasel/elsewhere/x')).toEqual({ tenant: 'weasel', round: null, ...scour });
  });

  it('reads back what it writes, a tenant holding an @ or a slash among them', () => {
    for (const state of [
      { tenant: 'weasel', round: 41, ...audits }, { tenant: 'a@b', round: null, ...audits }, { tenant: 'a@b', round: 7, ...audits },
      { tenant: 'a/b', round: null, view: 'saturation', area: 'x.y', question: null }, { tenant: 'weasel', round: null, view: 'saturation', area: null, question: null },
    ] as const) {
      expect(readHash(hashFor(state))).toEqual(state);
    }
    expect(hashFor({ tenant: 'weasel', round: null })).toBe('#weasel/scour');
    expect(hashFor({ tenant: 'weasel', round: 41, view: 'audits' })).toBe('#weasel@41/audits');
    expect(hashFor({ tenant: 'weasel', round: null, view: 'saturation', area: 'core.animation' })).toBe('#weasel/scour/core.animation');
    expect(readHash('#weasel/scour/x').view).toBe('saturation');
  });

  it('names the Questions page, and the question picked on it by area and defect', () => {
    const q = (area: string | null, question: string | null) => ({ tenant: 'weasel', round: null, view: 'questions' as const, area, question });
    expect(readHash('#weasel/questions')).toEqual(q(null, null));
    expect(readHash('#weasel/questions/core.store')).toEqual(q('core.store', null));
    expect(readHash('#weasel/questions/core.store/D14')).toEqual(q('core.store', 'D14'));
    for (const state of [q(null, null), q('core.store', null), q('core.store', 'D14'), q('ui.components.Dial', 'D3')] as const) {
      expect(readHash(hashFor(state))).toEqual(state);
    }
    expect(hashFor(q('core.store', 'D14'))).toBe('#weasel/questions/core.store/D14');
    expect(hashFor(q(null, null))).toBe('#weasel/questions');
  });
});
