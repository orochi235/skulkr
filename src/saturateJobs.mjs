/**
 * Saturation's model jobs: one blind review of an area by one source, exactly as a round's reviewer runs, and the
 * ledger matcher. Both launch through the configured runner by `dispatch`, from the frozen tree.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOB_OUT } from './config.mjs';
import { preloadedFiles } from './area.mjs';
import { fill, brief, projectVars } from './brief.mjs';
import { dispatch } from './dispatch.mjs';
import { isFinished, parseFindings, reviewText } from './findings.mjs';
import { matchShell, reviewShell, stageIn } from './jobs.mjs';
import { agentFor } from './agent/index.mjs';
import { settingOf } from './agent/stages.mjs';
import { agentRowOf, rowWith, withAgentRows } from './agentTable.mjs';
import { ledgerDirOf, ledgerMatchPrompt, matchOf, showAccount } from './ledger.mjs';
import { recentlyChanged, reviewFileList } from './reviewFiles.mjs';
import { LOCAL_NODE, createSlots } from './slots.mjs';
import { sleep } from './after.mjs';
import { readIf } from './text.mjs';

const POLL_MS = 15_000;
const UNAVAILABLE_TTL_MS = 5 * 60_000;

/** `cfg` with its reviews run on `source`, a harness's name, on the row the agents table gives it (`rowWith`): a
 *  delve's source is its review stage's row for its jobs, so a reviewer dispatched as `review-<source>` reads it too. */
export const sourceConfigOf = (cfg, source) => {
  const row = rowWith(cfg, 'delve', source);
  return withAgentRows(cfg, { delve: row, review: row });
};

/** `cfg` with the ledger matcher run on `matcher` for one command (`--matcher`), over the agents table's fold. */
export const withMatcher = (cfg, matcher) => withAgentRows(cfg, { fold: rowWith(cfg, 'fold', matcher) });

/** `cfg` with its match jobs run as the ledger matcher: on the agents table's fold row (`--matcher` for one command),
 *  so a job dispatched as `match` runs and is priced as one. */
export const ledgerMatchConfigOf = (cfg) => withAgentRows(cfg, { match: agentRowOf(cfg, 'fold') });

/** Throws, before anything is spent, when the ledger matcher's agent is unknown or the config cannot run it. */
export const requireLedgerMatcher = (cfg) => {
  const m = ledgerMatchConfigOf(cfg);
  const problem = agentFor(m, 'match').problemFor?.(m, 'fold');
  if (problem) throw new Error(`the ledger matcher: ${problem} (the agents table's fold, or --matcher)`);
};

/** Throws, before anything is spent, when a source names no agent or one the config cannot run reviews on. */
export const requireSources = (cfg, sources) => {
  for (const s of sources) {
    const c = sourceConfigOf(cfg, s);
    const problem = agentFor(c, 'delve').problemFor?.(c, 'delve');
    if (problem) throw new Error(`delve source ${s}: ${problem}`);
  }
};

/** The agent a delve over `sources` reviews on, for its lease's badge: theirs when they share one, else `claude`, whose
 *  account a mix spends. */
export const sourcesAgentOf = (cfg, sources) => {
  const names = new Set(sources.map((s) => agentFor(sourceConfigOf(cfg, s), 'review').name));
  return names.size === 1 ? [...names][0] : 'claude';
};

/** What every saturation job reads: the config, runner, frozen tree, and the slots it takes jobs in; `nodes`, when given,
 *  the only nodes its jobs run on, each named to the runner. */
export const createSaturateContext = ({ cfg, runner, frozen, base, commit, area, say, nodes }) => {
  // A runner that keeps its jobs on this machine leases this machine's slots, whatever nodes the config lists for its own runner.
  const slots = createSlots(cfg, runner.routesLocal ? [LOCAL_NODE] : nodes, { about: { saturate: area }, places: Boolean(runner.places) });
  let unavailable = { at: 0, nodes: new Set() };
  const ctx = {
    cfg, runner, frozen, base, commit, say,
    budget: cfg.budget, earlierNights: [], nightDir: ledgerDirOf(cfg, area),
    stopped: () => false,
    metered: false,
    usage: (record) => {
      if (cfg.saturate.guardMetered && meteredRecord(cfg, record)) ctx.metered = true;
    },
    refuse: (node) => slots.refuse(node),
    onAccount: (dir) => showAccount(cfg, [area], dir),
    acquire: async (role) => {
      for (;;) {
        if (Date.now() - unavailable.at > UNAVAILABLE_TTL_MS) unavailable = { at: Date.now(), nodes: runner.unavailableNodes() };
        const slot = slots.take(role, { exclude: unavailable.nodes });
        if (slot) return slot;
        await sleep(POLL_MS);
      }
    },
  };
  return ctx;
};

/** Whether a job's usage record shows it ran metered, as its role's agent reads it (`meteredOf`). */
export const meteredRecord = (cfg, record) => Boolean(record?.role && agentFor(cfg, record.role).meteredOf?.(record));

/** The directory occasion `key`'s jobs write to. */
export const occasionJobsOf = (cfg, area, key) => join(ledgerDirOf(cfg, area), 'jobs', key);

const taskOf = (cfg, area, key, step) => `${cfg.name}-saturate-${area}-${key}-${step}`;

