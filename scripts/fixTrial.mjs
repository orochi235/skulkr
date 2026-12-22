#!/usr/bin/env node
/**
 * Model and effort evals for scour fixes: past one-defect fixes replayed from the commit they started on, each by a
 * fixer per configuration, and scored three ways: the reference fix's own tests (hidden from the fixer), the verify
 * step, and a judge reading the candidate beside the reference.
 */
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { loadConfig } from '../src/config.mjs';
import { requireTenant } from '../src/tenants.mjs';
import { addWorktree, removeWorktree } from '../src/batch.mjs';
import { createLocalRunner } from '../src/runner/local.mjs';
import { createSaturateContext } from '../src/saturateJobs.mjs';
import { withState } from '../src/agentTable.mjs';
import { onStopSignal } from '../src/scourTeardown.mjs';
import { localScourConfigOf } from '../src/saturate.mjs';
import { requireAgents } from '../src/agent/index.mjs';
import { spread } from '../src/answerKey.mjs';
import { f, mean, readRows } from './reviewTrialSummary.mjs';
import { createOverlay, fixCasesUnder } from './fixTrialCases.mjs';
import { configFor, runFixer, runHidden, runJudge } from './fixTrialJobs.mjs';
import { summarizeFixes } from './fixTrialSummary.mjs';

const CONFIGS = 'claude/opus/medium,claude/opus/high,claude/sonnet/medium,claude/sonnet/high,codex/gpt-6.2-sol/low,codex/gpt-6.2-sol/medium,codex/gpt-6.2-sol/high,codex/gpt-6.2-sol/xhigh';
const USAGE = `usage: node scripts/fixTrial.mjs --tenant <name> [options]

Replays past one-defect scour fixes: for each chosen case, the reference fix's test files are run on the fleet without
the fix and with it, to find the ones it makes pass; then --n fixers per configuration fix the defect from the commit
the original fix started on, with no repair after their verify, each judged against the reference. One JSON line per
case and per pass goes to --out as it finishes, with every raw measurement; the summary is computed from that file.
Fixers and the judge run on this machine, as the account that started this; only tests go to the fleet.

  --configs <list>    agent/model/effort for the fixers, comma separated (default: ${CONFIGS})
  --n <k>             passes per configuration per case (default 1)
  --cases <k>         how many cases to pick, spread through the runs (default 3)
  --case <list>       the cases to use instead, by key (fix-<run>/<defect id>)
  --judge <spec>      agent/model/effort the judge runs as (default claude/opus/high)
  --at-once <k>       passes running at once (default 2)
  --out <file>        the JSONL of records (default <state>/trials/fix-<time>.jsonl)
  --prices <file>     an earlier --out, whose measured cost per configuration prices --dry
  --dry               print the cases, the matrix, and an estimated cost; run nothing
  --list              print every case there is; run nothing
  --summary <file>    print the summary of an earlier --out; run nothing
  --account <dir>     the Claude config dir jobs run as (default: the account that started this)
  --metered           run on even when a job shows metered usage; by default the run stops
  --keep              keep the scratch state (jobs' logs and prompts)
  -h, --help          this`;

const BOOLEANS = ['dry', 'keep', 'metered', 'list'];
const VALUES = ['tenant', 'configs', 'n', 'cases', 'case', 'judge', 'at-once', 'out', 'prices', 'summary', 'account'];
const flags = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '-h' || a === '--help') {
    console.log(USAGE);
    process.exit(0);
  }
  const name = a.replace(/^--/, '');
  if (BOOLEANS.includes(name)) flags[name] = true;
  else if (VALUES.includes(name) && i + 1 < process.argv.length) flags[name] = process.argv[++i];
  else {
    console.error(`unknown or incomplete flag ${a}\n\n${USAGE}`);
    process.exit(2);
  }
}
if (flags.summary) {
  summarizeFixes(readRows(flags.summary));
  process.exit(0);
}
const num = (name, fallback) => {
  const v = flags[name] === undefined ? fallback : Number(flags[name]);
  if (!(v > 0)) throw new Error(`--${name} wants a positive number, not ${flags[name]}`);
  return v;
};
const specOf = (spec) => {
  const [agent, model, effort] = spec.split('/');
  if (!agent || !model) throw new Error(`a configuration is agent/model[/effort], not ${spec}`);
  return { spec, agent, model, effort, slug: spec.replace(/[^\w.-]+/g, '-') };
};

