#!/usr/bin/env node
/**
 * Model and effort evals for scour reviews: N blind review passes per configuration over mature scour areas, each
 * frozen at its landed ledger's commit, matched against that ledger by the ledger matcher and scored on its answer key.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { requireTenant } from '../src/tenants.mjs';
import { addWorktree, removeWorktree } from '../src/batch.mjs';
import { createLocalRunner } from '../src/runner/local.mjs';
import { loadRunner } from '../src/runner/index.mjs';
import { createSaturateContext, matchReport, requireSources, runReview } from '../src/saturateJobs.mjs';
import { onStopSignal } from '../src/scourTeardown.mjs';
import { localScourConfigOf } from '../src/saturate.mjs';
import { candidatesUnder, isMature, scoreOf, spread } from './reviewTrialKey.mjs';

const USAGE = `usage: node scripts/reviewTrial.mjs --tenant <name> [options]

Runs --n blind review passes per configuration on each chosen area, frozen at its landed ledger's commit, matches
each against the ledger, and scores recall of the ledger's confirmed defects (fixed, filed, or ruled fix), sightings of
dismissed ones, and findings the ledger never held (unmatched; they need adjudicating). One JSON line per pass goes
to --out as it finishes, with every raw measurement; the summary is computed from that file.

  --configs <list>    agent/model/effort, comma separated (default: ${'claude/opus/medium,claude/opus/high,claude/sonnet/medium,claude/sonnet/high,codex/gpt-6.2-sol/low,codex/gpt-6.2-sol/medium,codex/gpt-6.2-sol/high,codex/gpt-6.2-sol/xhigh'})
  --n <k>             passes per configuration per area (default 3)
  --areas <k>         how many mature ledgers to pick, spread by size (default 3)
  --ledgers <list>    the ledgers to use instead, by key (area@commit10) or area
  --min-passes <k>    a mature ledger's least passes (default 6)
  --min-resolved <f>  the least share of its defects resolved (default 0.8)
  --min-key <k>       the fewest confirmed defects in its key (default 8)
  --at-once <k>       passes running at once (default 2)
  --out <file>        the JSONL of passes (default <state>/trials/review-<time>.jsonl)
  --prices <file>     an earlier --out, whose measured cost per configuration prices --dry
  --dry               print the matrix and an estimated cost; run nothing
  --summary <file>    print the summary of an earlier --out; run nothing
  --fleet <nodes>     run Claude reviews and every match on these onto nodes (comma separated), as the config's account;
                      Codex reviews stay here. Needs Mike's go for the run, naming the nodes
  --per-node <k>      jobs at once on each fleet node (default 2)
  --account <dir>     the Claude config dir local jobs run as (default: the account that started this, as a local delve)
  --metered           run on even when a job shows metered usage (five-minute cache only); by default the run stops
  --keep              keep the scratch state (jobs' logs and prompts) instead of deleting it
  -h, --help          this`;

const BOOLEANS = ['dry', 'keep', 'metered'];
const VALUES = ['account', 'fleet', 'per-node', 'tenant', 'configs', 'n', 'areas', 'ledgers', 'min-passes', 'min-resolved', 'min-key', 'at-once', 'out', 'prices', 'summary'];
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
const num = (name, fallback) => {
  const v = flags[name] === undefined ? fallback : Number(flags[name]);
  if (!(v > 0)) throw new Error(`--${name} wants a positive number, not ${flags[name]}`);
  return v;
};

const readRows = (file) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : NaN);
const sd = (xs) => (xs.length > 1 ? Math.sqrt(xs.reduce((s, x) => s + (x - mean(xs)) ** 2, 0) / (xs.length - 1)) : 0);
const f = (x, w, d) => (Number.isFinite(x) ? x.toFixed(d) : '—').padStart(w);

/** The summary of a run's passes, one line per configuration. */
const summarize = (rows) => {
  console.log('\nconfig                          passes done  recall  ±sd   dismissed  unmatched   $/pass  min/pass  $/key defect');
  for (const config of [...new Set(rows.map((r) => r.config))]) {
    const mine = rows.filter((r) => r.config === config);
    const scored = mine.filter((r) => r.score);
    const recalls = scored.map((r) => r.score.keyHit.length / Math.max(1, r.score.keyTotal));
    const hits = scored.reduce((s, r) => s + r.score.keyHit.length, 0);
    const reviewUsd = mine.reduce((s, r) => s + r.review.costUsd, 0);
    console.log(`${config.padEnd(31)} ${f(mine.length, 6, 0)} ${f(scored.length, 4, 0)} ${f(100 * mean(recalls), 6, 1)}% ${f(100 * sd(recalls), 5, 1)} ${f(mean(scored.map((r) => r.score.dismissedHit.length)), 10, 2)} ${f(mean(scored.map((r) => r.score.unmatched.length)), 10, 2)} ${f(mean(mine.map((r) => r.review.costUsd + (r.match?.costUsd ?? 0))), 8, 3)} ${f(mean(mine.map((r) => r.review.minutes + (r.match?.minutes ?? 0))), 9, 1)} ${f(hits ? reviewUsd / hits : NaN, 13, 3)}`);
  }
  console.log('\nrecall: key defects sighted / in the key, per pass; dismissed and unmatched: per pass; $/key defect: review dollars per key defect found');
};

