/**
 * `fixTrial.mjs`'s cases: past scour fixes that a trial can replay. Each is one batch of one defect whose fixer said
 * `fixed`, whose verify passed, and whose commits, kept as `fix.mbox` in the run's state, changed a test file. Those
 * commits are the reference fix, made on the very commit a trial's fixer starts from, and their test files are the
 * hidden tests a candidate fix is checked by.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { landedLedgersUnder, scourStateDirOf } from '../src/scourPaths.mjs';
import { currentIdFor, formerIdsIn } from '../src/scourIds.mjs';
import { areaRecordsOf } from '../src/fixRun.mjs';
import { isTestPath } from '../src/verify.mjs';

/** The paths a patch series in `mbox` changes, each once, in order. */
export const mboxPaths = (mbox) => [...new Set([...mbox.matchAll(/^diff --git a\/(\S+) b\//gm)].map((m) => m[1]))];

/**
 * Every replayable case under `root`: `{ key, run, area, defect, ledgerCommit, files, base, mbox, paths, tests,
 * refCostUsd, refMinutes }`, `key` `fix-<run>/<defect id>`, `base` the commit the fixer started from, `files` the area's
 * files as the fix run gave them, `tests` the test files the reference fix changed. Cases changing more than `maxPaths`
 * paths are left out: a sweeping fix is no fair test of one defect.
 */
export const fixCasesUnder = (cfg, root, { maxPaths = 12 } = {}) => {
  const dir = join(root, cfg.record.dir, 'scour');
  if (!existsSync(dir)) return [];
  const former = formerIdsIn(cfg, root);
  const ledgers = landedLedgersUnder(cfg, root);
  const state = scourStateDirOf(cfg);
  return readdirSync(dir).flatMap((name) => {
    const run = Number(/^fix-(\d+)$/.exec(name)?.[1]);
    if (!run) return [];
    let r;
    try { [r] = areaRecordsOf(JSON.parse(readFileSync(join(dir, name, 'record.json'), 'utf8'))); } catch { return []; }
    if (!r?.ledgerCommit || r.guided) return [];
    const area = currentIdFor(former, r.area);
    const ledger = ledgers.find((l) => l.short === r.ledgerCommit.slice(0, 10) && (l.area === area || l.area === r.area))?.ledger;
    if (!ledger) return [];
    return (r.batches ?? []).flatMap((b) => {
      if (b.guided || b.defects?.length !== 1 || b.verdicts?.[0]?.verdict !== 'fixed' || b.verify?.ok !== true) return [];
      const defect = ledger.defects.find((d) => d.id === b.defects[0].id);
      const areas = join(state, name, 'areas');
      const mboxPath = existsSync(areas) ? readdirSync(areas).filter((a) => a.endsWith(`-b${b.n}`)).map((a) => join(areas, a, 'fix.mbox')).find(existsSync) : null;
      if (!defect || !mboxPath) return [];
      const mbox = readFileSync(mboxPath, 'utf8');
      const paths = mboxPaths(mbox);
      const tests = paths.filter(isTestPath);
      if (!tests.length || paths.length > maxPaths) return [];
      return [{
        key: `${name}/${defect.id}`, run, area, defect, ledgerCommit: r.ledgerCommit,
        files: [...new Set([...ledger.files, ...(b.defects[0].files ?? [])])], base: b.on ?? r.commit, mbox, paths, tests,
        refCostUsd: b.costUsd ?? null, refMinutes: b.minutes ?? null,
      }];
    });
  }).sort((a, b) => a.run - b.run);
};

const IDENTITY = ['-c', 'user.name=skulkr', '-c', 'user.email=skulkr@localhost'];

/**
 * A scratch worktree's git: lays patch series on `base` and the reference's test files over them, one call at a time
 * (callers serialize), each answering a patch series from `base` to write to a file.
 */
export const createOverlay = (wt) => {
  const git = (...args) => execFileSync('git', [...IDENTITY, '-C', wt, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  const reset = (base) => {
    git('checkout', '-q', '--detach', base);
    git('reset', '-q', '--hard', base);
    git('clean', '-qfdx', '-e', 'node_modules');
  };
  /** `mbox` laid on `base`, or false when it does not apply. */
  const apply = (base, mbox, scratch) => {
    reset(base);
    if (!mbox) return true;
    const file = join(scratch, 'apply.mbox');
    writeFileSync(file, mbox);
    try {
      git('am', '-q', '--3way', '--keep-cr', file);
      return true;
    } catch {
      try { git('am', '--abort'); } catch { /* nothing to abort */ }
      return false;
    }
  };
  return {
    /** The contents `paths` hold once `mbox` is laid on `base`; a path it deletes is left out. */
    contentsAfter: (base, mbox, paths, scratch) => {
      if (!apply(base, mbox, scratch)) throw new Error('the reference fix does not apply on its own base');
      return new Map(paths.filter((p) => existsSync(join(wt, p))).map((p) => [p, readFileSync(join(wt, p), 'utf8')]));
    },
    /** `mbox` (or nothing) laid on `base` with `tests` written over it as one more commit, as a series from `base`;
     *  null when `mbox` does not apply. */
    seriesWith: (base, mbox, tests, scratch) => {
      if (!apply(base, mbox, scratch)) return null;
      for (const [p, text] of tests) {
        mkdirSync(dirname(join(wt, p)), { recursive: true });
        writeFileSync(join(wt, p), text);
      }
      git('add', '-A', '--', ...tests.keys());
      git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'trial: the reference fix\'s tests');
      return git('format-patch', '--stdout', `${base}..HEAD`);
    },
  };
};