if (!flags.tenant) throw new Error('--tenant <name> names the project whose fixes to replay (--help)');
const cfg = await loadConfig({ config: requireTenant(flags.tenant).config });
const root = cfg.root;
const all = fixCasesUnder(cfg, root);
if (flags.list) {
  for (const c of all) console.log(`${c.key.padEnd(14)} ${c.area.padEnd(40)} ${f(c.paths.length, 3, 0)} paths ${f(c.tests.length, 2, 0)} tests  reference $${f(c.refCostUsd ?? NaN, 5, 2)} ${f(c.refMinutes ?? NaN, 4, 0)} min`);
  process.exit(0);
}
const n = num('n', 1);
const atOnce = num('at-once', 2);
const configs = (flags.configs ?? CONFIGS).split(',').map((s) => s.trim()).filter(Boolean).map(specOf);
const judge = specOf(flags.judge ?? 'claude/opus/high');
for (const c of configs) requireAgents(configFor(cfg, c, 'fix'));
requireAgents(configFor(cfg, judge, 'review'));
const chosen = flags.case
  ? flags.case.split(',').map((k) => all.find((c) => c.key === k.trim()) ?? (() => { throw new Error(`no case ${k}; --list lists them`); })())
  : spread(all, num('cases', 3));
const passes = chosen.flatMap((c) => Array.from({ length: n }, (_, i) => configs.map((config) => ({ c, config, rep: i + 1 }))).flat());