if (flags.summary) {
  summarize(readRows(flags.summary));
  process.exit(0);
}

const tenant = flags.tenant;
if (!tenant) throw new Error('--tenant <name> names the project whose ledgers to grade against');
const cfg = await loadConfig({ config: requireTenant(tenant).config });
const root = cfg.root;
const n = num('n', 3);
const atOnce = num('at-once', 2);
const configs = (flags.configs ?? 'claude/opus/medium,claude/opus/high,claude/sonnet/medium,claude/sonnet/high,codex/gpt-6.2-sol/low,codex/gpt-6.2-sol/medium,codex/gpt-6.2-sol/high,codex/gpt-6.2-sol/xhigh')
  .split(',').map((s) => s.trim()).filter(Boolean).map((spec) => {
    const [agent, model, effort] = spec.split('/');
    if (!agent || !model) throw new Error(`a configuration is agent/model[/effort], not ${spec}`);
    return { spec, agent, model, effort, slug: spec.replace(/[^\w.-]+/g, '-') };
  });
/** `base` with its reviews run as configuration `c`. */
const configFor = (base, c) => ({ ...base, [c.agent]: { ...base[c.agent], models: { ...base[c.agent]?.models, review: c.model }, effort: { ...base[c.agent]?.effort, review: c.effort } } });
for (const c of configs) requireSources(configFor(cfg, c), [c.agent]);

const all = candidatesUnder(cfg, root);
const thresholds = { minPasses: num('min-passes', 6), minResolved: num('min-resolved', 0.8), minKey: num('min-key', 8) };
const chosen = flags.ledgers
  ? flags.ledgers.split(',').map((want) => {
    const hit = all.filter((c) => c.key === want || c.ledger.area === want).sort((x, y) => y.ledger.occasions.length - x.ledger.occasions.length)[0];
    if (!hit) throw new Error(`no landed ledger is ${want}`);
    return hit;
  })
  : spread(all.filter((c) => isMature(c, thresholds)).sort((x, y) => (x.ledger.lines ?? 0) - (y.ledger.lines ?? 0)), num('areas', 3));

const passes = chosen.flatMap((c) => Array.from({ length: n }, (_, i) => configs.map((config) => ({ c, config, rep: i + 1 }))).flat());

/** Dollars and minutes per thousand lines for each configuration, measured by an earlier run, else undefined. */
const prices = new Map();
if (flags.prices) {
  for (const config of configs) {
    const mine = readRows(flags.prices).filter((r) => r.config === config.spec && r.lines > 0);
    if (mine.length) prices.set(config.spec, { usd: mean(mine.map((r) => (1000 * (r.review.costUsd + (r.match?.costUsd ?? 0))) / r.lines)), min: mean(mine.map((r) => (1000 * (r.review.minutes + (r.match?.minutes ?? 0))) / r.lines)) });
  }
}

