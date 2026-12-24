/**
 * Session mode, `skulkr scour next <area> [--agent <id>]`: the Claude Code session running it does each pass with a
 * subagent of its own, and this command keeps the books between them. Each call takes in the last task's answer, folds
 * what it can, and hands back the next task (a review, or a ledger match) or says the area has stopped. README "Scour",
 * "Session mode"; the skill that drives it is `skills/skulkr-scour`.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir, withAccount } from './account.mjs';
import { addWorktree, removeWorktree } from './batch.mjs';
import { brief, fill, projectVars } from './brief.mjs';
import { loggingSay } from './delveLive.mjs';
import { isFinished, parseFindings } from './findings.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt, takeLease } from './lease.mjs';
import {
  freezeCommitOf, keepReview, ledgerDirOf, ledgerMatchPrompt, ledgerOf, matchOf, requireSameCommit, reviewCommitOf, writeLedger,
} from './ledger.mjs';
import { startScourLedger } from './scourSplit.mjs';
import { cacheTierOf, sessionTranscriptAt, transcriptAt, transcriptCostOf } from './agentCost.mjs';
import { preloadedFiles } from './area.mjs';
import { recentlyChanged, reviewFileList } from './reviewFiles.mjs';
import { estimateOf, stopReason } from './saturation.mjs';
import { occasionJobsOf, sourceConfigOf } from './saturateJobs.mjs';
import { foldsUnmatched, foldWith, stageReport, tellOccasion, unfoldedTextOf, unmatched } from './scourFold.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { nextPriceOf, scourRuleOf } from './scourPrice.mjs';
import { HALTED, isHalted } from './scourHalt.mjs';
import { pauseWhyFor } from './scourPause.mjs';
import { quotaHoldOf } from './quotaGate.mjs';
import { LOCAL } from './quotaStore.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { writeReport } from './saturationReport.mjs';
import { readIf } from './text.mjs';
import { requireAreaFilesAt } from './scourAreas.mjs';
import { fixedHereOf } from './scourFixedHere.mjs';
import { notedSectionOf } from './scourNoted.mjs';
import { rowWith } from './agentTable.mjs';

const MATCH_ATTEMPTS = 2;
const SOURCE = 'claude';

const pad = (n) => String(n).padStart(2, '0');
const taskPathOf = (cfg, id) => join(ledgerDirOf(cfg, id), 'task.json');
const treeOf = (cfg, root, id) => join(root, '.worktrees', `${cfg.naming.prefix}-saturate-${id}`);

/**
 * Holds `id`'s ledger for the session whose Claude Code process is `pid`, across calls: the lease names that process,
 * so it lasts until the area stops or the session dies. Runs `work(first, release)`, `first` when this call took it.
 */
const withSessionHold = async (cfg, id, pid, about, work) => {
  const path = join(ledgerDirOf(cfg, id), 'lock');
  const held = leaseAt(path);
  if (held?.pid === pid && heldAlive(held)) return work(false, () => rmSync(path, { force: true }));
  if (!takeLease(path, { saturate: id, does: 'delve', configDir: configDir(), ...about, pid })) throw new Error(`another skulkr scour is working on ${id}`);
  return work(true, () => rmSync(path, { force: true }));
};

/**
 * `scour next <area> --release`: lets go of an area this session holds, or one whose holder has died, so a local or
 * fleet `delve` can take it. A task handed out and not answered is dropped (its subagent's pass with it); a review
 * already taken in stays unfolded in the ledger, for whoever folds next. Answers `{ released }`.
 */
const releaseSession = (cfg, root, id, pid, tell) => {
  const path = join(ledgerDirOf(cfg, id), 'lock');
  const held = leaseAt(path);
  if (held && held.pid !== pid && heldAlive(held)) throw new Error(`${id} is held by another live process (pid ${held.pid}), not this session`);
  const task = readJson(taskPathOf(cfg, id));
  if (task?.kind === 'review') rmSync(occasionJobsOf(cfg, id, task.key), { recursive: true, force: true });
  rmSync(taskPathOf(cfg, id), { force: true });
  if (existsSync(treeOf(cfg, root, id))) removeWorktree(root, treeOf(cfg, root, id));
  rmSync(path, { force: true });
  const dropped = task ? `, dropping its ${task.kind} ${task.key} that was still out` : '';
  tell(`released ${id}${dropped}`);
  return { released: id };
};

