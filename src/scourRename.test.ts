import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gitIn } from './batch.mjs';
import { registryOf } from './registry.mjs';
import { formerIdsFileOf, formerIdsIn, namesFileOf } from './scourIds.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { renameCommand, requireRenamed } from './scourRename.mjs';
import { renamedWordFor, withIdsRenamed } from './scourRenamePlan.mjs';
import { rulingsFileOf, rulingsUnder } from './scourRulings.mjs';
import { project } from './scourTestKit.ts';

const former = { text_3: 'text.runs' };

describe('withIdsRenamed', () => {
  it('renames ids and the names derived from them, and leaves prose, branches and the first id alone', () => {
    expect(renamedWordFor(former, 'text_3.0123456789')).toBe('text.runs.0123456789');
    expect(renamedWordFor(former, 'text_3~b2')).toBe('text.runs~b2');
    expect(renamedWordFor(former, 'text_3-b2')).toBe('text.runs-b2');
    expect(renamedWordFor(former, 'text_30')).toBe('text_30');
    expect(withIdsRenamed({ fix: ['text_3', 'lib'], at: { text_3: 1 }, branch: 'text_3', claim: 'text_3' }, former))
      .toEqual({ fix: ['text.runs', 'lib'], at: { 'text.runs': 1 }, branch: 'text_3', claim: 'text_3' });
    expect(withIdsRenamed({ area: 'text_3', parent: 'text', commit: 'c', files: [], occasions: [], defects: [] }, former))
      .toMatchObject({ area: 'text.runs', firstArea: 'text_3' });
    expect(withIdsRenamed({ area: 'text_3', name: 'text.lines', ids: ['D1'], branch: 'scour9-text_3-b1' }, former))
      .toEqual({ area: 'text.runs', aliases: ['text.lines', 'text_3'], ids: ['D1'], branch: 'scour9-text_3-b1' });
  });
});

