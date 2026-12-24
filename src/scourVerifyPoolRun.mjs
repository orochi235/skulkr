/**
 * One pooled verify (docs/scour.md "Verify pool"): each member's commits applied on its own commit, the tips merged
 * into one tree, the verify step run once over the union of the files they changed, and its verdict dealt back. A
 * failing test file is laid at the members whose changes reach it (`attribute.mjs`); those verify again alone, and
 * the rest pass. A failure no test file explains, or one laid at no member, sends every member to verify alone.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOB_OUT } from './config.mjs';
import { attribute, reachOf, workspacesIn } from './attribute.mjs';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { dispatch } from './dispatch.mjs';
import { jobDir, timeoutOf, treeLines } from './jobs.mjs';
import { q } from './text.mjs';
import { checksOnFleet, verdictIn, verifyLines, verifyOf } from './verify.mjs';

const IDENTITY = ['-c', 'user.name=skulkr', '-c', 'user.email=skulkr@localhost'];
/** How long the GUI probe may take per member, as `verify.mjs`'s own probe. */
const PROBE_SECONDS = 300;

/** The worktree name a pool run of process `pid` uses for its `k`th tree; `deadTreesIn` reads the pid back. */
const treeName = (cfg, pid, k) => `${cfg.naming.prefix}-vpool-${pid}-${k}`;
const TREE = /-vpool-(\d+)-[\w]+$/;

/** Each member's tip: its commits applied by `git am -3` on its own commit, detached. A member whose commits do not
 *  apply is answered `{ solo }`. */
const tipsOf = (cfg, root, members) => members.map((m, k) => {
  const tree = addWorktree(root, treeName(cfg, process.pid, `m${k}`), m.commit);
  try {
    gitIn(tree)(...IDENTITY, 'am', '-q', '--3way', '--keep-cr', m.mbox);
    const tip = gitIn(tree)('rev-parse', 'HEAD');
    const files = gitIn(tree)('diff', '--name-only', '--diff-filter=d', `${m.commit}..${tip}`).split('\n').filter(Boolean);
    return { ...m, tip, files };
  } catch {
    return { ...m, solo: 'its commits did not apply on their own commit' };
  } finally {
    removeWorktree(root, tree);
  }
});

/**
 * The pooled tree: the first member's tip, every other tip merged in. A member whose merge conflicts is answered
 * `{ solo }`. Answers `{ tree, members }`; `tree` stays for the caller to remove.
 */
const mergedTree = (cfg, root, members) => {
  const ok = members.filter((m) => !m.solo);
  const tree = addWorktree(root, treeName(cfg, process.pid, 'pool'), ok[0].tip);
  const git = gitIn(tree);
  const out = members.map((m) => {
    if (m.solo || m === ok[0]) return m;
    try {
      git(...IDENTITY, 'merge', '-q', '--no-ff', '--no-edit', m.tip);
      return m;
    } catch {
      try { git('merge', '--abort'); } catch { /* nothing to abort */ }
      return { ...m, solo: 'its commits conflict with the pool\'s' };
    }
  });
  return { tree, members: out };
};

/**
 * The pooled job: the verify step over the members' files with none of their commits applied (the tree holds them
 * all), then, for the plain part with a GUI probe, the probe once per member on that member's own tip, each answer
 * under `members/<k>/`. `proven` when every member's own final check passed at its tip.
 */
export const pooledShell = (cfg, members, { gui = false, proven = false } = {}) => {
  const verify = verifyOf(cfg);
  const fleet = checksOnFleet(cfg);
  const probe = !gui && verify.gui?.probe;
  const probes = probe ? members.flatMap((m, k) => [
    `mkdir -p ${JOB_OUT}/members/${k}`,
    `git checkout -q -f --detach ${m.tip}`,
    `VERIFY_BASE=${m.commit} perl -e 'alarm shift; exec @ARGV' ${PROBE_SECONDS} bash -c ${q(probe.replaceAll('{base}', '$VERIFY_BASE').replaceAll('{files}', m.files.join(' ')).replaceAll('{related}', m.files.map((f) => `--related=${f}`).join(' ')))} > ${JOB_OUT}/members/${k}/gui.txt 2> ${JOB_OUT}/members/${k}/gui.err; echo $? > ${JOB_OUT}/members/${k}/gui.exit`,
  ]) : [];
  return [
    'set -e', ...(cfg.setup.prelude ? [cfg.setup.prelude] : []), `rm -rf ${JOB_OUT} && mkdir -p ${JOB_OUT}`, ...treeLines(cfg), 'set +e',
    ...verifyLines(verify, gui ? { command: verify.gui.command, probe: null, fleet, gui, proven } : { probe: null, fleet, proven }),
    ...probes,
    'exit 0',
  ].join('\n');
};

/** What a member's verdict directory holds for a pooled verdict: its own files, its probe's answer, and `log`/`exit`. */
const dealTo = (m, k, out, { log, exit }) => {
  mkdirSync(m.to, { recursive: true });
  writeFileSync(join(m.to, 'verify.files'), `${m.files.join(' ')}\n`);
  for (const f of ['gui.txt', 'gui.exit', 'gui.err']) {
    const from = join(out, 'members', String(k), f);
    if (existsSync(from)) copyFileSync(from, join(m.to, f));
  }
  writeFileSync(join(m.to, 'verify.log'), log);
  writeFileSync(join(m.to, 'verify.exit'), `${exit}\n`);
};