/** What subagent `agent` cost and its final reply, from its transcript. */
const agentAnswerOf = (cfg, agent, env) => {
  const path = transcriptAt(agent, { session: env.CLAUDE_CODE_SESSION_ID, env });
  if (!path) throw new Error(`no transcript for subagent ${agent}; --agent wants the id the Agent tool gave back`);
  return transcriptCostOf(path, cfg.claude.prices);
};

/**
 * Why no subagent may be started now, or null: only a session whose newest cache write is on the hour's tier is on its
 * plan's usage (`cacheTierOf`), and anything that cannot be shown to be is taken as metered (README "Session mode").
 */
const meteredWhy = (env) => {
  const path = env.CLAUDE_CODE_SESSION_ID && sessionTranscriptAt(env.CLAUDE_CODE_SESSION_ID, env);
  if (!path) return "this session's transcript can't be found, so plan usage can't be told from metered; --metered starts passes anyway";
  const tier = cacheTierOf(path);
  if (tier === '1h') return null;
  return tier === '5m'
    ? "this session's cache writes dropped to five minutes, the sign of usage overage, which is metered; --metered starts passes anyway"
    : 'this session has made no cache write yet, so plan usage cannot be told from metered; --metered starts passes anyway';
};

/**
 * The prompt a subagent is handed: session mode's preface over `body`. Claude Code refuses a subagent's write of a
 * report file, so its answer is its final reply, read back from its transcript.
 */
const subagentPrompt = (cfg, tree, reply, instructions, body) =>
  `${fill(readIf(cfg.briefPath('scourSubagent')), { tree, reply, instructions })}${body}`;

/** Writes task `task`'s prompt and a log line for the live view, records the task, and tells the session what to run. */
const handOut = (cfg, id, task, prompt, model, say) => {
  const dir = occasionJobsOf(cfg, id, task.key);
  mkdirSync(dir, { recursive: true });
  writeFileSync(task.prompt, prompt);
  writeFileSync(join(dir, `${task.step}.log`), `${new Date().toISOString()} subagent ${task.step} handed out\n`);
  writeJson(taskPathOf(cfg, id), { ...task, model: model ?? null }, 1);
  return { task: task.kind, key: task.key, model: model ?? null, prompt: task.prompt };
};

/** What one Read call returns whole: well under its 2,000-line default and its token cap. */
const PART = { lines: 1800, chars: 50_000 };

/** `text` cut at line ends into parts no longer than `limit` (`{ lines, chars }`); an overlong line stands alone. */
export const partsOf = (text, limit = PART) => {
  const parts = [];
  let part = [];
  let chars = 0;
  for (const line of text.split('\n')) {
    if (part.length && (part.length >= limit.lines || chars + line.length + 1 > limit.chars)) {
      parts.push(part.join('\n'));
      part = [];
      chars = 0;
    }
    part.push(line);
    chars += line.length + 1;
  }
  if (part.length) parts.push(part.join('\n'));
  return parts;
};

/**
 * Writes the area's files, as a round's preloading reviewer gets them, into part files beside the prompt, and answers
 * the line telling the subagent to read them all in its first turn: each later turn rereads everything before it, so
 * reading in one turn rather than one file a turn is most of a review's cost (2026-11-26).
 */
const preloadLine = (dir, tree, files) => {
  const paths = partsOf(preloadedFiles(tree, files)).map((text, i) => {
    const path = join(dir, `files-${i + 1}.md`);
    writeFileSync(path, text);
    return path;
  });
  return `- **Every listed file's contents are in ${paths.length === 1 ? 'this file' : `these ${paths.length} files`}; in your first turn, read ${paths.length === 1 ? 'it' : 'them all, in parallel,'} whole: ${paths.map((p) => `\`${p}\``).join(', ')}.** Don't open a listed file again; open others only to follow a call or a type.`;
};