/**
 * One blind review of `area` (`{ id, files }`) by `source`, a round's reviewer job exactly: the config's reviewer brief,
 * then `notes`, what it is told of the area's rulings (`notedSectionOf`), its files preloaded where `review.preload` and the agent allow. Answers `{ text, findings, finished, costUsd, minutes, model, usage }`, `model` the one it ran on ('' where its record names none) and `usage` the job's raw usage record.
 */
export const runReview = async (ctx, area, key, source, notes = '') => {
  const cfg = sourceConfigOf(ctx.cfg, source);
  const inDir = stageIn({ ...ctx, cfg }, area);
  const vars = { ...projectVars(cfg, 'reviewer'), round: 'saturation', area: area.id, commit: ctx.commit, out: `${JOB_OUT}/findings.md`, files: reviewFileList(ctx.frozen, area.files, recentlyChanged(ctx.frozen, area.files)) };
  const agent = agentFor(cfg, 'delve');
  const preloading = Boolean(cfg.review?.preload && agent.stdin);
  const prompt = `saturate-review-${source}.md`;
  writeFileSync(join(inDir, prompt), `${fill(brief(cfg, 'reviewer'), vars)}\n\n${readFileSync(cfg.briefPath('scourTriage'), 'utf8')}${notes}${preloading ? `\n\n${preloadedFiles(ctx.frozen, area.files)}` : ''}`);
  writeFileSync(join(inDir, 'files.txt'), `${area.files.join('\n')}\n`);
  const to = join(occasionJobsOf(cfg, area.id, key), 'review');
  const run = await dispatch({ ...ctx, cfg }, area, `review-${source}`, {
    kind: 'review', expect: agent.reviewExpect(cfg), shell: (c) => reviewShell(c, area.id, settingOf(ctx.budget, 'delve'), prompt, preloading, 'delve'), to,
    task: taskOf(cfg, area.id, key, source), logPath: join(to, '..', 'review.log'),
    about: `Blind ${source} review ${key} of area ${area.id} for saturation: lists defects without fixing.`,
  });
  const text = reviewText(readIf(join(to, 'findings.md')), run.reply);
  return { text, findings: parseFindings(text), finished: run.launched && isFinished(text), held: run.held === true, costUsd: run.usage?.costUsd ?? 0, minutes: run.minutes ?? 0, model: (run.usage?.models ?? []).join(','), usage: run.usage };
};

/** What a job that ended while its account was held throws, where its caller has no answer to go on with. */
export class QuotaHeld extends Error {}

/** One ledger matcher job, its reply unchecked; throws {@link QuotaHeld} where a halt ended its wait. */
const runLedgerMatch = async (ctx, area, key, attempt, prompt) => {
  const cfg = ledgerMatchConfigOf(ctx.cfg);
  writeFileSync(join(stageIn({ ...ctx, cfg }, area), 'ledger-match.md'), prompt);
  const to = join(occasionJobsOf(cfg, area.id, key), `match${attempt}`);
  // A match answers the ledger as it stood, so an earlier attempt's reply is never reused.
  rmSync(to, { recursive: true, force: true });
  // The ledger matcher's own ceiling stands in for the match role's, so dispatch's ceiling line names it too.
  const budget = { ...ctx.budget, match: settingOf(ctx.budget, 'fold') };
  const run = await dispatch({ ...ctx, cfg, budget }, area, 'match', {
    kind: 'review', expect: 'none', shell: (c) => matchShell(c, area.id, budget.match, 'ledger-match.md', 'fold'), to,
    task: taskOf(cfg, area.id, key, `match${attempt}`), logPath: join(to, '..', `match${attempt}.log`),
    about: `Matches saturation occasion ${key} of area ${area.id} against its ledger of defects.`,
  });
  if (run.held) throw new QuotaHeld(`ledger match ${key}: ended while held on its account's limits`);
  return { reply: run.reply ?? '', costUsd: run.usage?.costUsd ?? 0, minutes: run.minutes ?? 0, models: run.usage?.models ?? [], usage: run.usage };
};

/**
 * The ledger matcher's checked answer for a report (`{ findings }` parsed, or `{ raw }` to enumerate), tried once
 * more on a reply that does not check out, `fixed` the defects fixed in the code reviewed (`fixedHereOf`'s). Answers `{ match, costUsd, minutes, matcher, usages }`, `matcher` the models the reply came from and `usages` each attempt's raw usage record; throws after the second bad reply.
 */
export const matchReport = async (ctx, area, key, ledger, report, fixed = new Map()) => {
  const prompt = ledgerMatchPrompt(fill(readFileSync(ctx.cfg.briefPath('ledgerMatch'), 'utf8'), projectVars(ctx.cfg, 'matcher')), ledger, report, fixed);
  let costUsd = 0;
  let minutes = 0;
  const usages = [];
  const errors = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const run = await runLedgerMatch(ctx, area, key, attempt, prompt);
    costUsd += run.costUsd;
    minutes += run.minutes;
    usages.push(run.usage);
    try {
      return { match: matchOf(run.reply, ledger, report.findings, fixed), costUsd, minutes, usages, ...(run.models.length ? { matcher: run.models.join(',') } : {}) };
    } catch (error) {
      errors.push(error.message);
      ctx.say(`ledger match ${key}: attempt ${attempt} unusable (${error.message})`);
    }
  }
  throw new Error(`the ledger matcher gave no usable answer for occasion ${key}: ${errors.join('; ')}`);
};
