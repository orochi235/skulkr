/**
 * The triage stage's job, `skulkr scour triage <area>` (docs/scour.md "Triage"): one model job that rules on what the
 * area holds awaiting a ruling and reads its unread queued defects for a shared cause, unattended, in place of a
 * session running the `skulkr-rule` skill. It opens `main`'s tip read-only, and what it answers is what a session's
 * rulings are: lines in `rulings.jsonl` (one commit), read marks, and an ask list for a person.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentFor, briefPathFor } from './agent/index.mjs';
import { runStage } from './askModel.mjs';
import { indexLockAfter, lockText } from './batch.mjs';
import { fill } from './brief.mjs';
import { firstJson } from './findings.mjs';
import { onStopSignal } from './scourTeardown.mjs';
import { loggingSay } from './delveLive.mjs';
import { ledgerDirOf, showAccount, withLedgerHeld } from './ledger.mjs';
import { claimRunIn } from './fixRun.mjs';
import { appendHistory } from './scourHistory.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { mainCommitOf, ruleGroups } from './scourRulings.mjs';
import { dropSpentFromFixQueue, queueRuledToFix } from './scourSpent.mjs';
import { settleRuledSpots } from './scourSpot.mjs';
import { markSymptomsRead, symptomLines } from './scourSymptoms.mjs';
import { noteTriageFailed, settleTriage, triageWorkOf } from './scourTriageWork.mjs';

/** The rulings a triage job may give. `filed` only points at an entry the project's to-do file already holds: writing
 *  a new entry is a person's to do. */
const GIVES = ['fix', 'dismiss', 'fixed', 'filed'];

/** How long triage waits between looks at a locked git index, half a minute in all: before its model runs, so a lock a
 *  dead git left costs no reply, and again as its rulings are committed. */
const LOCK_WAITS_MS = [500, 1000, 2000, 4000, 8000, 15_000];

/** The fewest words a `filed` ruling's `in` may name, so it picks out one entry and not any line that says "the". */
const FILED_MIN_WORDS = 4;

/** `text` as `filed`'s check compares it: emphasis marks dropped, whitespace run together. */
const flat = (text) => String(text).replace(/\*\*|__/g, '').replace(/\s+/g, ' ').trim();

/** A `filed` ruling's `in` without a lead naming the to-do file (`docs/TODO.md:80:`, as a person's `--in` reads) or
 *  quotes around it: the entry's words alone. */