const reviewTask = (cfg, root, ledger, say) => {
  const id = ledger.area;
  const key = `${pad(ledger.occasions.length + 1)}-${SOURCE}`;
  const dir = occasionJobsOf(cfg, id, key);
  mkdirSync(dir, { recursive: true });
  const tree = treeOf(cfg, root, id);
  const vars = {
    ...projectVars(cfg, 'reviewer'), round: 'saturation', area: id, commit: reviewCommitOf(ledger), out: 'your final reply',
    files: reviewFileList(tree, ledger.files, recentlyChanged(tree, ledger.files)),
  };
  const body = `${fill(brief(sourceConfigOf(cfg, SOURCE), 'reviewer'), vars)}\n\n${readIf(cfg.briefPath('scourTriage'))}${notedSectionOf(ledger)}`;
  const instructions = [
    `- **The brief says the tree's \`CLAUDE.md\` is already in your context; it is not.** Read \`${tree}/CLAUDE.md\` in your first turn too.`,
    preloadLine(dir, tree, ledger.files),
  ].join('\n');
  const prompt = subagentPrompt(cfg, tree, 'the whole findings document, ending with its `<!-- done: … -->` line', instructions, body);
  return handOut(cfg, id, { kind: 'review', step: 'review', key, prompt: join(dir, 'prompt.md') }, prompt, rowWith(cfg, 'delve', SOURCE).model, say);
};

const matchTask = (cfg, root, ledger, attempt, spent, say) => {
  const id = ledger.area;
  const entry = ledger.unfolded[0];
  const dir = occasionJobsOf(cfg, id, entry.key);
  const report = entry.kind === 'ingest' ? { raw: unfoldedTextOf(cfg, ledger) } : { findings: entry.findings };
  const body = ledgerMatchPrompt(fill(readIf(cfg.briefPath('ledgerMatch')), projectVars(cfg, 'matcher')), ledger, report, fixedHereOf(cfg, root, ledger));
  const instructions = '- **Read no files.**';
  const prompt = subagentPrompt(cfg, treeOf(cfg, root, id), 'the JSON the brief asks for', instructions, body);
  const task = { kind: 'match', step: `match${attempt}`, key: entry.key, attempt, spent, prompt: join(dir, `match${attempt}.md`) };
  return handOut(cfg, id, task, prompt, rowWith(cfg, 'fold', SOURCE).model, say);
};

/** Tells the session the task it was handed and has not answered, again. */
const again = (task, say) => {
  return { task: task.kind, key: task.key, model: task.model, prompt: task.prompt, again: true };
};

/** Takes in subagent `args.agent`'s answer to `task`. Answers the ledger, or a task to hand out again. */
const takeAnswer = (cfg, root, ledger, task, args, env, rule, say) => {
  if (!args.agent) return { handOut: again(task, say) };
  const { costUsd, minutes, models, reply: out } = agentAnswerOf(cfg, args.agent, env);
  const answered = task.kind === 'review' ? isFinished(out) : out.trim().length > 0;
  rmSync(taskPathOf(cfg, ledger.area), { force: true });
  if (task.kind === 'review') {
    if (!answered) {
      keepReview(cfg, ledger.area, `unfinished-${task.key}-${Date.now()}`, SOURCE, out);
      rmSync(occasionJobsOf(cfg, ledger.area, task.key), { recursive: true, force: true });
      say(`saturate ${ledger.area}: the review ${task.key} never finished ($${costUsd.toFixed(2)}); not counted`);
      return { ledger };
    }
    return { ledger: stageReport(cfg, ledger, { key: task.key, source: SOURCE, model: models.join(','), kind: 'review', text: out, findings: parseFindings(out), costUsd, minutes }) };
  }
  const spent = { costUsd: task.spent.costUsd + costUsd, minutes: task.spent.minutes + minutes };
  try {
    const entry = ledger.unfolded[0];
    const match = matchOf(out, ledger, entry.kind === 'ingest' ? undefined : entry.findings, fixedHereOf(cfg, root, ledger));
    const next = foldWith(cfg, ledger, { match, ...spent, matcher: models.join(",") });
    tellOccasion(cfg, say, next, rule);
    return { ledger: next };
  } catch (error) {
    say(`ledger match ${task.key}: attempt ${task.attempt} unusable (${error.message})`);
    if (task.attempt >= MATCH_ATTEMPTS) {
      throw new Error(`the ledger matcher gave no usable answer for ${task.key}; it waits unfolded, for \`skulkr scour fold ${ledger.area}\``);
    }
    return { handOut: matchTask(cfg, root, ledger, task.attempt + 1, spent, say) };
  }
};

