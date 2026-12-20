import { beforeAll, describe, expect, it } from 'vitest';
import { writeLedger } from './ledger.mjs';
import { writeFixQueue } from './scourFixQueue.mjs';
import { ruleDefects } from './scourRulings.mjs';
import { symptomLines, symptomsCommand, unreadSymptomsIn, unreadSymptomsLine } from './scourSymptoms.mjs';
import { project } from './scourTestKit.ts';

beforeAll(() => {
  Object.assign(process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' });
});

const setUp = () => {
  const { cfg, git, root } = project();
  const defect = (k: number) => ({ id: `D${k}`, claim: `claim ${k}`, where: `src/f.ts:${k}`, cause: `cause ${k}`, sightings: [1], ...(k === 2 ? { recurs: 'D1' } : {}) });
  const ledger = { area: 'src', commit: git('rev-parse', 'main'), files: ['src/f.ts'], occasions: [{}], defects: [1, 2, 3].map(defect) };
  writeLedger(cfg, ledger);
  writeFixQueue(cfg, ['src']);
  const unread = () => unreadSymptomsIn(cfg, root).flatMap((a) => a.defects.map((d: { id: string }) => d.id));
  return { cfg, root, ledger, unread };
};

describe('scour symptoms', () => {
  it('lists a queued area\'s defects until each is ruled on or marked read', () => {
    const { cfg, root, ledger, unread } = setUp();
    expect(unread()).toEqual(['D1', 'D2', 'D3']);
    expect(unreadSymptomsLine(unreadSymptomsIn(cfg, root))).toMatch(/^3 queued defects in 1 area /);
    ruleDefects(cfg, root, ledger, ['D1'], 'fix', { why: 'one owner for both', where: undefined }, () => {});
    expect(unread()).toEqual(['D2', 'D3']);
    symptomsCommand(cfg, root, ['src', 'D2'], { read: true }, () => {});
    expect(unread()).toEqual(['D3']);
    symptomsCommand(cfg, root, ['src'], { read: true }, () => {});
    expect(unread()).toEqual([]);
    expect(unreadSymptomsLine(unreadSymptomsIn(cfg, root))).toBeNull();
  });

  it('shows the cause each record names and the fixed defects it recurs from', () => {
    const { cfg, root } = setUp();
    const lines = symptomLines(unreadSymptomsIn(cfg, root));
    expect(lines).toContain('      cause: cause 2');
    expect(lines).toContain('      recurs: [D1] claim 1');
  });

  it('lists nothing for an area off the queue, and still reads one named', () => {
    const { cfg, root, unread } = setUp();
    writeFixQueue(cfg, []);
    expect(unread()).toEqual([]);
    expect(unreadSymptomsIn(cfg, root, ['src'])[0].defects).toHaveLength(3);
  });

  it('refuses to mark the whole queue, or an id the ledger does not hold', () => {
    const { cfg, root } = setUp();
    expect(() => symptomsCommand(cfg, root, [], { read: true }, () => {})).toThrow(/takes an area/);
    expect(() => symptomsCommand(cfg, root, ['src', 'D9'], { read: true }, () => {})).toThrow(/no defect D9/);
  });
});