const entryWordsOf = (where, todo) => {
  const text = where.trim();
  const lead = text.startsWith(todo) ? text.slice(todo.length).replace(/^(:\d+)?:?\s*/, '') : text;
  return lead.replace(/^["'“]|["'”]$/g, '').trim();
};

/**
 * Whether `todoText`, the project's to-do file at the triaged commit, holds the words `words` (whitespace and bold
 * marks aside), at least {@link FILED_MIN_WORDS} of them: what a triage `filed` ruling's `in` must name.
 * @param {string | null} todoText @param {string} words
 */
export const todoHolds = (todoText, words) => {
  const want = flat(words);
  return Boolean(todoText) && want.split(' ').length >= FILED_MIN_WORDS && flat(todoText).includes(want);
};

const refuse = (why) => new Error(`triage reply: ${why}`);

/**
 * The reply's one JSON object, checked against what the job was handed (`awaiting` and `unread` ids) and the repository
 * (`resolveCommit`, a commit's full sha on `main`, or null; `todo`, the to-do file's path, and `todoText`, its text at
 * the triaged commit, or null where it has none): `{ rulings, ask, read, left }`, `left` each handed id the reply names
 * nowhere, a `fixed` ruling's `in` the full sha, a `filed` one's `<todo>: <the entry's first words>`. Throws
 * `triage reply: …` on anything it cannot record whole, so a bad reply records nothing.
 * @param {string} reply @param {{ awaiting: string[], unread: string[], resolveCommit: (sha: string) => string | null,
 *   todo?: string, todoText?: string | null }} handed
 */
export const parseTriageReply = (reply, { awaiting, unread, resolveCommit, todo = 'docs/TODO.md', todoText = null }) => {
  let body;
  try {
    body = firstJson(String(reply ?? ''));
  } catch {
    throw refuse('no JSON object');
  }
  const list = (v, what) => {
    if (v === undefined) return [];
    if (!Array.isArray(v)) throw refuse(`${what} is not a list`);
    return v;
  };
  const rulings = list(body.rulings, 'rulings');
  const ask = list(body.ask, 'ask');
  const read = list(body.read, 'read');
  const handedIds = new Set([...awaiting, ...unread]);
  const seen = new Set();
  const take = (id) => {
    if (typeof id !== 'string' || !handedIds.has(id)) throw refuse(`${id} was not handed in`);
    if (seen.has(id)) throw refuse(`${id} appears twice`);
    seen.add(id);
  };
  const ids = (g, what) => {
    const got = list(g?.ids, `${what}'s ids`);
    if (got.length === 0) throw refuse(`${what} names no ids`);
    for (const id of got) take(id);
    return got;
  };
  const why = (g, what) => {
    if (typeof g?.why !== 'string' || !g.why.trim()) throw refuse(`${what} gives no why`);
    return g.why.trim();
  };
  const groups = rulings.map((g, i) => {
    const what = `ruling ${i + 1}`;
    if (!GIVES.includes(g?.ruling)) throw refuse(`${what}'s ruling is one of ${GIVES.join(', ')}, not ${g?.ruling}`);
    const group = { ids: ids(g, what), ruling: g.ruling, why: why(g, what) };
    if (g.ruling === 'filed') {
      if (typeof g.in !== 'string' || !g.in.trim()) throw refuse(`${what} is filed and names no ${todo} entry in \`in\``);
      // A model may lead with the file's name, as a person's `--in` does, and a line number after it.
      const words = entryWordsOf(g.in, todo);
      if (!todoHolds(todoText, words)) throw refuse(`${what} is filed in "${g.in}", and ${todo} holds no entry with those words (at least ${FILED_MIN_WORDS}); a new entry is a person's to file: put it in ask`);
      return { ...group, in: `${todo}: ${flat(words)}` };
    }
    if (g.ruling !== 'fixed') return group;
    if (typeof g.in !== 'string' || !g.in.trim()) throw refuse(`${what} is fixed and names no commit in \`in\``);
    const sha = resolveCommit(g.in.trim());
    if (!sha) throw refuse(`${what} is fixed in ${g.in}, and there is no commit ${g.in} on main`);
    return { ...group, in: sha };
  });
  // An ask names why no rule of the instructions file settles it: a reply that cannot say so should have ruled.
  const asks = ask.map((g, i) => {
    const what = `ask ${i + 1}`;
    const group = { ids: ids(g, what), why: why(g, what) };
    if (typeof g?.unsettled !== 'string' || !g.unsettled.trim()) throw refuse(`${what} does not say in \`unsettled\` why no rule of the instructions file settles it`);
    return { ...group, unsettled: g.unsettled.trim() };
  });
  for (const id of read) {
    if (awaiting.includes(id)) throw refuse(`${id} awaits a ruling, so it cannot only be read`);
    take(id);
  }
  return { rulings: groups, ask: asks, read, left: [...handedIds].filter((id) => !seen.has(id)) };
};

/** `awaiting` (`triageWorkOf`'s) as the prompt's lines: id, why it waits, claim, where, the fixer's reason. */
const awaitingLines = (awaiting) => (awaiting.length === 0 ? ['(none)'] : awaiting.flatMap(({ defect: d, why, fixer }) => [
  `- ${d.id} (${why}): ${d.claim}`,
  `    where: ${d.where}`,
  ...(d.cause ? [`    cause: ${d.cause}`] : []),
  ...(fixer ? [`    fixer: ${fixer}`] : []),
]));

/** The job's prompt: the brief filled with the area, its files and both lists. */
export const triagePromptOf = (cfg, { ledger, awaiting, unread }) => fill(readFileSync(briefPathFor(cfg, 'triage'), 'utf8'), {
  project: cfg.name,
  area: ledger.area,
  files: (ledger.files ?? []).map((f) => `- ${f}`).join('\n'),
  awaiting: awaitingLines(awaiting).join('\n'),
  unread: unread.length ? symptomLines([{ ledger, defects: unread }]).slice(1).join('\n') : '(none)',
  instructions: agentFor(cfg, 'triage').instructions,
  todo: todoFileOf(cfg),
});

/** The project's to-do file, relative to its root: `causes.todo`, the file `skulkr causes --file` writes. */
export const todoFileOf = (cfg) => cfg.causes?.todo ?? 'docs/TODO.md';

const tally = (rulings) => {
  const n = (r) => rulings.filter((g) => g.ruling === r).reduce((s, g) => s + g.ids.length, 0);
  return { fix: n('fix'), dismiss: n('dismiss'), fixed: n('fixed'), filed: n('filed') };
};

/**
 * What a triage reply (`parseTriageReply`'s) made of the questions it was handed (`awaiting` ids) and of the rest:
 * `symptoms`, defects sent to one fix of a cause they share, and `causes`, how many such; `answered`, questions it
 * ruled on; `forwarded`, questions it left to a person; and `raised`, defects nobody had questioned that it asks a person about.
 */
export const triageOutcomesOf = ({ rulings, ask }, awaiting) => {
  const shared = rulings.filter((g) => g.ruling === 'fix' && g.ids.length > 1);
  const ids = (groups) => groups.flatMap((g) => g.ids);
  const questions = (list) => list.filter((id) => awaiting.includes(id)).length;
  const asked = ids(ask);
  return { symptoms: ids(shared).length, causes: shared.length, answered: questions(ids(rulings)), forwarded: questions(asked), raised: asked.length - questions(asked) };
};

/**
 * `skulkr scour triage <area>`: holds the ledger, checks `main`'s tip out in a scratch worktree, runs `agents.triage` on
 * the brief there within `budget.triage`, and records its reply: rulings in one commit of `rulings.jsonl` on `root`'s
 * branch, read marks, the ask list, and the ids it left out as attempted; then the spot and fix queue updates a ruling
 * makes, a `triage` line on History and one on `<state>/scour/usage.jsonl`, each with the job's number (`run`, from the
 * sequence fix runs share). Answers its number and counts, or null when the area
 * holds nothing to triage. A reply it cannot record whole records nothing and throws, and so does a git index still
 * locked after `lockWaitsMs`, before the model runs. `run` is `runStage` but in tests.
 */
export const triageArea = async (cfg, root, area, sayOut, { run = /** @type {(cfg: any, stage: string, prompt: string, opts: Parameters<typeof runStage>[3]) => any} */ (runStage), onStop = onStopSignal, lockWaitsMs = LOCK_WAITS_MS } = {}) => {
  const handed = triageWorkOf(cfg, root, area);
  if (!handed) {
    sayOut(`${area}: nothing to triage`);
    return null;
  }
  // What it was handed, for the page's readout and shelf while it runs.
  const triage = {
    awaiting: handed.awaiting.length, unread: handed.unread.length,
    ids: { awaiting: handed.awaiting.map((a) => a.defect.id), unread: handed.unread.map((d) => d.id) },
  };
  return withLedgerHeld(cfg, area, { about: { does: 'triage', triage } }, async (ledger) => {
    const say = loggingSay(cfg, area, sayOut);
    // Read again under the lease, so the prompt and the rulings go by the same ledger.
    const work = triageWorkOf(cfg, root, area);
    if (!work) {
      say(`${area}: nothing to triage`);
      return null;
    }
    const started = new Date().toISOString();
    // Its number from the sequence fix runs share (`claimRunIn`), so `#312` names this one job.
    const { n: number } = claimRunIn(cfg, 'triage');
    const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    const scratch = mkdtempSync(join(tmpdir(), `skulkr-triage-${area.replace(/[^\w.-]+/g, '-')}-`));
    const tree = join(scratch, 'tree');
    // Kept while it runs, where the page reads any live job's log (`liveScourOf`).
    const jobs = join(ledgerDirOf(cfg, area), 'jobs', 'triage');
    const handedN = work.awaiting.length + work.unread.length;
    say(`skulkr: triage #${number} ${area}: ${work.awaiting.length} awaiting a ruling, ${work.unread.length} unread`);
    // A job that fails still leaves its History line, saying why, so its spend is not only on `usage.jsonl`.
    const failed = (e, usd = 0) => {
      // Counted against what it was handed, so the drain does not start the area by itself again and again; but not
      // for a locked index, which says nothing of the area and holds the drain itself.
      if (!/\bindex\.lock\b/.test(String(e?.message ?? e))) noteTriageFailed(cfg, ledger, [...work.awaiting.map((a) => a.defect.id), ...work.unread.map((d) => d.id)]);
      appendHistory(cfg, { kind: 'triage', run: number, area, commit: ledger.commit, started, ended: new Date().toISOString(), rulings: 0, fix: 0, dismiss: 0, fixed: 0, filed: 0, read: 0, ask: 0, left: 0, usd, failed: String(e?.message ?? e) });
      return e;
    };
    let answer;
    let model = null;
    // The commit it triages, fixed now: the tree it reads and the to-do file a `filed` ruling is checked against.
    let at;
    const clear = () => {
      model?.kill();
      try { git('worktree', 'remove', '--force', tree); } catch { /* never made, or gone */ }
      rmSync(scratch, { recursive: true, force: true });
      rmSync(jobs, { recursive: true, force: true });
    };
    // A stop signal ends the model with the job and takes the tree away, which a `finally` would not live to do.
    const off = onStop(clear);
    try {
      const lock = await indexLockAfter(root, lockWaitsMs);
      if (lock) throw new Error(`${lockText(lock)}, so no ruling could be committed: stopped before running the model. If no git is running there, delete the lock and triage again`);
      at = git('rev-parse', '--verify', `${cfg.git.main}^{commit}`).trim();
      git('worktree', 'add', '--quiet', '--detach', tree, at);
      rmSync(jobs, { recursive: true, force: true });
      mkdirSync(jobs, { recursive: true });
      answer = await run(cfg, 'triage', triagePromptOf(cfg, work), { cwd: tree, budgetUsd: cfg.budget.triage, files: ledger.files ?? [], logFile: join(jobs, 'reading.log'), onChild: (c) => { model = c; }, onAccount: (dir) => showAccount(cfg, [area], dir), say });
    } catch (e) {
      throw failed(e);
    } finally {
      off();
      model = null;
      clear();
    }
    const usd = answer.costUsd ?? answer.record?.costUsd ?? 0;
    mkdirSync(scourStateDirOf(cfg), { recursive: true });
    appendFileSync(join(scourStateDirOf(cfg), 'usage.jsonl'), `${JSON.stringify({ stage: 'triage', run: number, area, at: new Date().toISOString(), ...answer.record })}\n`);
    // A fix on `main`, by its full sha: a branch name or a commit no landing took would hold a paused delve.
    const resolveCommit = (rev) => mainCommitOf(cfg, git, rev);
    let got;
    try {
      const todo = todoFileOf(cfg);
      let todoText = null;
      try { todoText = git('show', `${at}:${todo}`); } catch { /* the project keeps no to-do file */ }
      got = parseTriageReply(answer.reply, { awaiting: work.awaiting.map((a) => a.defect.id), unread: work.unread.map((d) => d.id), resolveCommit, todo, todoText });
    } catch (e) {
      throw failed(e, usd);
    }
    const t = tally(got.rulings);
    const ruled = t.fix + t.dismiss + t.fixed + t.filed;
    if (got.rulings.length) {
      try {
        ruleGroups(cfg, root, ledger, got.rulings, say, `triage ${area}: ${got.rulings.map((g) => `${g.ruling} ${g.ids.join(' ')}`).join('; ')}`, { lockRetryMs: lockWaitsMs });
      } catch (e) {
        throw failed(e, usd);
      }
    }
    if (got.read.length) markSymptomsRead(cfg, root, ledger, got.read, say);
    if (got.ask.length || got.left.length) settleTriage(cfg, ledger, { ask: got.ask, attempted: got.left });
    if (got.rulings.length) {
      settleRuledSpots(cfg, root, say);
      dropSpentFromFixQueue(cfg, root, say);
      queueRuledToFix(cfg, root, say);
    }
    const asked = got.ask.reduce((s, a) => s + a.ids.length, 0);
    const o = triageOutcomesOf(got, work.awaiting.map((a) => a.defect.id));
    appendHistory(cfg, { kind: 'triage', run: number, area, commit: ledger.commit, started, ended: new Date().toISOString(), rulings: ruled, ...t, ...o, read: got.read.length, ask: asked, left: got.left.length, usd });
    say(`triage #${number} ${area}: ${ruled} rulings (${t.fix} fix, ${t.dismiss} dismiss, ${t.fixed} fixed, ${t.filed} filed) over ${handedN} defects, ${got.read.length} read, ${asked} to ask (${o.symptoms} symptoms of ${o.causes} shared causes; questions: ${o.answered} answered, ${o.forwarded} forwarded, ${o.raised} raised)${got.left.length ? `, ${got.left.length} left` : ''}`);
    return { run: number, rulings: ruled, read: got.read.length, ask: asked, left: got.left.length, usd };
  });
};

/** What every triage job has cost, from `<state>/scour/usage.jsonl` (never trimmed, unlike History): the header's spend. */
export const triageSpendOf = (cfg) => {
  const path = join(scourStateDirOf(cfg), 'usage.jsonl');
  if (!existsSync(path)) return 0;
  return readFileSync(path, 'utf8').split('\n').reduce((sum, line) => {
    if (!line.includes('"stage":"triage"')) return sum;
    try {
      const r = JSON.parse(line);
      return r.stage === 'triage' ? sum + (Number(r.costUsd) || 0) : sum;
    } catch { return sum; }
  }, 0);
};
