/**
 * A job's `claude -p --output-format stream-json --verbose` on stdin, turned into onto progress on stdout,
 * and the stream's `result` event, verbatim, written to the result file, where `--output-format json`
 * would have put it. Runs on the node, from `.skulkr/in`, so it imports nothing outside node itself.
 *
 *   node progress.mjs <files.txt> <result.json>      a reviewer: each listed file it first reads
 *   node progress.mjs --commits <n> [--checks <checks.json>] [--proof <file>] <result.json>
 *       a fixer: each commit it makes, of its n findings, then, given the config's `checks.tally` patterns, each
 *       check it runs (`checks`) and the tests they pass (`tests`); with `--proof`, the commit its final check last
 *       passed at, written to `<file>` and removed when one fails, so the hand-back's verify need not run them again
 *   node progress.mjs --plain <result.json>          any other job, which counts nothing
 *
 * Each `rate_limit_event` prints a `skulkr: quota <json>` line, the account's limits as `quota.mjs` reads them, and
 * is kept in `quota.json` beside the result. After any form's own arguments, `--pid <file>` names the file holding the pid of the
 * `claude` it reads, which it then stops once the stream says the account is in overage, or, with `--hold <file>`, once
 * that file holds an overage hold another job placed; the result it writes is then `quota_overage`, an error.
 *
 * A reviewer's stream gets a `skulkr: finding <json>` line, `{ claim, where }`, for each finding as its findings file
 * gains it, so the dashboard can list a running review's findings from its log on any runner.
 *
 * A fixer's stream also gets `skulkr: <text>` lines, which onto ignores and the local runner keeps as the job's `now`:
 * what it says between tool calls, each command it starts, each commit with its subject, and each check's result with
 * the tests that failed.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

/** The prefix of the line printed for each reading of the account's limits. */
export const QUOTA_LINE = 'skulkr: quota ';

/** The subtype of the result a job stopped in overage leaves. */
export const OVERAGE = 'quota_overage';

/**
 * The account's limits as a `rate_limit_event` gives them, a `Reading` (`quota.mjs`), or null for any other event or one
 * that says nothing. Neither `unifiedWindows` nor `isUsingOverage` is documented (seen in Claude Code 2.1.357, 2026-12-23), so
 * what is missing or malformed is left out.
 * @returns {import('./quota.mjs').Reading | null}
 */
export const quotaOf = (event, now) => {
  if (event?.type !== 'rate_limit_event') return null;
  const info = event.rate_limit_info;
  const window = (w) => (Number.isFinite(w?.utilization) && Number.isFinite(w.resetsAt)
    ? { used: Math.round(w.utilization * 10_000) / 100, resetsAt: w.resetsAt * 1000 } : null);
  const fiveHour = window(info?.unifiedWindows?.five_hour);
  const weekly = window(info?.unifiedWindows?.seven_day);
  const overage = typeof info?.isUsingOverage === 'boolean' ? info.isUsingOverage : null;
  if (!fiveHour && !weekly && overage === null) return null;
  return { at: now, ...(fiveHour ? { fiveHour } : {}), ...(weekly ? { weekly } : {}), ...(overage === null ? {} : { overage }) };
};

/** A filter that counts nothing, for a job with no progress of its own: only the result event is kept, verbatim. */
export const createPlain = () => ({
  start: '',
  feed: (line) => {
    try {
      return JSON.parse(line)?.type === 'result' ? { result: line } : {};
    } catch {
      return {};
    }
  },
});

