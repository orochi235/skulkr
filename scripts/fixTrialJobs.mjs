/**
 * `fixTrial.mjs`'s jobs: a fixer exactly as a scour fix run's, but with no repair after its verify; a run of a case's
 * hidden tests on a patch series, on the fleet as a verify; and the judge of a candidate fix.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fill, brief, projectVars } from '../src/brief.mjs';
import { dispatch } from '../src/dispatch.mjs';
import { fixShell, reviewShell, stageIn, stoppedBeforeModel, timeoutOf } from '../src/jobs.mjs';
import { agentFor } from '../src/agent/index.mjs';
import { firstJson } from '../src/findings.mjs';
import { checkedIn, patchesIn, soloVerify, summaryOf } from '../src/repair.mjs';
import { scourFindingsMarkdown, scourSource } from '../src/scourFix.mjs';
import { scourVerdictsOf } from '../src/scourFixStatus.mjs';
import { trailerFixesOf, withTrailersRead } from '../src/scourReverts.mjs';

/** `base` with role `role` run as configuration `c` (`{ agent, model, effort }`). */
export const configFor = (base, c, role) => ({
  ...base,
  agent: { ...(typeof base.agent === 'object' ? base.agent : { review: base.agent ?? 'claude', match: base.agent ?? 'claude', fix: base.agent ?? 'claude' }), [role]: c.agent },
  [c.agent]: { ...base[c.agent], models: { ...base[c.agent]?.models, [role]: c.model }, effort: { ...base[c.agent]?.effort, [role]: c.effort } },
});

/**
 * One fixer on case `c`'s defect, in `area` (its own id, so passes at once stage apart), run as configuration
 * `config`, then its verify's verdict, the frozen tree's own failures set aside, with no repair. Answers the raw
 * measurements: `{ launched, node, minutes, costUsd, usage, report, verdict, commits, mbox, verify, stopped }`.
 */
export const runFixer = async (ctx, area, c, config) => {
  const cfg = configFor(ctx.cfg, config, 'fix');
  const fctx = { ...ctx, cfg };
  const inDir = stageIn(fctx, area);
  writeFileSync(join(inDir, 'scour.md'), scourFindingsMarkdown([c.defect]));
  const source = scourSource(area.id, ctx.commit, 'the commit the original fix started from', c.ledgerCommit, 1);
  writeFileSync(join(inDir, 'fix.md'), fill(brief(cfg, 'fixer'), { ...projectVars(cfg, 'fixer'), round: 'fix trial', area: area.id, commit: ctx.commit, source }));
  const to = join(ctx.nightDir, 'jobs', area.id, 'fix');
  const run = await dispatch(fctx, area, 'fix', {
    kind: 'fix', expect: 'none', shell: fixShell(cfg, area.id, ctx.budget.fix, 1, null), to, timeoutMin: timeoutOf(cfg),
    env: { FROZEN_TREE: ctx.frozenTree, ...ctx.identity }, task: `${cfg.name}-trial-${area.id}-fix`, logPath: join(to, '..', 'fix.log'),
    about: `Fixer for a fix trial: ${c.key}, as ${config.spec}.`,
  });
  const mboxPath = join(to, 'fix.mbox');
  const commits = patchesIn(mboxPath);
  const mbox = commits ? readFileSync(mboxPath, 'utf8') : '';
  const [claimed] = withTrailersRead(scourVerdictsOf(run.reply, [c.defect.id]), trailerFixesOf(mbox));
  const verify = commits ? summaryOf(await checkedIn(fctx, area, to, mboxPath, 'fix')) : null;
  return {
    launched: run.launched, node: run.node, minutes: run.minutes ?? 0, costUsd: run.usage?.costUsd ?? 0, usage: run.usage ?? null,
    report: run.reply ?? '', verdict: claimed?.verdict ?? null, verdictLine: claimed?.line ?? null, commits, mbox, verify,
    stopped: stoppedBeforeModel(to) || null,
  };
};

/**
 * The hidden tests `tests` run on patch series `series` (from the frozen commit), as a verify on the fleet: `{ ran,
 * failed, counts, timedOut, why }`, `failed` the test files that failed, `ran` false when no answer came.
 */
