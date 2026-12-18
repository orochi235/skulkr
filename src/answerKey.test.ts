import { describe, expect, it } from 'vitest';
import { keyIdsOf } from './answerKey.mjs';

const ledger = {
  commit: 'a',
  spotFixes: [{ after: 2, from: 'a', to: 'b' }],
  occasions: [{ n: 1 }, { n: 2 }, { n: 3, reviewed: 'a' }, { n: 4 }],
  defects: [
    { id: 'D1', firstOccasion: 1, sightings: [1] },
    { id: 'D2', firstOccasion: 2, sightings: [2] },
    { id: 'D3', firstOccasion: 3, sightings: [3] },
    { id: 'D4', firstOccasion: 4, sightings: [4] },
    { id: 'D5', firstOccasion: null, sightings: [] },
    { id: 'D6', firstOccasion: 1, sightings: [1] },
  ],
};
const classes = new Map([...['D1', 'D2', 'D3', 'D4', 'D5'].map((id) => [id, 'confirmed'] as const), ['D6', 'dismissed'] as const]);

describe('keyIdsOf', () => {
  it('keys only confirmed defects first seen by a pass over the ledger\'s own commit', () => {
    expect(keyIdsOf(ledger, classes)).toEqual(['D1', 'D2', 'D3']);
  });
});