/** The pool's verdict laid at its members: `{ [id]: { dir } | { solo } }`, each passing member's directory written. */
export const dealVerdict = (verdict, members, out, { reach }) => {
  const pooled = members.filter((m) => !m.solo);
  const names = (list) => list.map((m) => m.area).join(', ');
  const all = (why) => Object.fromEntries(members.map((m) => [m.id, { solo: m.solo ?? why }]));
  const head = (m) => `skulkr: pooled verify of ${names(pooled)} (${m.area} one of them)\n`;
  if (verdict.ok) {
    pooled.forEach((m, k) => dealTo(m, k, out, { log: head(m) + verdict.log, exit: verdict.exit }));
    return { ...all(), ...Object.fromEntries(pooled.map((m) => [m.id, { dir: m.to }])) };
  }
  if (verdict.unrun || verdict.timedOut || verdict.unhandled || !verdict.failedFiles.length || verdict.counts?.failed !== verdict.failedFiles.length) {
    return all(`the pooled verify ${verdict.why || 'failed'} with no test file to lay it at`);
  }
  const { byBranch, unattributed } = attribute(verdict.failedFiles, new Map(pooled.map((m) => [m.id, new Set(m.files)])), reach);
  if (unattributed.length) return all(`the pooled verify failed in ${unattributed.slice(0, 3).join(', ')}, which no member's changes reach`);
  return Object.fromEntries(members.map((m) => {
    if (m.solo) return [m.id, { solo: m.solo }];
    const files = byBranch.get(m.id);
    if (files) return [m.id, { solo: `the pooled verify failed in ${files.slice(0, 3).join(', ')}, which its changes reach` }];
    const k = pooled.indexOf(m);
    const blamed = [...byBranch.keys()].map((id) => members.find((x) => x.id === id).area);
    dealTo(m, k, out, { log: `${head(m)}skulkr: its failures (${verdict.failedFiles.slice(0, 3).join(', ')}) laid at ${blamed.join(', ')}; ${m.area} passes\n`, exit: 0 });
    return [m.id, { dir: m.to }];
  }));
};

/** Pool-run worktrees under `root` whose process has died, for `removeWorktree`. */
export const deadTreesIn = (cfg, root, alive) => {
  const dir = join(root, '.worktrees');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => n.startsWith(`${cfg.naming.prefix}-vpool-`)).filter((n) => !alive(Number(TREE.exec(n)?.[1]))).map((n) => join(dir, n));
};

/**
 * Runs one pooled verify of `members` (requests: `{ id, area, commit, mbox, to, extra, proven }`) from `ctx`, the
 * leading fix run's, in `runDir`. Answers each member's result by id (`dealVerdict`'s).
 */
export const runPool = async (ctx, members, { gui, runDir, say }) => {
  const { cfg, root } = ctx;
  const tipped = tipsOf(cfg, root, members);
  if (tipped.filter((m) => !m.solo).length < 2) return Object.fromEntries(tipped.map((m) => [m.id, { solo: m.solo ?? 'alone in the pool' }]));
  const { tree, members: merged } = mergedTree(cfg, root, tipped);
  try {
    const pooled = merged.filter((m) => !m.solo);
    if (pooled.length < 2) return Object.fromEntries(merged.map((m) => [m.id, { solo: m.solo ?? 'alone in the pool' }]));
    const git = gitIn(tree);
    const head = git('rev-parse', 'HEAD');
    const extra = [...new Set(pooled.flatMap((m) => [...m.files, ...(m.extra ?? [])]))];
    say(`verify pool: ${pooled.map((m) => m.area).join(', ')}${gui ? ', GUI part' : ''}, over ${extra.length} files`);
    const sub = { ...ctx, frozen: tree, commit: head, frozenTree: git('rev-parse', 'HEAD^{tree}'), nightDir: runDir };
    const to = jobDir(runDir, 'pool', gui ? 'verify-gui' : 'verify');
    await dispatch(sub, { id: 'verify-pool' }, 'verify', {
      kind: 'test', expect: 'none', gui, shell: pooledShell(cfg, pooled, { gui, proven: pooled.every((m) => m.proven) }), to,
      env: { FROZEN_TREE: sub.frozenTree, ...ctx.identity, ...ctx.jobEnv, VERIFY_EXTRA: extra.join(' ') },
      task: `${cfg.name}-verify-pool-${head.slice(0, 10)}${gui ? '-gui' : ''}`, logPath: `${to}.log`,
      timeoutMin: timeoutOf(cfg, { model: false }) + (gui ? 0 : pooled.length * 5),
      about: `Runs the verify step once over the pooled fixes of ${pooled.map((m) => m.area).join(', ')}.`,
    });
    const verdict = verdictIn(to, cfg);
    const workspaces = workspacesIn(tree, (d) => (existsSync(join(tree, d)) ? readdirSync(join(tree, d)) : []));
    const results = dealVerdict(verdict, merged, to, { reach: (file) => reachOf(tree, file, workspaces) });
    const solo = merged.filter((m) => results[m.id].solo).map((m) => m.area);
    say(`verify pool: ${verdict.ok ? 'passed' : `failed (${verdict.why})`}${solo.length ? `; alone again: ${solo.join(', ')}` : ''}`);
    return results;
  } finally {
    removeWorktree(root, tree);
  }
};
