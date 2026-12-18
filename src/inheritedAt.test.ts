import { expect, it } from 'vitest';
import { inheritedAtOf } from './scourCarried.mjs';

const ledger = (area: string, at: string[], carried?: object) => ({ area, commit: `${area}00000000000`, occasions: at.map((t) => ({ at: t })), ...(carried ? { carried } : {}) });
const link = (from: { area: string; commit: string; occasions: object[] }) => ({ area: from.area, commit: from.commit, occasions: from.occasions });

it("dates inherited passes by the donor's, or by its own donor's where it reviewed nothing", () => {
  const first = ledger('first', ['1', '2']);
  const middle = ledger('middle', [], link(first));
  const last = ledger('last', ['9'], link(middle));
  const donorOf = (l: { area: string }) => [first, middle].find((x) => x.area === l.area);
  expect(inheritedAtOf(middle, donorOf)).toEqual(['1', '2']);
  expect(inheritedAtOf(last, donorOf)).toEqual(['1', '2']);
  expect(inheritedAtOf(last, () => undefined)).toEqual([]);
  expect(inheritedAtOf(first, donorOf)).toEqual([]);
});
