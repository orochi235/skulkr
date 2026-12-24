/**
 * What Claude makes of a local model's leads (`skulkr scour scan --score --verify --prove`): matched against a landed
 * ledger's defects, then each confirmed, rejected, or left unresolved by a reviewer who tries to disprove it, and the
 * unresolved tried with tests. Every job's files go under the scan's own directory, so no ledger can be written.
 */
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { preloadedFiles } from './area.mjs';
import { withState } from './agentTable.mjs';
import { scoreOf } from './answerKey.mjs';
import { addWorktree, gitIn, removeWorktree } from './batch.mjs';
import { agentFor } from './agent/index.mjs';
import { fill, projectVars } from './brief.mjs';
import { dispatch } from './dispatch.mjs';
import { firstJson } from './findings.mjs';
import { heldAlive } from './lease.mjs';
import { proveShell, reviewShell, stageIn, stoppedBeforeModel, timeoutOf } from './jobs.mjs';
import { createSaturateContext, matchReport, occasionJobsOf } from './saturateJobs.mjs';
import { onStopSignal } from './scourTeardown.mjs';
import { readIf } from './text.mjs';

/** The verifier and the prover run on their own stages' agents, `agents.scanVerify` and `agents.scanProve`, Claude
 *  unless named (`src/agent/stages.mjs`). */
const judgeConfigOf = (cfg) => cfg;

/** Throws, before anything is sent, when the config cannot run the jobs `args` asks for. */
export const requireJudges = (cfg, args) => {
  for (const stage of args.verify ? ['scanVerify', ...(args.prove ? ['scanProve'] : [])] : []) {
    const problem = agentFor(cfg, stage).problemFor?.(cfg, stage);
    if (problem) throw new Error(`${problem} (config \`agents.${stage}\`)`);
  }
};

/**
 * `leads` graded against `candidate` (`candidatesUnder`'s, its `keyIds` the key): `{ score, matchOfLead }`. `score` is
 * `scoreOf`'s, with `claims`, each ledger defect's claim by id; `matchOfLead` gives each lead's defects, or `'new'`.
 */
export const scoreLeads = async (ctx, area, candidate, leads) => {
  const { ledger } = candidate;
  const match = leads.length
    ? (await matchReport(ctx, area, `score-${basename(ctx.cfg.state)}`, ledger, { findings: leads.map(({ claim, where }) => ({ claim, where })) })).match
    : { sightings: [], new: [] };
  const matchOfLead = new Map(leads.map((l, i) => {
    const ids = [...new Set(match.sightings.filter((s) => s.finding === i).map((s) => s.defect))];
    return [l.id, ids.length ? ids : 'new'];
  }));
  const score = { ledger: candidate.key, keyIds: candidate.keyIds, ...scoreOf(candidate, match), claims: Object.fromEntries(ledger.defects.map((d) => [d.id, d.claim])) };
  return { score, matchOfLead };
};

/**
 * A judging job's verdicts, one for each of `leads`: one the reply leaves out, or whose verdict is not in `allowed`, is
 * `unresolved`. A reply with no list of them leaves every lead so and answers why as `error`. `given` holds the leads
 * the reply gave a reason for.
 */
const verdictsIn = (reply, leads, allowed) => {
  let list = [];
  let error;
  try {
    list = firstJson(reply).verdicts;
    if (!Array.isArray(list)) throw new Error('no `verdicts` list in the reply');
  } catch (e) {
    list = [];
    error = e.message;
  }
  const given = new Map(list.map((v) => [v?.id, v]));
  const verdicts = new Map(leads.map((l) => {
    const v = given.get(l.id);
    return [l.id, { verdict: allowed.includes(v?.verdict) ? v.verdict : 'unresolved', why: String(v?.why ?? 'no verdict given') }];
  }));
  return { verdicts, given: new Set(list.filter((v) => v?.why).map((v) => v.id)), ...(error ? { error } : {}) };
};

/** The leads as a judge is shown them: nothing of what the ledger holds, or of how many passes found each. */
const claimsList = (leads) => `# The claims\n\n${leads.map((l) => `## ${l.id}. ${l.claim}\n\n${l.body}`).join('\n\n')}`;

/** One judging job over `leads`, run once: `{ verdicts, given, error? }`. */
const judge = async (ctx, area, leads, { cfg, step, role, kind, budget, shell, brief, after = '', allowed, ...spec }) => {
  const inDir = stageIn({ ...ctx, cfg }, area);
  writeFileSync(join(inDir, `${step}.md`), `${brief}\n\n${claimsList(leads)}${after}\n`);
  writeFileSync(join(inDir, 'files.txt'), `${area.files.join('\n')}\n`);
  const to = join(occasionJobsOf(cfg, area.id, step), 'job');
  const run = await dispatch({ ...ctx, cfg, budget }, area, role, {
    kind, shell, to, task: `${cfg.name}-scan-${area.id}-${basename(cfg.state)}-${step}`, logPath: join(to, '..', `${step}.log`),
    about: `${step === 'verify' ? 'Tries to disprove' : 'Writes tests for'} ${leads.length} claimed defects in area ${area.id}, from a local model's scan.`, ...spec,
  });
  const stopped = stoppedBeforeModel(to);
  const r = verdictsIn(run.reply ?? '', leads, allowed);
  return stopped ? { ...r, error: stopped } : r;
};