/** Paths the event's assistant message asks the Read tool for. */
const readPaths = (event) => {
  if (event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return [];
  return event.message.content
    .filter((c) => c?.type === 'tool_use' && c.name === 'Read' && typeof c.input?.file_path === 'string')
    .map((c) => c.input.file_path);
};

/** The prefix of the line {@link createFindingsEcho} prints for each finding. */
export const FINDING_LINE = 'skulkr: finding ';

/** The findings a reviewer's log says it has written so far, from its {@link FINDING_LINE}s. */
export const loggedFindings = (log) => (log ?? '').split('\n').flatMap((line) => {
  if (!line.startsWith(FINDING_LINE)) return [];
  try {
    const { claim, where } = JSON.parse(line.slice(FINDING_LINE.length));
    return typeof claim === 'string' && claim ? [{ claim, where: String(where ?? '') }] : [];
  } catch {
    return [];
  }
});

/** A `skulkr:` line's text, prefix gone, as a person reads it: a reviewer's finding by its claim, anything else as it is. */
export const lineTextOf = (text) => {
  if (!text.startsWith('finding {')) return text;
  try {
    return `found: ${JSON.parse(text.slice('finding '.length)).claim}`;
  } catch {
    return text;
  }
};

/** A findings file's `##` sections that cite a `where:`, as `findings.mjs`' `parseFindings` reads them. */
const sectionsOf = (text) => text.split(/^## /m).slice(1).flatMap((section) => {
  const [claim, ...rest] = section.split('\n');
  const where = /^[-*]\s*(?:\*\*)?where(?::\*\*|\*\*:|:)\s*(.+)$/im.exec(rest.join('\n').replace(/<!--[\s\S]*?-->/g, ''))?.[1].trim() ?? '';
  return claim.trim() && where ? [{ claim: claim.trim(), where }] : [];
});

/**
 * Follows a reviewer's findings file through its Write and Edit tool calls, and answers `see(event)`: a
 * {@link FINDING_LINE} for each finding the event's calls gave it that no earlier one did, by claim.
 */
export const createFindingsEcho = () => {
  let text = '';
  const told = new Set();
  const see = (event) => {
    if (event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return [];
    for (const c of event.message.content) {
      if (c?.type !== 'tool_use' || !/(^|\/)findings\.md$/.test(c.input?.file_path ?? '')) continue;
      if (c.name === 'Write' && typeof c.input.content === 'string') text = c.input.content;
      else if (c.name === 'Edit' && typeof c.input.new_string === 'string') {
        const { old_string: from = '', new_string: to, replace_all: all } = c.input;
        text = !from ? text + to : all ? text.split(from).join(to) : text.includes(from) ? text.replace(from, () => to) : text + to;
      }
    }
    return sectionsOf(text).filter((f) => !told.has(f.claim)).map((f) => (told.add(f.claim), `${FINDING_LINE}${JSON.stringify(f)}`));
  };
  return { see };
};

/** A reviewer's `skulkr:` line for each file it reads or searches and each command it runs in the event, its findings file left to the echo;
 *  a preloaded reviewer reads few listed files, so these, not the counter, show it working. */
const lookNotesOf = (event, root) => {
  if (event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return [];
  const rel = (p) => (typeof p === 'string' ? relative(root, resolve(root, p)) || '.' : '');
  return event.message.content.flatMap((c) => {
    if (c?.type !== 'tool_use' || /(^|\/)findings\.md$/.test(c.input?.file_path ?? '')) return [];
    if (c.name === 'Read') return [`skulkr: reads ${rel(c.input?.file_path)}`];
    if (c.name === 'Bash' && typeof c.input?.command === 'string') return [`skulkr: runs ${clip(c.input.command.replace(/\s+/g, ' '), 100)}`];
    if (c.name === 'Grep') return [`skulkr: searches ${clip(c.input?.pattern ?? '', 60)}${c.input?.path ? ` in ${rel(c.input.path)}` : ''}`];
    if (c.name === 'Glob') return [`skulkr: lists ${clip(c.input?.pattern ?? '', 60)}`];
    return [`skulkr: uses ${c.name}`];
  });
};

/**
 * Answers `feed(line)`, which takes one line of the stream and answers `{ progress, result }`: the
 * progress line to print, if the line read a listed file for the first time, with a finding line for each finding
 * the reviewer wrote, a `says:` line for what it says between tool calls and a line for each file it reads or
 * searches, and the line itself when it is the result event. `root` is the tree the listed paths are relative to.
 */
export const createProgress = (files, root = process.cwd()) => {
  const listed = new Set(files);
  const seen = new Set();
  const echo = createFindingsEcho();
  const start = `onto: progress 0/${listed.size}`;
  const feed = (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return {};
    }
    if (event?.type === 'result') return { result: line };
    let progress;
    for (const path of readPaths(event)) {
      const rel = relative(root, resolve(root, path));
      if (!listed.has(rel) || seen.has(rel)) continue;
      seen.add(rel);
      progress = `onto: progress ${seen.size}/${listed.size}`;
    }
    const text = assistantText(event);
    const notes = [...(text.trim() ? [`skulkr: says: ${clip(text, SAYS_CHARS)}`] : []), ...lookNotesOf(event, root)];
    const lines = [...notes, ...echo.see(event), ...(progress ? [progress] : [])];
    return { progress: lines.length ? lines.join('\n') : undefined };
  };
  return { start, feed };
};

const COMMITS = /\bgit\b(?:\s+-c\s+\S+)*\s+commit\b/;

/** The subject a `git commit -m <message>` gives its commit, or '' where it gives none on the command line. */
export const commitSubject = (command) => {
  const m = /\s-[a-zA-Z]*m\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|\$'((?:[^'\\]|\\.)*)'|(\S+))/.exec(command);
  const message = m ? (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/\\n/g, '\n') : '';
  return clip(message.split('\n')[0], 72);
};