describe('scour rename', () => {
  const setUp = () => {
    const p = project(['src', 'lib']);
    const { root, cfg, git } = p;
    const state = scourStateDirOf(cfg);
    const ledger = { area: 'src', commit: git('rev-parse', 'HEAD'), files: ['src/x.ts'], occasions: [{ n: 1 }], defects: [{ id: 'D1', claim: 'a leak in x', where: 'src/x.ts:1', sightings: [1], sources: { claude: [1] } }] };
    mkdirSync(join(state, 'src'), { recursive: true });
    writeFileSync(join(state, 'src', 'ledger.json'), JSON.stringify(ledger, null, 1));
    mkdirSync(join(state, 'fix-1', 'jobs', 'src~b1'), { recursive: true });
    writeFileSync(join(state, 'fix-1', 'record.json'), JSON.stringify({ run: 1, area: 'src', finished: 'x', batches: [{ n: 1, branch: 'scour1-src-b1' }] }));
    writeFileSync(join(state, 'delve-src.log'), 'log\n');
    writeFileSync(join(state, 'bumps.json'), '{"delve":["src"],"fix":[]}\n');
    writeFileSync(join(state, 'cuts.json'), '{"src":[["src/x.ts"]]}\n');
    const landed = join(root, '.skulkr', 'scour', 'src', ledger.commit.slice(0, 10));
    mkdirSync(landed, { recursive: true });
    writeFileSync(join(landed, 'ledger.json'), JSON.stringify(ledger, null, 1));
    writeFileSync(join(root, namesFileOf(cfg)), '{"src": "sources"}\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'ledgers');
    return p;
  };

  it('lists the moves bare, changing nothing, and refuses other scour commands until they are made', () => {
    const { root, cfg } = setUp();
    const said: string[] = [];
    const out = renameCommand(cfg, root, [], {}, (l: string) => said.push(l));
    expect(out.applied).toBe(false);
    expect(said.at(-2)).toBe('0 default names to freeze, 3 state paths and 1 landed ledger directory to move, 4 files to rewrite');
    expect(existsSync(join(scourStateDirOf(cfg), 'src'))).toBe(true);
    expect(() => requireRenamed(cfg, root, { src: 'sources' })).toThrow(/scour rename/);
  });

  it('applies them, the record in one commit, keeping every registry id', () => {
    const { root, cfg, git } = setUp();
    const before = registryOf(cfg, gitIn(root), root).map((e: any) => e.id);
    renameCommand(cfg, root, [], { apply: true }, () => {});
    const state = scourStateDirOf(cfg);
    expect(JSON.parse(readFileSync(join(state, 'sources', 'ledger.json'), 'utf8'))).toMatchObject({ area: 'sources', firstArea: 'src' });
    expect(existsSync(join(state, 'fix-1', 'jobs', 'sources~b1'))).toBe(true);
    expect(JSON.parse(readFileSync(join(state, 'fix-1', 'record.json'), 'utf8'))).toMatchObject({ area: 'sources', batches: [{ branch: 'scour1-src-b1' }] });
    expect(existsSync(join(state, 'delve-sources.log'))).toBe(true);
    expect(readFileSync(join(state, 'bumps.json'), 'utf8')).toBe('{"delve":["sources"],"fix":[]}\n');
    expect(readFileSync(join(state, 'cuts.json'), 'utf8')).toBe('{"src":[["src/x.ts"]]}\n');
    expect(git('status', '--porcelain')).toBe('');
    expect(git('log', '-1', '--format=%s')).toBe('move the ledgers of 1 renamed scour area to their ids');
    expect(existsSync(join(root, '.skulkr', 'scour', 'sources'))).toBe(true);
    const after = registryOf(cfg, gitIn(root), root);
    expect(after.map((e: any) => e.id)).toEqual(before);
    expect(after[0].sightings[0].ledger).toMatch(/^sources@/);
    expect(() => requireRenamed(cfg, root, { src: 'sources' })).not.toThrow();
  });

  it('refuses to apply while a ledger is held by a live process', () => {
    const { root, cfg } = setUp();
    writeFileSync(join(scourStateDirOf(cfg), 'src', 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), does: 'delve' }));
    expect(() => renameCommand(cfg, root, [], { apply: true }, () => {})).toThrow(/src is held by a live delve/);
    expect(existsSync(join(scourStateDirOf(cfg), 'src'))).toBe(true);
  });

  it("applies past live work on an area it does not touch, a paused delve's included", () => {
    const { root, cfg } = setUp();
    const state = scourStateDirOf(cfg);
    mkdirSync(join(state, 'lib'), { recursive: true });
    writeFileSync(join(state, 'lib', 'ledger.json'), JSON.stringify({ area: 'lib', commit: 'c', files: [], occasions: [], defects: [] }));
    writeFileSync(join(state, 'lib', 'lock'), JSON.stringify({ pid: process.pid, at: new Date().toISOString(), does: 'delve' }));
    writeFileSync(join(state, 'pause.json'), JSON.stringify({ delve: new Date().toISOString() }));
    renameCommand(cfg, root, [], { apply: true }, () => {});
    expect(existsSync(join(state, 'sources', 'ledger.json')) && existsSync(join(state, 'lib', 'lock'))).toBe(true);
  });

  it('reads no live area id as a former one, though the former ids say it was', () => {
    const { root, cfg } = project(['src', 'lib']);
    const state = scourStateDirOf(cfg);
    mkdirSync(join(state, 'src'), { recursive: true });
    writeFileSync(join(state, 'src', 'ledger.json'), JSON.stringify({ area: 'src', commit: 'c0ffee', files: ['src/x.ts'], occasions: [], defects: [] }));
    mkdirSync(join(root, '.skulkr', 'scour'), { recursive: true });
    // src gave up its name to lib once, and a later partition made src again.
    writeFileSync(join(root, formerIdsFileOf(cfg)), '{"src": "lib", "old": "src"}\n');
    writeFileSync(join(root, rulingsFileOf(cfg)), `${JSON.stringify({ area: 'src', commit: 'c0ffee', id: 'D1', ruling: 'dismiss', why: 'x' })}\n`);
    expect(formerIdsIn(cfg, root)).toEqual({ old: 'src' });
    expect(() => requireRenamed(cfg, root, formerIdsIn(cfg, root))).not.toThrow();
    expect(rulingsUnder(cfg, root).map((r: any) => r.area)).toEqual(['src']);
    const said: string[] = [];
    expect(renameCommand(cfg, root, [], {}, (l: string) => said.push(l)).plan).toMatchObject({ moves: [], landed: [], rewrites: [] });
  });
});