/** Each lead confirmed, rejected, or left unresolved by a read-only reviewer who tries to disprove it. */
export const verifyLeads = (ctx, area, leads) => {
  const cfg = judgeConfigOf(ctx.cfg);
  const agent = agentFor(cfg, 'scanVerify');
  const preloading = Boolean(cfg.review?.preload && agent.stdin);
  return judge(ctx, area, leads, {
    cfg, step: 'verify', role: 'review-verify', kind: 'review', expect: agent.reviewExpect(cfg), timeoutMin: agent.timeoutMin(cfg) + 10,
    budget: { ...ctx.budget, review: ctx.budget.scanVerify }, shell: (c) => reviewShell(c, area.id, ctx.budget.scanVerify, 'verify.md', preloading, 'scanVerify'),
    brief: fill(readIf(cfg.briefPath('scanVerify')), projectVars(cfg, 'reviewer')),
    after: preloading ? `\n\n${preloadedFiles(ctx.frozen, area.files)}` : '', allowed: ['confirmed', 'rejected'],
  });
};

/** Each lead confirmed by a test that fails on it, else left unresolved: a test that passes disproves nothing. */
export const proveLeads = (ctx, area, leads) => {
  const cfg = judgeConfigOf(ctx.cfg);
  return judge(ctx, area, leads, {
    cfg, step: 'prove', role: 'scanProve', kind: 'fix', expect: 'none', timeoutMin: timeoutOf(cfg, { verify: false, stage: 'scanProve' }),
    env: { FROZEN_TREE: gitIn(ctx.frozen)('rev-parse', `${ctx.commit}^{tree}`) },
    budget: { ...ctx.budget, fix: ctx.budget.scanProve }, shell: (c) => proveShell(c, area.id, ctx.budget.scanProve, leads.length),
    brief: fill(readIf(cfg.briefPath('scanProve')), projectVars(cfg, 'fixer')), allowed: ['confirmed'],
  });
};

/** The worktree of the scan of `area` whose results are in `dir`, this process's pid in it for `deadTreesIn`. */
const treeName = (cfg, area, dir) => `${cfg.naming.prefix}-scan-${area}-${process.pid}-${basename(dir)}`;
const TREE = /-(\d+)-\d{4}-\d\d-\d\dT[\d-]+Z$/;

/** Scan worktrees under `root` whose process was killed before it could remove them. */
const deadTreesIn = (cfg, root) => {
  const at = join(root, '.worktrees');
  if (!existsSync(at)) return [];
  return readdirSync(at).filter((n) => {
    const pid = n.startsWith(`${cfg.naming.prefix}-scan-`) && TREE.exec(n)?.[1];
    return pid && !heldAlive({ pid: Number(pid) });
  }).map((n) => join(at, n));
};

/**
 * The judging `args` asks for over a scan's `leads` of `area` (`{ id, files }`) at `commit`, its files under `dir`.
 * Answers `{ score?, matchOfLead?, verdicts?, costUsd, errors }`; a step that fails is an error, and the scan stands.
 * With no leads, no job starts. A job that shows metered usage stops those after it.
 */
export const judgeLeads = async (cfg, runner, root, { area, commit, leads, candidate, args, dir, say }) => {
  const out = { costUsd: 0, errors: [] };
  if (!leads.length) return { ...out, ...(candidate ? await scoreLeads(null, area, candidate, leads) : {}), ...(args.verify ? { verdicts: new Map() } : {}) };
  let frozen = null;
  const drop = () => { if (frozen) removeWorktree(root, frozen); };
  const off = onStopSignal(drop);
  try {
    // One job at a time, in slots of the scan's own. The worktree and tasks carry its directory's name, so two scans
    // of an area can judge at once.
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'limits.json'), `${JSON.stringify({ review: 1, agents: 1 })}\n`);
    for (const tree of deadTreesIn(cfg, root)) removeWorktree(root, tree);
    frozen = addWorktree(root, treeName(cfg, area.id, dir), commit);
    const ctx = createSaturateContext({ cfg: withState(cfg, dir), runner, frozen, base: commit, commit, area: area.id, say });
    const note = ctx.usage;
    ctx.usage = (record) => {
      note(record);
      out.costUsd += record.costUsd ?? 0;
    };
    const steps = [
      ...(candidate ? [['score', async () => Object.assign(out, await scoreLeads(ctx, area, candidate, leads))]] : []),
      ...(args.verify ? [['verify', async () => {
        const { verdicts, error } = await verifyLeads(ctx, area, leads);
        out.verdicts = verdicts;
        if (error) throw new Error(error);
      }]] : []),
      ...(args.prove ? [['prove', async () => {
        const left = leads.filter((l) => out.verdicts.get(l.id).verdict === 'unresolved');
        if (!left.length) return;
        const { verdicts, given, error } = await proveLeads(ctx, area, left);
        for (const [id, v] of verdicts) if (v.verdict === 'confirmed' || given.has(id)) out.verdicts.set(id, { ...v, proved: v.verdict === 'confirmed' });
        if (error) throw new Error(error);
      }]] : []),
    ];
    for (const [name, step] of steps) {
      if (ctx.metered) {
        out.errors.push(`${name}: not run, since the job before it wrote only five-minute cache, the sign of metered usage (--metered runs on)`);
        break;
      }
      say(`scan ${area.id}: ${name}`);
      try {
        await step();
      } catch (error) {
        out.errors.push(`${name}: ${error.message}`);
        if (name === 'verify' && args.prove) {
          out.errors.push('prove: not run, since verifying failed');
          break;
        }
      }
    }
  } catch (error) {
    out.errors.push(error.message);
  } finally {
    off();
    drop();
  }
  for (const e of out.errors) say(`scan ${area.id}: ${e}`);
  return out;
};
