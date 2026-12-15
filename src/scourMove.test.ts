import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { carriedAtOf } from './scourMove.mjs';
import { project } from './scourTestKit.ts';

describe('carriedAtOf', () => {
  it("counts a receiver's inherited passes as before its code moved where its files changed since they reviewed them", () => {
    const p = project(['src', 'lib']);
    const reviewed = p.git('rev-parse', 'HEAD');
    writeFileSync(join(p.root, 'src', 'x.ts'), 'export const x = 2;\n');
    p.git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qam', 'fix run lands');
    const now = p.git('rev-parse', 'HEAD');
    const carried = { area: 'parent', commit: reviewed, occasions: [{ n: 1 }, { n: 2 }, { n: 3 }], after: 0 };
    expect(carriedAtOf(p.root, carried, ['src/x.ts'], now).after).toBe(3);
    expect(carriedAtOf(p.root, carried, ['lib/x.ts'], now).after).toBe(0);
  });
});
