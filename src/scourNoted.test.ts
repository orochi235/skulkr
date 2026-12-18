import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ledgerDirOf, ledgerOf, writeLedger } from './ledger.mjs';
import { NOTED, estimateOf, yieldRows } from './saturation.mjs';
import { notedSectionOf, withNotedBy } from './scourNoted.mjs';
import { calibrationOf, nextPriceOf } from './scourPrice.mjs';
import { rulingsFileOf } from './scourRulings.mjs';
import { project } from './scourTestKit.ts';

const at = (n: number) => `2026-12-${String(n).padStart(2, '0')}T00:00:00.000Z`;
const defect = (id: string, ...sightings: number[]) => ({ id, claim: `claim ${id}`, where: `src/x.ts:${id.slice(1)}`, sightings, firstOccasion: sightings[0], sources: { claude: sightings } });
/** Six passes, one a day: D1 found by every one, D2 by two, D3 by one. */
const ledger = () => ({
  area: 'src', commit: 'c', files: ['src/x.ts'],
  occasions: Array.from({ length: 6 }, (_, i) => ({ n: i + 1, source: 'claude', at: at(i + 1), costUsd: 1, findings: 1 })),
  defects: [defect('D1', 1, 2, 3, 4, 5, 6), defect('D2', 2, 3), defect('D3', 4)],
});
const rule = (id: string, ruling: string, day: number, why = 'by design') => ({ area: 'src', commit: 'c', id, ruling, why, date: at(day) });
const notedIn = (l: { defects: any[] }) => l.defects.filter((d) => d[NOTED]).map((d) => d.id);

describe('withNotedBy', () => {
  it('notes a defect dismissed and sighted since, and none only sighted before its ruling or ruled another way', () => {
    expect(notedIn(withNotedBy(ledger(), [rule('D1', 'dismiss', 3), rule('D2', 'dismiss', 5), rule('D3', 'filed', 1)]))).toEqual(['D1']);
  });

  it('drops the note once a later ruling sends the defect back', () => {
    const noted = withNotedBy(ledger(), [rule('D1', 'dismiss', 3)]);
    expect(notedIn(withNotedBy(noted, [rule('D1', 'dismiss', 3), rule('D1', 'fix', 6)]))).toEqual([]);
    expect(notedIn(withNotedBy(noted, []))).toEqual([]);
  });

  it('follows a carried defect to the ruling on the one it was', () => {
    const l = ledger();
    const carried = { ...l, area: 'part', defects: [{ ...l.defects[0], id: 'D9', carried: { area: 'src', commit: 'c', id: 'D1', sightings: [] } }] };
    expect(notedIn(withNotedBy(carried, [rule('D1', 'dismiss', 3)]))).toEqual(['D9']);
  });
});

describe('a noted defect', () => {
  const noted = () => withNotedBy(ledger(), [rule('D1', 'dismiss', 3)]);
  const without = () => ({ ...ledger(), defects: ledger().defects.slice(1) });

  it('counts in no estimate or price', () => {
    expect(estimateOf(noted())).toEqual(estimateOf(without()));
    expect(estimateOf(noted()).nextNew).toBeGreaterThan(estimateOf(ledger()).nextNew!);
    expect(yieldRows(noted()).at(-1)!.stats).toEqual(yieldRows(without()).at(-1)!.stats);
    expect(nextPriceOf(noted())).toEqual(nextPriceOf(without()));
    expect(calibrationOf([noted()])).toEqual(calibrationOf([without()]));
  });

  it('is told to reviewers with its reason, and nothing is when none is noted', () => {
    expect(notedSectionOf(noted())).toContain('- claim D1 (`src/x.ts:1`). Ruled: by design');
    expect(notedSectionOf(noted())).not.toContain('claim D2');
    expect(notedSectionOf(ledger())).toBe('');
  });

  it('is marked as the ledger is read, from the rulings as they stand, and never stored', () => {
    const { cfg, root } = project();
    const file = join(root, rulingsFileOf(cfg));
    mkdirSync(dirname(file), { recursive: true });
    writeLedger(cfg, ledger());
    expect(notedIn(ledgerOf(cfg, 'src'))).toEqual([]);
    writeFileSync(file, `${JSON.stringify(rule('D1', 'dismiss', 3))}\n`);
    expect(notedIn(ledgerOf(cfg, 'src'))).toEqual(['D1']);
    writeLedger(cfg, ledgerOf(cfg, 'src'));
    expect(JSON.parse(readFileSync(join(ledgerDirOf(cfg, 'src'), 'ledger.json'), 'utf8'))).toEqual(ledger());
    writeFileSync(file, `${JSON.stringify(rule('D1', 'dismiss', 3))}\n${JSON.stringify(rule('D1', 'fix', 4))}\n`);
    expect(notedIn(ledgerOf(cfg, 'src'))).toEqual([]);
  });
});