console.log(`fix trial on ${flags.tenant}: ${chosen.length} cases × ${configs.length} configurations × ${n} = ${passes.length} passes, ${atOnce} at once; judge ${judge.spec}`);
for (const c of chosen) console.log(`  ${c.key.padEnd(14)} ${c.area.padEnd(40)} at ${c.base.slice(0, 10)}: ${c.paths.length} paths, ${c.tests.length} test files; the original fix cost $${f(c.refCostUsd ?? NaN, 4, 2)}`);
if (flags.dry) {
  // Measured per configuration where --prices has it; else the original fixes' cost plus an estimated $0.40 judge.
  const measured = new Map();
  if (flags.prices) {
    for (const config of configs) {
      const mine = readRows(flags.prices).filter((r) => r.kind === 'pass' && r.config === config.spec);
      if (mine.length) measured.set(config.spec, mean(mine.map((r) => r.fixer.costUsd + (r.judge?.costUsd ?? 0))));
    }
  }
  const guess = mean(chosen.map((c) => c.refCostUsd ?? 1)) + 0.4;
  let usd = 0;
  for (const config of configs) {
    const each = measured.get(config.spec) ?? guess;
    usd += each * chosen.length * n;
    console.log(`  ${config.spec.padEnd(31)} $${f(each * chosen.length * n, 7, 2)} ${measured.has(config.spec) ? 'measured' : 'estimated from the original fixes'}`);
  }
  console.log(`estimate: $${usd.toFixed(2)}, plus the hidden tests' fleet time`);
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = flags.out ?? join(cfg.state, 'trials', `fix-${stamp}.jsonl`);
const scratch = join(cfg.state, 'trials', `fix-${stamp}`);
mkdirSync(scratch, { recursive: true });
mkdirSync(join(out, '..'), { recursive: true });
writeFileSync(join(scratch, 'limits.json'), `${JSON.stringify({ review: atOnce, fix: atOnce, agents: atOnce })}\n`);
// Jobs run as a local scour fix's do: on this machine as this account, their verify and checks on the fleet.
const localCfg = withState({ ...localScourConfigOf(cfg, { account: flags.account, metered: flags.metered }), runner: 'local' }, scratch);
const runner = createLocalRunner(cfg);
const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim();
const identity = Object.fromEntries(['NAME', 'EMAIL'].flatMap((k) => {
  const v = git('config', `user.${k.toLowerCase()}`);
  return [[`GIT_AUTHOR_${k}`, v], [`GIT_COMMITTER_${k}`, v]];
}));
const write = (record) => appendFileSync(out, `${JSON.stringify({ at: new Date().toISOString(), tenant: flags.tenant, ...record })}\n`);
console.log(`records to ${out}; scratch state ${scratch}`);

const overlayTree = addWorktree(root, `${cfg.naming.prefix}-trial-fix-overlay`, chosen[0].base);
const overlay = createOverlay(overlayTree);
let done = 0;
let stopped = false;
const trees = [overlayTree];
const offAll = onStopSignal(() => {
  for (const t of trees) removeWorktree(root, t);
  if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
});
try {
  for (const c of chosen) {
    if (stopped) break;
    const slug = c.key.replace(/[^\w.-]+/g, '-');
    const frozen = addWorktree(root, `${cfg.naming.prefix}-trial-${slug}`, c.base);
    trees.push(frozen);
    try {
      const say = (line) => console.log(`    ${line}`);
      const ctx = {
        ...createSaturateContext({ cfg: localCfg, runner, frozen, base: c.base, commit: c.base, area: c.area, say }),
        root, round: 'fix trial', nightDir: join(scratch, slug), frozenTree: git('rev-parse', `${c.base}^{tree}`), identity,
        localFix: null, total: { fix: 1 }, progress: (kind, msg) => say(`${kind} ${msg}`),
      };
      const areaOf = (suffix) => ({ id: `${slug}~${suffix}`, files: c.files });
      // The reference's test files as it left them, and which of them fail without it and pass with it.
      const tests = overlay.contentsAfter(c.base, c.mbox, c.tests, scratch);
      const hiddenNames = [...tests.keys()];
      const [without, withRef] = await Promise.all([
        runHidden(ctx, areaOf('base'), overlay.seriesWith(c.base, null, tests, scratch), hiddenNames, 'base'),
        runHidden(ctx, areaOf('reference'), c.mbox, hiddenNames, 'reference'),
      ]);
      const fails = (r, t) => r.failed.includes(t);
      const f2p = without.ran && withRef.ran ? hiddenNames.filter((t) => fails(without, t) && !fails(withRef, t)) : [];
      const p2p = without.ran && withRef.ran ? hiddenNames.filter((t) => !fails(without, t) && !fails(withRef, t)) : [];
      const why = !without.ran || !withRef.ran ? `the hidden tests gave no answer ${without.ran ? 'with' : 'without'} the reference fix` : null;
      write({ kind: 'case', key: c.key, area: c.area, base: c.base, defect: c.defect.id, paths: c.paths, tests: hiddenNames, without, withRef, f2p, p2p, why, refCostUsd: c.refCostUsd, refMinutes: c.refMinutes });
      console.log(`${c.key}: ${hiddenNames.length} hidden test files, ${f2p.length} failing without the reference fix and passing with it${why ? ` (${why})` : ''}`);

      const queue = passes.filter((p) => p.c === c);
      // The overlay tree is one checkout: its patch series are made one at a time.
      let gate = Promise.resolve();
      const serially = (fn) => {
        const next = gate.then(fn);
        gate = next.catch(() => {});
        return next;
      };
      const run = async ({ config, rep }) => {
        const t0 = Date.now();
        const area = areaOf(`${config.slug}-${rep}`);
        const fixer = await runFixer(ctx, area, c, config);
        let hidden = null;
        let judged = null;
        if (fixer.commits) {
          const series = await serially(() => overlay.seriesWith(c.base, fixer.mbox, tests, scratch));
          if (series === null) hidden = { applied: false, resolved: null };
          else if (f2p.length || p2p.length) {
            const h = await runHidden(ctx, area, series, hiddenNames, 'candidate');
            hidden = { applied: true, ...h, resolved: h.ran && f2p.length ? f2p.every((t) => !h.failed.includes(t)) : null, broke: h.ran ? p2p.filter((t) => h.failed.includes(t)) : null };
          }
          judged = await runJudge(ctx, area, c, fixer.mbox, judge);
        } else hidden = { applied: false, resolved: f2p.length ? false : null };
        const record = { kind: 'pass', key: c.key, config: config.spec, agent: config.agent, model: config.model, effort: config.effort ?? null, rep, seconds: (Date.now() - t0) / 1000, fixer, hidden, judge: judged };
        write(record);
        done += 1;
        const h = hidden?.resolved === true ? 'hidden pass' : hidden?.resolved === false ? 'hidden fail' : 'hidden n/a';
        console.log(`${String(done).padStart(String(passes.length).length)}/${passes.length} ${config.spec.padEnd(31)} ${c.key}: $${f(fixer.costUsd + (judged?.costUsd ?? 0), 6, 3)} ${f(record.seconds / 60, 5, 1)} min; says ${fixer.verdict ?? 'nothing'}, ${fixer.commits} commits, verify ${fixer.verify ? (fixer.verify.ok ? 'passed' : 'failed') : 'not run'}, ${h}, judge ${judged?.fix ?? '—'}/${judged?.scope ?? '—'}`);
        if (ctx.metered) {
          stopped = true;
          console.log('stopping: a job wrote only five-minute cache, the sign of metered usage (--metered runs on)');
        }
      };
      await Promise.all(Array.from({ length: atOnce }, async () => {
        while (queue.length && !stopped) await run(queue.shift());
      }));
    } finally {
      removeWorktree(root, frozen);
      trees.splice(trees.indexOf(frozen), 1);
    }
  }
} finally {
  offAll();
  removeWorktree(root, overlayTree);
  if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
}
if (existsSync(out)) summarizeFixes(readRows(out));