console.log(`review trial on ${tenant}: ${chosen.length} ledgers × ${configs.length} configurations × ${n} = ${passes.length} passes, ${atOnce} at once`);
for (const c of chosen) console.log(`  ${c.key.padEnd(42)} ${f(c.ledger.files.length, 4, 0)} files ${f(c.ledger.lines ?? 0, 6, 0)} lines, ${f(c.ledger.occasions.length, 3, 0)} passes, key of ${c.keyIds.length} of ${c.ledger.defects.length} defects`);
if (flags.dry) {
  let usd = 0;
  let minutes = 0;
  for (const config of configs) {
    const p = prices.get(config.spec);
    const lines = chosen.reduce((s, c) => s + (c.ledger.lines ?? 0), 0) * n;
    if (p) {
      usd += (p.usd * lines) / 1000;
      minutes += (p.min * lines) / 1000;
    }
    console.log(`  ${config.spec.padEnd(31)} ${p ? `$${f((p.usd * lines) / 1000, 8, 2)}  ${f((p.min * lines) / 1000, 7, 0)} job-minutes` : 'unpriced (no --prices run measured it)'}`);
  }
  console.log(`estimate: $${usd.toFixed(2)}, ${minutes.toFixed(0)} job-minutes for the priced configurations (scaled by each area's lines)`);
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const out = flags.out ?? join(cfg.state, 'trials', `review-${stamp}.jsonl`);
// Jobs write their ledger directories under a scratch state, never the real ledgers; the runner keeps the real state,
// so it shares this machine's tree pool and its jobs show where every other job's do.
const scratch = join(cfg.state, 'trials', `review-${stamp}`);
mkdirSync(scratch, { recursive: true });
mkdirSync(join(out, '..'), { recursive: true });
const fleetNodes = flags.fleet ? flags.fleet.split(',').map((s) => s.trim()).filter(Boolean) : [];
// `review` is slots per node: on the fleet each named node takes --per-node jobs; here --at-once bounds them all.
writeFileSync(join(scratch, 'limits.json'), `${JSON.stringify({ review: fleetNodes.length ? num('per-node', 2) : atOnce, agents: atOnce })}\n`);
// Local jobs run as a local delve's do: as this account, never the config's fleet account, on Claude Code's own cache
// lifetime so the metered guard can read it. Fleet jobs run as a fleet delve's do, as the config's account.
const localCfg = { ...localScourConfigOf(cfg, { account: flags.account, metered: flags.metered }), state: scratch };
const fleetCfg = { ...cfg, state: scratch };
const localRunner = createLocalRunner(cfg);
const fleetRunner = fleetNodes.length ? await loadRunner(cfg) : null;
console.log(`raw passes to ${out}; scratch state ${scratch}${fleetNodes.length ? `; Claude jobs on ${fleetNodes.join(', ')}` : ''}`);

let done = 0;
let stopped = false;
for (const c of chosen) {
  if (stopped) break;
  const commit = c.ledger.commit;
  const frozen = addWorktree(root, `${cfg.naming.prefix}-trial-${c.ledger.area}`, commit);
  const off = onStopSignal(() => {
    removeWorktree(root, frozen);
    if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
  });
  try {
    const say = (line) => console.log(`    ${line}`);
    const localCtx = createSaturateContext({ cfg: localCfg, runner: localRunner, frozen, base: commit, commit, area: c.ledger.area, say });
    const fleetCtx = fleetRunner && createSaturateContext({ cfg: fleetCfg, runner: fleetRunner, frozen, base: commit, commit, area: c.ledger.area, say, nodes: fleetNodes });
    // Only Claude goes to the fleet: no node's Codex login has been checked.
    const ctxFor = (agent) => (fleetCtx && agent === 'claude' ? fleetCtx : localCtx);
    const area = { id: c.ledger.area, files: c.ledger.files };
    const queue = passes.filter((p) => p.c === c);
    const run = async ({ config, rep }) => {
      const key = `trial-${config.slug}-${rep}`;
      const t0 = Date.now();
      const ctx = ctxFor(config.agent);
      const review = await runReview({ ...ctx, cfg: configFor(ctx.cfg, config) }, area, key, config.agent);
      let match = null;
      let score = null;
      if (review.finished && review.findings.length) {
        try {
          const m = await matchReport(ctxFor('claude'), area, key, c.ledger, { findings: review.findings });
          match = { costUsd: m.costUsd, minutes: m.minutes, matcher: m.matcher, usages: m.usages, sightings: m.match.sightings, new: m.match.new };
          score = scoreOf(c, m.match);
        } catch (error) {
          match = { error: error.message, costUsd: 0, minutes: 0 };
        }
      } else if (review.finished) score = scoreOf(c, { sightings: [], new: [] });
      const record = {
        at: new Date().toISOString(), tenant, config: config.spec, agent: config.agent, model: config.model, effort: config.effort ?? null, rep,
        ledger: c.key, area: c.ledger.area, commit, files: c.ledger.files.length, lines: c.ledger.lines ?? null, keyIds: c.keyIds,
        seconds: (Date.now() - t0) / 1000, review: { finished: review.finished, findings: review.findings.length, costUsd: review.costUsd, minutes: review.minutes, usage: review.usage ?? null, text: review.text }, match, score,
      };
      appendFileSync(out, `${JSON.stringify(record)}\n`);
      done += 1;
      const s = score ? `key ${score.keyHit.length}/${score.keyTotal}, dismissed ${score.dismissedHit.length}, unmatched ${score.unmatched.length}` : review.finished ? `unscored: ${match?.error}` : 'unfinished';
      console.log(`${String(done).padStart(String(passes.length).length)}/${passes.length} ${config.spec.padEnd(31)} ${c.key} #${rep}: $${f(review.costUsd + (match?.costUsd ?? 0), 6, 3)} ${f(record.seconds / 60, 5, 1)} min; ${review.findings.length} findings; ${s}`);
      if (localCtx.metered) {
        stopped = true;
        console.log('stopping: a job wrote only five-minute cache, the sign of metered usage (--metered runs on)');
      }
    };
    await Promise.all(Array.from({ length: atOnce }, async () => {
      while (queue.length && !stopped) await run(queue.shift());
    }));
  } finally {
    off();
    removeWorktree(root, frozen);
  }
}
if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
if (existsSync(out)) summarize(readRows(out));
