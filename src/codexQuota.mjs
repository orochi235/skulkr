/**
 * The ChatGPT account Codex is signed in to, for `skulkr quota` (README "Quota"): its limits as Codex's own app server
 * gives them, which runs no model and costs nothing. Shown only: Codex's work is never held.
 *
 * @typedef {import('./quota.mjs').Reading} Reading
 */
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { mergeReadings, readingFrom } from './quota.mjs';
import { quotaDir } from './quotaStore.mjs';

/** How long an answer, or a failure to get one, stands before Codex is asked again: the dashboard lists every 30 seconds. */
export const ASK_EVERY_MS = 2 * 60_000;
/** How long Codex has to answer. */
const ANSWER_MS = 5_000;

const pathIn = () => join(/** @type {string} */ (quotaDir()), 'codex.json');

const HOUR_MINS = 60;
const DAY_MINS = 24 * HOUR_MINS;

/** The reading in the app server's `account/rateLimits/read` answer. A plan has either window or both, in either place, so
 *  each is told by its length.
 *  @returns {Reading | null} */
export const readingOfCodex = (result, at) => {
  const windows = [result?.rateLimits?.primary, result?.rateLimits?.secondary].filter(Boolean);
  const within = (from, to) => {
    const w = windows.find(({ windowDurationMins: mins }) => mins >= from && mins <= to);
    return w && { used: w.usedPercent, resetsAt: w.resetsAt * 1000 };
  };
  return readingFrom({ at, fiveHour: within(4 * HOUR_MINS, 6 * HOUR_MINS), weekly: within(6 * DAY_MINS, 8 * DAY_MINS) });
};

/** Asks `command`'s app server for the account's limits: its answer, or null where Codex is missing, signed out, or slow.
 *  @param {{ command?: string, args?: string[], waitMs?: number }} [how] @returns {Promise<any>} */
export const askCodex = ({ command = 'codex', args = ['app-server'], waitMs = ANSWER_MS } = {}) => new Promise((settle) => {
  // Run from home, so no project's Codex settings are read.
  const server = spawn(command, args, { cwd: homedir(), stdio: ['pipe', 'pipe', 'ignore'] });
  const end = (result) => {
    clearTimeout(timer);
    server.kill();
    settle(result);
  };
  const timer = setTimeout(() => end(null), waitMs);
  const send = (message) => server.stdin.write(`${JSON.stringify(message)}\n`);
  server.on('error', () => end(null));
  server.on('exit', () => end(null));
  server.stdin.on('error', () => end(null));
  let rest = '';
  server.stdout.setEncoding('utf8');
  server.stdout.on('data', (chunk) => {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop() ?? '';
    for (const line of lines) {
      let message;
      try { message = JSON.parse(line); } catch { continue; }
      if (message.id === 1) {
        if (message.error) return end(null);
        send({ method: 'initialized' });
        send({ id: 2, method: 'account/rateLimits/read' });
      } else if (message.id === 2) return end(message.result ?? null);
    }
  });
  send({ id: 1, method: 'initialize', params: { clientInfo: { name: 'skulkr', title: 'skulkr', version: '1' } } });
});

/** Asks Codex again where it was last asked over `ASK_EVERY_MS` ago, keeping the last reading where it does not answer. */
export const refreshCodex = async ({ now = Date.now(), ask = askCodex } = {}) => {
  if (!quotaDir()) return;
  const was = readJson(pathIn());
  if (now - (was?.askedAt ?? -Infinity) < ASK_EVERY_MS) return;
  const reading = readingOfCodex(await ask(), now) ?? readingFrom(was?.reading);
  writeJson(pathIn(), { askedAt: now, ...(reading ? { reading } : {}) });
};

/** What Codex last said of its account at `now`, a window past its reset left out. @returns {Reading | null} */
export const codexReading = (now) => {
  const reading = quotaDir() && mergeReadings(readingFrom(readJson(pathIn())?.reading), null, now);
  return reading && (reading.fiveHour || reading.weekly) ? reading : null;
};
