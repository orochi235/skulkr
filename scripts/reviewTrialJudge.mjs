#!/usr/bin/env node
/**
 * Adjudicates a review trial's unmatched findings: folds each ledger's into distinct defects with the ledger matcher,
 * then has a judge read the frozen tree and rule each one real, not, or unsure, blind among a sample of the ledger's own
 * confirmed and dismissed defects, whose verdicts measure the judge.
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { requireTenant } from '../src/tenants.mjs';
import { addWorktree, removeWorktree } from '../src/batch.mjs';
import { createLocalRunner } from '../src/runner/local.mjs';
import { createSaturateContext, matchReport, occasionJobsOf, requireSources } from '../src/saturateJobs.mjs';
import { onStopSignal } from '../src/scourTeardown.mjs';
import { localScourConfigOf } from '../src/saturate.mjs';
import { preloadedFiles } from '../src/area.mjs';
import { fill, projectVars } from '../src/brief.mjs';
import { dispatch } from '../src/dispatch.mjs';
import { reviewShell, stageIn } from '../src/jobs.mjs';
import { agentFor } from '../src/agent/index.mjs';
import { firstJson } from '../src/findings.mjs';
import { candidatesUnder, spread } from './reviewTrialKey.mjs';
import { f, passKeyOf, readRows, summarize } from './reviewTrialSummary.mjs';

const USAGE = `usage: node scripts/reviewTrialJudge.mjs --tenant <name> --trial <file> [options]

Folds each ledger's unmatched findings in a reviewTrial.mjs --out file into distinct defects, then has a judge rule
each real, not, or unsure from the frozen tree, mixed blind with up to --calibrate of the ledger's confirmed defects and
as many of its dismissed ones. One JSON line per fold and per judge job goes to --out, then the trial's summary prints
with the verdicts scored in. Jobs run on this machine, as the account that started this.

  --trial <file>      the trial's passes (reviewTrial.mjs --out)
  --judge <spec>      agent/model/effort the judge runs as (default claude/opus/high)
  --calibrate <k>     the ledger's own defects mixed in per ledger, of each class (default 4)
  --chunk <k>         claims per judge job (default 12)
  --at-once <k>       judge jobs at once (default 2)
  --out <file>        the judge's records (default the trial file's name with .judge.jsonl)
  --account <dir>     the Claude config dir jobs run as (default: the account that started this)
  --metered           run on even when a job shows metered usage; by default the run stops
  --keep              keep the scratch state (jobs' logs and prompts)
  --dry               print what would be judged; run nothing
  -h, --help          this`;

const BOOLEANS = ['dry', 'keep', 'metered'];
const VALUES = ['tenant', 'trial', 'judge', 'calibrate', 'chunk', 'at-once', 'out', 'account'];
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
  if (!(v >= 0)) throw new Error(`--${name} wants a number, not ${flags[name]}`);
  return v;
};
if (!flags.tenant || !flags.trial) throw new Error('--tenant and --trial are required (--help)');

const cfg = await loadConfig({ config: requireTenant(flags.tenant).config });
const rows = readRows(flags.trial);
const [agent, model, effort] = (flags.judge ?? 'claude/opus/high').split('/');
const judgeCfgOf = (base) => ({ ...base, agent: { ...(typeof base.agent === 'object' ? base.agent : {}), review: agent }, [agent]: { ...base[agent], models: { ...base[agent]?.models, review: model }, effort: { ...base[agent]?.effort, review: effort } } });
requireSources(judgeCfgOf(cfg), [agent]);
const calibrate = num('calibrate', 4);
const chunk = Math.max(1, num('chunk', 12));
const out = flags.out ?? flags.trial.replace(/\.jsonl$/, '') + '.judge.jsonl';

/** The landed ledger a trial row was graded on: by key, else by commit and files, since an area may be renamed since. */
const all = candidatesUnder(cfg, cfg.root);
const candidateFor = (row) => all.find((c) => c.key === row.ledger)
  ?? all.find((c) => c.ledger.commit === row.commit && c.ledger.files.length === row.files)
  ?? (() => { throw new Error(`no landed ledger is ${row.ledger}`); })();

