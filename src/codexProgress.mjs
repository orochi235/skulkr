/**
 * A job's `codex exec --json` events on stdin, turned into onto progress on stdout, and the events skulkr reads back
 * (the agent's messages, the turn's end with its usage, any error) written to the result file; command output, which
 * holds whole files, is left out. Runs on the node, from `.skulkr/in`, so it imports nothing outside node itself.
 *
 *   node codexProgress.mjs <files.txt> <result.jsonl>   a reviewer: each listed file a command first names
 *   node codexProgress.mjs --commits <n> [--checks <f>] [--proof <f>] <result.jsonl>
 *       a fixer: each commit it makes, of its n findings, counted as Claude's are (`progress.mjs`, copied beside this);
 *       `--checks` and `--proof` are taken and unused, so the hand-back's verify runs every check
 *   node codexProgress.mjs <result.jsonl>                any other job: no progress
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { commitsMadeSince, countMessages, createCommitCount, runningNoteOf, saysNotesOf } from './progress.mjs';

const KEPT = new Set(['turn.completed', 'turn.failed', 'error']);

/** Whether skulkr reads `event` back: an agent message, or the turn's end or failure. */
const kept = (event) => KEPT.has(event?.type) || (event?.type === 'item.completed' && event.item?.type === 'agent_message');

/**
 * Answers `feed(line)`, which takes one event line and answers `{ progress, keep }`: the progress line to print, if a
 * command named a listed file for the first time, and whether the line goes to the result file.
 */
export const createCodexProgress = (files) => {
  const listed = [...new Set(files)];
  const seen = new Set();
  const start = `onto: progress 0/${listed.length}`;
  const feed = (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return { keep: false };
    }
    let progress;
    const command = event?.item?.type === 'command_execution' ? String(event.item.command ?? '') : '';
    for (const path of command ? listed : []) {
      if (seen.has(path) || !command.includes(path)) continue;
      seen.add(path);
      progress = `onto: progress ${seen.size}/${listed.length}`;
    }
    return { progress, keep: kept(event) };
  };
  return { start, feed };
};

/**
 * As {@link createCodexProgress}, for a fixer: a `skulkr:` line for what it says and each command it starts, and, as
 * each command ends, a step for each commit it made (`createCommitCount`). `madeSince` answers the messages of the
 * commits made since it was last asked (`commitsMadeSince`'s), null where git cannot say.
 * @param {number} findings @param {() => string[] | null} madeSince
 */
export const createCodexCommitProgress = (findings, madeSince) => {
  const { start, count, progressLine } = createCommitCount(findings);
  const feed = (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return { keep: false };
    }
    const item = event?.item;
    const notes = [];
    let counted = false;
    if (event?.type === 'item.completed' && item?.type === 'agent_message') notes.push(...saysNotesOf(String(item.text ?? '')));
    if (event?.type === 'item.started' && item?.type === 'command_execution') notes.push(runningNoteOf(String(item.command ?? '')));
    if (event?.type === 'item.completed' && item?.type === 'command_execution') counted = countMessages(count, madeSince() ?? [], notes);
    const progress = [...notes, ...(counted ? [progressLine()] : [])].join('\n');
    return { progress: progress || undefined, keep: kept(event) };
  };
  return { start, feed };
};

/** The filter `argv` asks for: a fixer's, a reviewer's, or one that only keeps events; and its result path. */
const filterFor = (argv) => {
  const resultPath = argv.at(-1);
  if (argv[0] === '--commits') return { resultPath, ...createCodexCommitProgress(Number(argv[1]), commitsMadeSince()) };
  if (argv.length < 2) return { resultPath, start: '', feed: (line) => ({ keep: kept(parsed(line)) }) };
  return { resultPath, ...createCodexProgress(readFileSync(argv[0], 'utf8').split('\n').filter(Boolean)) };
};

/** `line` as JSON, or null. */
const parsed = (line) => {
  try { return JSON.parse(line); } catch { return null; }
};

const main = async (argv) => {
  const { start, feed, resultPath } = filterFor(argv);
  if (start) process.stdout.write(`${start}\n`);
  const keptLines = [];
  for await (const line of createInterface({ input: process.stdin })) {
    const { progress, keep } = feed(line);
    if (progress) process.stdout.write(`${progress}\n`);
    if (keep) keptLines.push(line);
  }
  writeFileSync(resultPath, keptLines.length ? `${keptLines.join('\n')}\n` : '');
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
