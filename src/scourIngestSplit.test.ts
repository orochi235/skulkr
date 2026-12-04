import { describe, expect, it } from 'vitest';
import { splitReportOf } from './scourIngestSplit.mjs';

const parts = [
  { id: 'animator_1', files: ['packages/animator/src/loop.ts', 'packages/animator/src/clip.ts'] },
  { id: 'animator_2', files: ['packages/animator/src/rig/weights.ts'] },
];
const report = `# Single review pass for \`animator\`

Snapshot \`6d6307fe81\`. Scope is the 35 files.

| Pass | Focus | New | Distinct |
|---:|---|---:|---:|
| 1 | Lifecycle | 3 | 3 |

### 1. Loop drops its handle

[loop.ts](packages/animator/src/loop.ts#L79) · Low

The loop overwrites it.

### 2. Weights sum past one

- Where \`packages/animator/src/rig/weights.ts:12\`

### 3. Outside every part

- Where \`packages/other/src/x.ts:4\`

No runtime tests were run.`;

describe('splitReportOf', () => {
  it("deals each finding to the part holding its first cited file, and gives every part the report's shared text", () => {
    const { reports, leftOut } = splitReportOf(report, 'animator', parts);
    const one = reports.get('animator_1')!;
    const two = reports.get('animator_2')!;
    expect(one).toMatch(/^# Single review pass for `animator`\n\n> Dealt by skulkr from a review of `animator`/);
    expect(one).toContain('Loop drops its handle');
    expect(one).not.toContain('Weights sum past one');
    expect(two).toContain('Weights sum past one');
    expect(two).not.toContain('Loop drops its handle');
    for (const r of [one, two]) {
      expect(r).toContain('| 1 | Lifecycle | 3 | 3 |');
      expect(r).not.toContain('Outside every part');
    }
    expect(leftOut).toEqual(['### 3. Outside every part']);
    expect(splitReportOf(report, 'animator', [...parts, { id: 'animator_3', files: ['packages/animator/src/a.ts'] }]).empty).toEqual(new Set(['animator_3']));
  });

  it('resolves a file named by its tail alone', () => {
    const { reports } = splitReportOf('# R\n\n## D1\n\nIn `rig/weights.ts` line 3.\n', 'animator', parts);
    expect(reports.get('animator_2')).toContain('## D1');
    expect(reports.get('animator_1')).not.toContain('## D1');
  });

  it('gives a part with no finding of its own the shared text alone, and a report with no title a note first', () => {
    const { reports } = splitReportOf('Nothing found.', 'animator', parts);
    expect(reports.get('animator_1')).toMatch(/^\n> Dealt by skulkr[^\n]*\n\nNothing found\.$/);
  });
});