/** A deterministic shuffle of `list` seeded by `seed`, so a rerun asks the same questions in the same order. */
const shuffled = (list, seed) => {
  let h = [...seed].reduce((s, ch) => (Math.imul(s, 31) + ch.charCodeAt(0)) >>> 0, 7);
  const rand = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 1) >>> 0) / 2 ** 32);
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [a[i], a[k]] = [a[k], a[i]];
  }
  return a;
};

const ledgers = [...new Set(rows.map((r) => r.ledger))].map((key) => {
  const mine = rows.filter((r) => r.ledger === key && r.score);
  const unmatched = mine.flatMap((r) => r.score.unmatched.map((u) => ({ ...u, pass: passKeyOf(r) })));
  const c = candidateFor(mine[0] ?? rows.find((r) => r.ledger === key));
  const ofClass = (cls) => spread(c.ledger.defects.filter((d) => (cls === 'confirmed' ? c.keyIds.includes(d.id) : c.defects.get(d.id) === cls)), calibrate);
  const known = [...ofClass('confirmed'), ...ofClass('dismissed')].map((d) => ({ kind: c.keyIds.includes(d.id) ? 'confirmed' : 'dismissed', ref: d.id, claim: d.claim, where: d.where }));
  return { key, c, unmatched, known };
});

for (const l of ledgers) console.log(`${l.key}: ${l.unmatched.length} unmatched findings to fold; ${l.known.filter((k) => k.kind === 'confirmed').length} confirmed and ${l.known.filter((k) => k.kind === 'dismissed').length} dismissed ledger defects mixed in`);
if (flags.dry) process.exit(0);

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const scratch = join(cfg.state, 'trials', `judge-${stamp}`);
mkdirSync(scratch, { recursive: true });
writeFileSync(join(scratch, 'limits.json'), `${JSON.stringify({ review: num('at-once', 2), agents: num('at-once', 2) })}\n`);
const localCfg = { ...localScourConfigOf(cfg, { account: flags.account, metered: flags.metered }), state: scratch };
const runner = createLocalRunner(cfg);
const brief = readFileSync(new URL('./reviewTrialJudge.md', import.meta.url), 'utf8');
console.log(`judge records to ${out}; judge ${agent}/${model}/${effort ?? ''}; scratch state ${scratch}`);

/** One judge job over `items`: `{ verdicts: { id: verdict }, whys, costUsd, minutes, usages, replies }`, each attempt's, tried twice on a reply that does not check out. */
const judge = async (ctx, area, items, n) => {
  const jcfg = judgeCfgOf(ctx.cfg);
  const preloading = Boolean(jcfg.review?.preload && agentFor(jcfg, 'review').stdin);
  const prompt = `${fill(brief, projectVars(jcfg, 'reviewer'))}\n\n# The claims\n\n${items.map((it) => `${it.id}. ${it.claim}\n    where: ${it.where}`).join('\n')}${preloading ? `\n\n${preloadedFiles(ctx.frozen, area.files)}` : ''}`;
  let costUsd = 0;
  let minutes = 0;
  const usages = [];
  const replies = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const inDir = stageIn({ ...ctx, cfg: jcfg }, area);
    writeFileSync(join(inDir, 'judge.md'), prompt);
    writeFileSync(join(inDir, 'files.txt'), `${area.files.join('\n')}\n`);
    const to = join(occasionJobsOf(jcfg, area.id, `judge${n}`), `attempt${attempt}`);
    rmSync(to, { recursive: true, force: true });
    const run = await dispatch({ ...ctx, cfg: jcfg }, area, 'review-judge', {
      kind: 'review', expect: agentFor(jcfg, 'review').reviewExpect(jcfg), shell: reviewShell(jcfg, area.id, ctx.budget.review, 'judge.md', preloading), to,
      task: `${jcfg.name}-trial-judge-${area.id}-${n}-${attempt}`, logPath: `${to}.log`,
      about: `Judges ${items.length} claimed defects in area ${area.id} for a review trial.`,
    });
    costUsd += run.usage?.costUsd ?? 0;
    minutes += run.minutes ?? 0;
    usages.push(run.usage ?? null);
    replies.push(run.reply ?? '');
    try {
      const list = firstJson(replies.at(-1)).verdicts;
      if (!Array.isArray(list)) throw new Error('no `verdicts` list');
      const verdicts = {};
      const whys = {};
      for (const v of list) {
        if (!['real', 'not', 'unsure'].includes(v.verdict)) throw new Error(`${v.id}'s verdict is ${v.verdict}`);
        verdicts[v.id] = v.verdict;
        whys[v.id] = String(v.why ?? '');
      }
      const missing = items.filter((it) => !verdicts[it.id]).map((it) => it.id);
      if (missing.length) throw new Error(`no verdict on ${missing.join(', ')}`);
      return { verdicts, whys, costUsd, minutes, usages, replies };
    } catch (error) {
      ctx.say(`judge ${area.id} #${n}: attempt ${attempt} unusable (${error.message})`);
    }
  }
  return { verdicts: {}, whys: {}, costUsd, minutes, usages, replies, error: 'no usable reply in two attempts' };
};

