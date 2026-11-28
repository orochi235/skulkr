import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from './config.mjs';
import { landedLedgersUnder } from './scourPaths.mjs';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('landedLedgersUnder', () => {
  it('skips files beside the area directories, such as rulings.jsonl', () => {
    const root = mkdtempSync(join(tmpdir(), 'skulkr-paths-'));
    dirs.push(root);
    const cfg = resolveConfig({ name: 'p', root }, { root });
    const scour = join(root, cfg.record.dir, 'scour');
    mkdirSync(join(scour, 'x', 'abcdef1234'), { recursive: true });
    writeFileSync(join(scour, 'x', 'abcdef1234', 'ledger.json'), JSON.stringify({ area: 'x', commit: 'abcdef1234ff' }));
    writeFileSync(join(scour, 'x', 'notes.txt'), '');
    writeFileSync(join(scour, 'rulings.jsonl'), '{}\n');
    expect(landedLedgersUnder(cfg, root).map(({ area, short }) => `${area}@${short}`)).toEqual(['x@abcdef1234']);
  });
});