/** The defect ids a commit message's `Defect:` trailers name (`Defect: D3, D7`; `Defects:` too), read from the whole
 *  `git commit` command however it quotes the message, or from an mbox's message. A pooled fixer's or guided group's
 *  `Defect: <area> D3` line, whose ids repeat across areas, reads as `<area> D3` (`scourFixPool.mjs`). */
export const trailerDefectsOf = (message) => {
  const text = String(message).replace(/\\n/g, '\n');
  const bare = [...text.matchAll(/\bDefects?:\s*(D\d+(?:\s*,?\s*D\d+)*)/gi)].flatMap((m) => m[1].match(/\bD\d+\b/g) ?? []);
  const qualified = [...text.matchAll(/\bDefect:[ \t]+([\w.-]+)[ \t]+(D\d+)\b/g)].filter(([, a]) => !/^D\d+$/.test(a)).map(([, a, id]) => `${a} ${id}`);
  return [...new Set([...bare, ...qualified])];
};

/** The Bash tool calls the event's assistant message makes: each call's id and command. */
const bashCalls = (event) => {
  if (event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return [];
  return event.message.content
    .filter((c) => c?.type === 'tool_use' && c.name === 'Bash' && typeof c.input?.command === 'string')
    .map((c) => ({ id: c.id, command: c.input.command }));
};

/** The tool results the event carries back: each one's call id and its text. */
const toolResults = (event) => {
  if (event?.type !== 'user' || !Array.isArray(event.message?.content)) return [];
  return event.message.content.filter((c) => c?.type === 'tool_result').map((c) => ({
    id: c.tool_use_id,
    error: c.is_error === true,
    text: typeof c.content === 'string' ? c.content
      : Array.isArray(c.content) ? c.content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('\n') : '',
  }));
};

/** The paths a `git commit -- <paths>` names. */
const committedPaths = (command) => {
  const at = command.search(/\s--\s/);
  return at === -1 ? [] : command.slice(at + 4).split(/\s+/).filter((p) => p && !p.startsWith('-') && !/[;&|]/.test(p));
};

/** Which of the fixer brief's checks a command runs, as a key: a test file, a lint, or the final check. */
const checkOf = (command, p) => {
  const test = p.test?.exec(command);
  if (test) return `test ${test[1]}`;
  const lint = p.lint?.exec(command);
  if (lint) return lint[1] ? `lint ${lint[1]}` : 'lint';
  return p.final?.test(command) ? 'final' : null;
};

/** `text` on one line, cut to `n` characters. */
const clip = (text, n = 80) => {
  const one = String(text).replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

/** The names of the tests a vitest run says failed, the first `n` of them. */
const failedNames = (text, n = 3) => {
  const plain = text.replace(/\x1b\[[0-9;]*m/g, '');
  const named = (re) => [...new Set([...plain.matchAll(re)].map((m) => clip(m[1].replace(/\s+\d+m?s$/, ''), 60)))];
  const fails = named(/^\s*FAIL\s+(.+)$/gm);
  return (fails.length ? fails : named(/^\s*[×✗]\s+(.+)$/gm)).slice(0, n);
};

const compile = (tally) => Object.fromEntries(Object.entries(tally).map(([k, v]) => [k, v ? new RegExp(v) : null]));

/** What a vitest run's summary says it passed and failed: `Tests  1 failed | 22 passed (23)`. */
const testTally = (text) => {
  const line = /^\s*Tests\s+(.*\(\d+\))\s*$/m.exec(text.replace(/\x1b\[[0-9;]*m/g, ''));
  if (!line) return null;
  const count = (word) => Number(new RegExp(`(\\d+) ${word}`).exec(line[1])?.[1] ?? 0);
  return { passed: count('passed'), failed: count('failed') };
};

/**
 * The fixer brief's checks, tallied as they run, in onto's own progress protocol: a test file for each test file its
 * commits touched, a lint for each part they touched, and the final check, told apart by `tally` (the config's
 * `checks.tally`, regex sources). Answers `see(event)`, which answers the lines
 * the event moves: the checks run of those expected and the ones whose latest run failed (`checks`), and the test cases
 * run and failed (`tests`), each test file counted by its latest run, so a fix and a rerun replace a failing one.
 */
export const createCheckTally = (tally) => {
  const p = compile(tally);
  const expected = new Set(p.final ? ['final'] : []);
  const latest = new Map();
  const pending = new Map();
  const files = new Map();
  const see = (event) => {
    const lines = [];
    for (const { id, command } of bashCalls(event)) {
      if (COMMITS.test(command)) {
        for (const path of committedPaths(command)) {
          if (p.testPath?.test(path)) expected.add(`test ${path}`);
          const part = p.lintOf?.exec(path);
          if (part) expected.add(part[1] ? `lint ${part[1]}` : 'lint');
        }
      }
      const check = checkOf(command, p);
      if (check) pending.set(id, check);
    }
    for (const { id, text, error } of toolResults(event)) {
      const check = pending.get(id);
      if (!check) continue;
      pending.delete(id);
      const tally = check.startsWith('test ') ? testTally(text) : null;
      const bad = error || (tally ? tally.failed > 0 : false);
      const names = tally?.failed ? failedNames(text) : [];
      lines.push(`skulkr: ${check}: ${tally ? `${tally.failed ? `${tally.failed} failed of` : 'passed'} ${tally.passed + tally.failed}` : bad ? 'failed' : 'passed'}${names.length ? ` (${names.join('; ')})` : ''}`);
      if (tally) {
        files.set(check, tally);
        const run = [...files.values()].reduce((n, t) => n + t.passed + t.failed, 0);
        const failed = [...files.values()].reduce((n, t) => n + t.failed, 0);
        lines.push(`onto: progress ${run}/${run} tests`, `onto: failed ${failed}/${run} tests`);
      }
      latest.set(check, bad);
      expected.add(check);
      const failing = [...latest.values()].filter(Boolean).length;
      lines.push(`onto: progress ${latest.size}/${expected.size} checks`, `onto: failed ${failing}/${expected.size} checks`);
    }
    return lines;
  };
  return { see };
};

/** A fixer's verdict that it fixed a finding, `fixed <sha>`, which `findings.mjs` counts too. */
export const FIXED_MARK = /\bfixed (?:in )?`?[0-9a-f]{7,}/i;
/** How much of a fixer's own words a `says:` line keeps. */
const SAYS_CHARS = 240;

/** Text that reads as a fixer's report: its closing tally line, or a verdict. */
const isReport = (text) => /^tally: /m.test(text) || hasVerdicts(text);

/** Text that gives verdicts, not only a tally: a woken fixer's closing note can repeat its tally and nothing else. */
const hasVerdicts = (text) => FIXED_MARK.test(text) || /^\W*\[D\d+\]/m.test(text) || /\bnot a defect\b/i.test(text);

/** The text of the event's assistant message. */
const assistantText = (event) => {
  if (event?.type !== 'assistant' || !Array.isArray(event.message?.content)) return '';
  return event.message.content.filter((c) => c?.type === 'text' && typeof c.text === 'string').map((c) => c.text).join('\n');
};

/**
 * As {@link createProgress}, for a fixer: a step for each defect a commit's `Defect:` trailer names for the
 * first time, or each commit where none names any, out of `findings`, the distinct findings it was handed. One commit a finding is the fixer brief's rule; the commits past that are
 * fixups for its own failing checks, so the count holds at the findings rather than raising the total, which
 * read as a full bar while the fixer was still working. Its result keeps the fixer's last report as `report`
 * where its final reply is not one.
 *
 * With `madeSince`, which answers the messages of the commits made since it was last asked (null where git can't
 * say), a commit command is counted when its result comes back, from the commits it made: a fixer that commits
 * through a shell function (`c "subject" "body" D13`, its trailer `Defect: $3`) names no defect in the command's
 * text. Without it, or where it answers null, the command's text is read when the command is sent.
 * @param {number} findings
 * @param {any} [tally]
 * @param {(() => string[] | null) | null} [madeSince]
 */
export const createCommitProgress = (findings, tally = null, madeSince = null) => {
  const { start, count, progressLine } = createCommitCount(findings);
  let report = '';
  const checks = tally ? createCheckTally(tally) : { see: () => [] };
  // Commit commands sent and not yet back, by call id, to count from git when they are.
  const sent = new Map();
  const feed = (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return {};
    }
    // A fixer that starts a background task can be woken after its report by the task's end, and its last reply is
    // then about that; the report it wrote last goes into the result beside it.
    if (event?.type === 'result') return { result: hasVerdicts(String(event.result ?? '')) || !report ? line : JSON.stringify({ ...event, report }) };
    const text = assistantText(event);
    if (hasVerdicts(text)) report = text;
    const lines = checks.see(event);
    const notes = saysNotesOf(text);
    let counted = false;
    for (const { id, command } of bashCalls(event)) {
      if (!COMMITS.test(command)) {
        notes.push(runningNoteOf(command));
        continue;
      }
      // A scour fixer names each commit's defects in a trailer; a round's fixer names none, and its line is as before.
      if (madeSince) sent.set(id, command);
      else counted = count(trailerDefectsOf(command), commitSubject(command), notes) || counted;
    }
    for (const { id } of toolResults(event)) {
      const command = sent.get(id);
      if (command === undefined) continue;
      sent.delete(id);
      const messages = madeSince();
      if (messages === null) counted = count(trailerDefectsOf(command), commitSubject(command), notes) || counted;
      else counted = countMessages(count, messages, notes) || counted;
    }
    if (counted) lines.unshift(progressLine());
    lines.unshift(...notes);
    return lines.length ? { progress: lines.join('\n') } : {};
  };
  return { start, feed };
};

/** A fixer's `skulkr: says:` line for its prose `text`, none for an empty one or its report. */
export const saysNotesOf = (text) => (text.trim() && !isReport(text) ? [`skulkr: says: ${clip(text, SAYS_CHARS)}`] : []);

/** A fixer's `skulkr: running:` line for a command it starts. */
export const runningNoteOf = (command) => `skulkr: running: ${clip(command)}`;

/** Counts each commit message of `messages` with `count` (`createCommitCount`'s), onto `notes`; answers whether any moved it. */
export const countMessages = (count, messages, notes) => {
  let counted = false;
  for (const m of messages) counted = count(trailerDefectsOf(m), clip(m.split('\n')[0], 72), notes) || counted;
  return counted;
};

/**
 * The commit count every agent's fixer progress shares: a step for each defect a commit's `Defect:` trailer names for
 * the first time, or each commit where none names any, out of `findings`. `count(ids, subject, notes)` pushes the
 * commit's `skulkr:` line onto `notes` and answers whether it moved the count; `progressLine()` is the onto line for it.
 * @param {number} findings
 */
export const createCommitCount = (findings) => {
  const total = Math.max(1, findings);
  let made = 0;
  const named = new Set();
  const start = `onto: progress 0/${total}`;
  /** Counts one commit naming `ids`, onto `notes`; answers whether it moved the count. */
  const count = (ids, subject, notes) => {
    const of = ids.length ? ` for ${ids.join(' ')}` : '';
    // Named defects count once each, however many a commit covers; once any commit has named one, a commit naming
    // none is a fixup. A fixer whose commits name none counts each commit, as before.
    const fresh = ids.filter((id) => !named.has(id));
    for (const id of fresh) named.add(id);
    const step = ids.length ? fresh.length : named.size === 0 ? 1 : 0;
    if (step > 0 && made < total) {
      made = Math.min(total, made + step);
      notes.push(`skulkr: commit ${made}/${total}${of}${subject ? `: ${subject}` : ''}`);
      return true;
    }
    notes.push(`skulkr: fixup commit${of}${subject ? `: ${subject}` : ''}`);
    return false;
  };
  return { start, count, progressLine: () => `onto: progress ${made}/${total}` };
};

/** A `madeSince` for {@link createCommitProgress} reading this directory's git: the messages of the commits HEAD gained
 *  since it was last asked, oldest first; null where git can't say, as outside a work tree. */
export const commitsMadeSince = () => {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const head = () => { try { return git('rev-parse', 'HEAD').trim(); } catch { return null; } };
  let last = head();
  return () => {
    const now = head();
    if (!now || !last) return null;
    if (now === last) return [];
    try {
      const out = git('log', '--reverse', '--format=%B%x00', `${last}..${now}`);
      last = now;
      return out.split('\0').map((m) => m.trim()).filter(Boolean);
    } catch { return null; }
  };
};

/** How often `--hold`'s file is read. */
const HOLD_POLL_MS = 5_000;
/** How long the agent has between SIGTERM and SIGKILL. */
const KILL_GRACE_MS = 10_000;

const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** Sends `signal` to `pid`, answering whether it is there to take it. */
const signalTo = (pid, signal) => {
  try {
    process.kill(pid, signal);
    return true;
  } catch {
    return false;
  }
};

/** Ends process `pid`: SIGTERM, then SIGKILL if it is still running after {@link KILL_GRACE_MS}. */
const endProcess = async (pid) => {
  signalTo(pid, 'SIGTERM');
  for (const t0 = Date.now(); Date.now() - t0 < KILL_GRACE_MS; await wait(100)) if (!signalTo(pid, 0)) return;
  signalTo(pid, 'SIGKILL');
};

const main = async (argv) => {
  const valueOf = (flag) => {
    const at = argv.indexOf(flag);
    return at >= 0 ? argv[at + 1] : null;
  };
  const tallyPath = valueOf('--checks');
  const proof = valueOf('--proof');
  const pidPath = valueOf('--pid');
  const holdPath = valueOf('--hold');
  const resultPath = argv.at(-1);
  const { start, feed } = argv[0] === '--plain' ? createPlain()
    : argv[0] === '--commits' ? createCommitProgress(Number(argv[1]), tallyPath ? JSON.parse(readFileSync(tallyPath, 'utf8')) : null, commitsMadeSince())
      : createProgress(readFileSync(argv[0], 'utf8').split('\n').map((s) => s.trim()).filter(Boolean));
  // An empty file, like the redirect of a `--output-format json` run killed before it printed, until a result arrives.
  writeFileSync(resultPath, '');
  if (start) process.stdout.write(`${start}\n`);

  let finished = false;
  let stopping = false;
  /** Stops the agent for overage, whose result this then writes, and exits: a command it left running can hold the stream open. */
  const stop = async () => {
    if (!pidPath || stopping || finished) return;
    let pid = 0;
    try { pid = Number(readFileSync(pidPath, 'utf8').trim()); } catch { /* no pid to stop */ }
    if (!(Number.isInteger(pid) && pid > 1)) return;
    stopping = true;
    process.stdout.write('skulkr: stopped: the account is in usage overage, which is billed\n');
    await endProcess(pid);
    writeFileSync(resultPath, `${JSON.stringify({ type: 'result', subtype: OVERAGE, is_error: true })}\n`);
    process.stdout.write('', () => process.exit(0));
  };
  if (pidPath && holdPath) {
    setInterval(() => {
      try {
        if (JSON.parse(readFileSync(holdPath, 'utf8'))?.overage) void stop();
      } catch { /* no hold, or half of one */ }
    }, HOLD_POLL_MS).unref();
  }

  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (stopping) continue;
    if (line.includes('rate_limit_event')) {
      let quota = null;
      try { quota = quotaOf(JSON.parse(line), Date.now()); } catch { /* not an event */ }
      if (quota) {
        process.stdout.write(`${QUOTA_LINE}${JSON.stringify(quota)}\n`);
        writeFileSync(join(dirname(resultPath), 'quota.json'), `${JSON.stringify(quota)}\n`);
        if (quota.overage) void stop();
      }
    }
    const { progress, result } = feed(line);
    if (progress) process.stdout.write(`${progress}\n`);
    if (proof && /^skulkr: final: passed$/m.test(progress ?? '')) {
      try { writeFileSync(proof, `${execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()}\n`); } catch { rmSync(proof, { force: true }); }
    } else if (proof && /^skulkr: final: failed$/m.test(progress ?? '')) rmSync(proof, { force: true });
    if (result !== undefined && !stopping) {
      writeFileSync(resultPath, `${result}\n`);
      finished = true;
    }
  }
  // The stream has ended, by the stop or on its own: a stop under way still has the result to write.
  if (stopping) await new Promise(() => { setInterval(() => {}, 1000); });
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