let stopped = false;
for (const l of ledgers) {
  if (stopped) break;
  const commit = l.c.ledger.commit;
  const frozen = addWorktree(cfg.root, `${cfg.naming.prefix}-trial-judge-${l.c.ledger.area}`, commit);
  const off = onStopSignal(() => {
    removeWorktree(cfg.root, frozen);
    if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
  });
  try {
    const say = (line) => console.log(`    ${line}`);
    const ctx = createSaturateContext({ cfg: localCfg, runner, frozen, base: commit, commit, area: l.c.ledger.area, say });
    const area = { id: l.c.ledger.area, files: l.c.ledger.files };
    let groups = [];
    if (l.unmatched.length) {
      const m = await matchReport(ctx, area, 'judge-fold', { defects: [] }, { findings: l.unmatched });
      groups = m.match.new.map((g, i) => ({ id: `N${i + 1}`, claim: g.claim, where: g.where, severity: g.severity, members: [g.finding] }));
      const byFinding = new Map(m.match.new.map((g, i) => [g.finding, groups[i]]));
      for (const s of m.match.same) byFinding.get(s.as)?.members.push(s.finding);
      for (const g of groups) g.members = g.members.map((i) => ({ pass: l.unmatched[i].pass, claim: l.unmatched[i].claim }));
      appendFileSync(out, `${JSON.stringify({ kind: 'fold', at: new Date().toISOString(), ledger: l.key, findings: l.unmatched.length, groups, costUsd: m.costUsd, minutes: m.minutes, usages: m.usages })}\n`);
      console.log(`${l.key}: ${l.unmatched.length} unmatched findings folded into ${groups.length} distinct defects ($${f(m.costUsd, 5, 3)})`);
    }
    const items = shuffled([...groups.map((g) => ({ kind: 'new', ref: g.id, claim: g.claim, where: g.where })), ...l.known], l.key).map((it, i) => ({ ...it, id: `J${i + 1}` }));
    const chunks = Array.from({ length: Math.ceil(items.length / chunk) }, (_, i) => items.slice(i * chunk, (i + 1) * chunk));
    let done = 0;
    const queue = chunks.map((items, i) => ({ items, n: i + 1 }));
    await Promise.all(Array.from({ length: num('at-once', 2) }, async () => {
      while (queue.length && !stopped) {
        const { items: mine, n } = queue.shift();
        const t0 = Date.now();
        const r = await judge(ctx, area, mine, n);
        appendFileSync(out, `${JSON.stringify({ kind: 'judge', at: new Date().toISOString(), ledger: l.key, judge: flags.judge ?? 'claude/opus/high', items: mine, ...r, seconds: (Date.now() - t0) / 1000 })}\n`);
        done += 1;
        const count = (v) => Object.values(r.verdicts).filter((x) => x === v).length;
        console.log(`${done}/${chunks.length} ${l.key} judge #${n}: $${f(r.costUsd, 6, 3)} ${f(r.minutes, 5, 1)} min; ${count('real')} real, ${count('not')} not, ${count('unsure')} unsure${r.error ? `; ${r.error}` : ''}`);
        if (ctx.metered) {
          stopped = true;
          console.log('stopping: a job wrote only five-minute cache, the sign of metered usage (--metered runs on)');
        }
      }
    }));
  } finally {
    off();
    removeWorktree(cfg.root, frozen);
  }
}
if (!flags.keep) rmSync(scratch, { recursive: true, force: true });
summarize(rows, readRows(out));