export const runHidden = async (ctx, area, series, tests, label) => {
  const cfg = { ...ctx.cfg, checks: { ...ctx.cfg.checks, verify: { command: `npx vitest run --maxWorkers=4 ${tests.join(' ')}`, timeoutMin: 20 } } };
  const file = join(stageIn({ ...ctx, cfg }, area), `${label}.series.mbox`);
  writeFileSync(file, series);
  const v = await soloVerify({ ...ctx, cfg }, area, file, { gui: false, label: `hidden-${label}`, extra: [] });
  const ran = !v.unrun && !v.timedOut && v.counts !== undefined;
  const failed = ran ? tests.filter((t) => v.ok === false && (v.failedFiles ?? []).some((f) => f === t || f.endsWith(`/${t}`) || t.endsWith(`/${f}`))) : [];
  return { ran, ok: v.ok, failed, counts: v.counts ?? null, timedOut: Boolean(v.timedOut), why: v.why ?? null, exit: v.exit ?? null };
};

const JUDGE_BRIEF = readFileSync(new URL('./fixTrialJudge.md', import.meta.url), 'utf8');
const VERDICTS = { fix: ['fixed', 'partial', 'not'], scope: ['clean', 'extra', 'harmful'] };
const clip = (text, max = 60_000) => (text.length > max ? `${text.slice(0, max)}\n… (cut at ${max} characters)` : text);
/** A patch series as its diffs alone, commit messages kept, mail headers dropped. */
const diffOf = (mbox) => mbox.replace(/^From [0-9a-f]{40} .*\n(?:(?:From|Date): .*\n)*/gm, '');

/**
 * The judge's ruling on a candidate fix of case `c`, run as configuration `judge` with read access to the frozen tree:
 * `{ fix, scope, why, costUsd, minutes, usages, replies }`, tried twice on a reply that does not check out.
 */
export const runJudge = async (ctx, area, c, candidate, judge) => {
  const cfg = configFor(ctx.cfg, judge, 'review');
  const prompt = `${fill(JUDGE_BRIEF, projectVars(cfg, 'reviewer'))}\n\n# The defect\n\n${scourFindingsMarkdown([c.defect])}\n# The candidate fix\n\n${clip(diffOf(candidate))}\n\n# The reference fix\n\n${clip(diffOf(c.mbox))}\n`;
  let costUsd = 0;
  let minutes = 0;
  const usages = [];
  const replies = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const inDir = stageIn({ ...ctx, cfg }, area);
    writeFileSync(join(inDir, 'judge.md'), prompt);
    writeFileSync(join(inDir, 'files.txt'), `${area.files.join('\n')}\n`);
    const to = join(ctx.nightDir, 'jobs', area.id, `judge${attempt}`);
    rmSync(to, { recursive: true, force: true });
    const run = await dispatch({ ...ctx, cfg }, area, 'review-judge', {
      kind: 'review', expect: agentFor(cfg, 'review').reviewExpect(cfg), shell: reviewShell(cfg, area.id, ctx.budget.review, 'judge.md', false), to,
      task: `${cfg.name}-trial-${area.id}-judge${attempt}`, logPath: `${to}.log`, about: `Judges a candidate fix of ${c.key} for a fix trial.`,
    });
    costUsd += run.usage?.costUsd ?? 0;
    minutes += run.minutes ?? 0;
    usages.push(run.usage ?? null);
    replies.push(run.reply ?? '');
    try {
      const j = firstJson(replies.at(-1));
      for (const k of ['fix', 'scope']) if (!VERDICTS[k].includes(j[k])) throw new Error(`its ${k} is ${j[k]}`);
      return { fix: j.fix, scope: j.scope, why: String(j.why ?? ''), costUsd, minutes, usages, replies };
    } catch (error) {
      ctx.say(`judge ${area.id}: attempt ${attempt} unusable (${error.message})`);
    }
  }
  return { fix: null, scope: null, why: null, costUsd, minutes, usages, replies, error: 'no usable reply in two attempts' };
};