/**
 * `skulkr scour next <area> [--agent <id>] [--at <sha>] [--max N] [--per-defect $] [--price-by defect|kloc]`: answers the task to hand a
 * subagent (`{ task, key, model, prompt, out }`), or `{ stop }` once the area's stop rule holds. `env` is the
 * environment Claude Code gives the commands it runs.
 */
export const scourNext = async (cfg, root, id, args, tell, env = process.env) => {
  const pid = Number(env.CLAUDE_PID);
  if (!(pid > 0)) {
    throw new Error('scour next hands its passes to the Claude Code session that runs it, and none is running this (a Codex session cannot); use the skulkr-scour skill from a Claude Code session, or delve with --fleet');
  }
  if (args.release) return releaseSession(cfg, root, id, pid, tell);
  requireAreaFilesAt(cfg, root, id);
  return withSessionHold(cfg, id, pid, { max: args.max, session: env.CLAUDE_CODE_SESSION_ID ?? null }, async (first, release) => {
    const say = loggingSay(cfg, id, tell, { keep: !first });
    const wanted = args.at === undefined ? undefined : freezeCommitOf(cfg, root, args.at);
    let ledger = ledgerOf(cfg, id);
    requireSameCommit(ledger, args.at, wanted);
    if (!ledger) {
      const commit = wanted ?? freezeCommitOf(cfg, root);
      ledger = await startScourLedger(cfg, root, id, commit, `${id}'s first pass in a session`);
    }
    if (ledger.lines === undefined) ledger = { ...ledger, lines: ledgerLinesOf(cfg, root, ledger, id) };
    writeLedger(cfg, ledger);
    if (first) say(`saturate ${id} at ${reviewCommitOf(ledger).slice(0, 10)}: ${ledger.files.length} files, ${ledger.occasions.length} occasions so far, by this session's subagents`);
    if (!existsSync(treeOf(cfg, root, id))) addWorktree(root, `${cfg.naming.prefix}-saturate-${id}`, reviewCommitOf(ledger));
    const ruleNow = () => scourRuleOf(cfg, root, args);
    const paused = (args.metered ? null : meteredWhy(env) ?? quotaHoldOf(withAccount({}, env.CLAUDE_CONFIG_DIR), { quota: true }, { node: LOCAL })) ?? pauseWhyFor(cfg, 'delve');
    // A task handed out while paused stays recorded, so the next call after the pause hands it out again.
    const give = (step) => {
      if (!paused) return step;
      say(`saturate ${id}: paused, ${paused}`);
      return { pause: paused };
    };
    const task = readJson(taskPathOf(cfg, id));
    if (task) {
      const taken = takeAnswer(cfg, root, ledger, task, args, env, ruleNow(), say);
      if (taken.handOut) return give(taken.handOut);
      ledger = taken.ledger;
    }
    for (;;) {
      if (ledger.unfolded?.length) {
        if (!foldsUnmatched(ledger)) return give(matchTask(cfg, root, ledger, 1, { costUsd: 0, minutes: 0 }, say));
        ledger = foldWith(cfg, ledger, unmatched(ledger));
        tellOccasion(cfg, say, ledger, ruleNow());
        continue;
      }
      const rule = ruleNow();
      const stop = stopReason(estimateOf(ledger), rule, { price: nextPriceOf(ledger, rule.prior, rule.priceBy, rule.sources), lines: ledger.lines }) ?? (isHalted(cfg, id) ? HALTED : null);
      if (!stop) return give(reviewTask(cfg, root, ledger, say));
      say(`saturate ${id}: stopped, ${stop}`);
      say(`saturate ${id}: report at ${writeReport(cfg, id, ledger, rule)}`);
      removeWorktree(root, treeOf(cfg, root, id));
      release();
      if (stop !== HALTED) releaseFinished(cfg, 'delve', id);
      return { stop };
    }
  });
};

/** The lines `scour next` prints for the session: what to hand which subagent, or that the area stopped or paused. */
export const nextLines = (id, step) => {
  if (step.released) return [];
  if (step.stop) return [`stop ${id}: ${step.stop}`];
  if (step.pause) return [`pause ${id}: ${step.pause}`];
  return [`task: ${step.task} ${step.key}`, `model: ${step.model ?? 'the session default'}`, `prompt: ${step.prompt}`];
};
