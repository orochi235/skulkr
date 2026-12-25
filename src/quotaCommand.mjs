/**
 * `skulkr quota` (README "Quota"): each account's limits and what is held near one, for every project on this machine,
 * or clears a hold or sets the percentages work is held at. It needs no project.
 *
 *   skulkr quota [--json]
 *   skulkr quota resume <account> [--json]
 *   skulkr quota limit <account> [--5h N] [--week N] [--json]
 *   skulkr quota holds <account> on|off [--json]
 */
import { agentTable } from './agentTable.mjs';
import { codexReading, refreshCodex } from './codexQuota.mjs';
import { clockOf } from './quotaGate.mjs';
import { LOCAL, clearHold, holdsOff, knownAccounts, quotaDir, readAccount, setHolds, setLimits } from './quotaStore.mjs';

export const QUOTA_USAGE = 'usage: skulkr quota [--json] | resume <account> [--json] | limit <account> [--5h <percent>] [--week <percent>] [--json] | holds <account> on|off [--json]';

/** Each flag `quota limit` takes, by the window it sets. */
const LIMIT_FLAGS = { '--5h': 'fiveHour', '--week': 'weekly' };

/** Whether any stage of the machine's agents table runs on Codex. */
const usesCodex = () => Object.values(agentTable()).some((row) => (row.sources ?? [row]).some((s) => s.harness === 'codex'));

const windowOf = (w) => (w ? { used: w.used, resetsAt: w.resetsAt } : null);

/** The listing `--json` prints: every known Claude account, then `GPT`, the ChatGPT account Codex last read, or unknown where
 *  the agents table uses Codex and it has not. */
const listOf = (now) => {
  if (!quotaDir()) return { accounts: [] };
  const accounts = knownAccounts(now).map((account) => {
    const { reading, limits, holds } = readAccount(account, now);
    return {
      label: account.label, node: account.node, at: reading?.at ?? null,
      fiveHour: windowOf(reading?.fiveHour), weekly: windowOf(reading?.weekly), overage: reading?.overage ?? null, limits, holds, holdsOff: holdsOff(account),
    };
  });
  const codex = codexReading(now);
  const gpt = { label: 'GPT', node: LOCAL, at: codex?.at ?? null, fiveHour: windowOf(codex?.fiveHour), weekly: windowOf(codex?.weekly), overage: null, limits: null, holds: [], holdsOff: false };
  return { accounts: codex || usesCodex() ? [...accounts, gpt] : accounts };
};

const percent = (w) => (w ? `${Math.floor(w.used)}%` : '–');

/** An account's cells: its label, each window with its hold, its overage, and how to clear what a person must. */
const cellsOf = ({ label, at, fiveHour, weekly, holds, holdsOff: off }) => {
  if (at === null && !holds.length) return [label, 'unknown'];
  const held = (kind) => holds.find((h) => h.kind === kind);
  const five = held('fiveHour');
  return [
    label,
    `5h ${percent(fiveHour)}${five ? `  held, resumes ${clockOf(five.until)}` : ''}`,
    `week ${percent(weekly)}${held('weekly') ? '  held' : ''}`,
    held('overage') ? 'in overage, held' : '',
    held('weekly') || held('overage') ? `clear with \`skulkr quota resume ${label}\`` : off ? 'never held' : '',
  ];
};

const say = (out, { accounts }) => {
  if (!quotaDir()) return out('quota is off (SKULKR_QUOTA=off)');
  if (!accounts.length) return out('no account has reported its limits yet');
  const rows = accounts.map(cellsOf);
  const widths = [0, 1, 2, 3, 4].map((i) => Math.max(...rows.map((r) => r[i]?.length ?? 0)));
  for (const r of rows) out(r.map((c, i) => (widths[i] ? `${i ? (i === 1 ? '  ' : '   ') : ''}${c.padEnd(widths[i])}` : '')).join('').trimEnd());
  return undefined;
};

/** The known account labeled `label`, in any case. */
const accountNamed = (label, now) => {
  if (!quotaDir()) throw new Error('quota is off (SKULKR_QUOTA=off)');
  const all = knownAccounts(now);
  const found = all.find((a) => a.label.toLowerCase() === label.toLowerCase());
  if (!found) throw new Error(`no account ${label}; ${all.length ? `there is ${all.map((a) => a.label).join(', ')}` : 'none has reported its limits yet'}`);
  return found;
};

const resume = (account, now) => {
  const cleared = clearHold(account, now);
  if (cleared.length) {
    const next = cleared.includes('overage') ? '; one job starts, and its reading decides the rest' : '';
    return `${account.label}: ${cleared.join(' and ')} ${cleared.length > 1 ? 'holds' : 'hold'} cleared${next}`;
  }
  const [hold] = readAccount(account, now).holds;
  return `${account.label}: ${hold?.until ? `held by its 5-hour limit alone, which ends by itself at ${clockOf(hold.until)}` : 'nothing is held'}`;
};

/** `quotaCommand` with Codex's reading brought up to date first. @param {string[]} args */
export const quotaCommandFresh = async (args) => {
  await refreshCodex();
  quotaCommand(args);
};

/** `skulkr quota …` with `args` after the command. @param {string[]} args @param {(line: string) => void} [out] */
export const quotaCommand = (args, out = (l) => console.log(l), { now = Date.now() } = {}) => {
  const words = [];
  const limits = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') continue;
    if (Object.hasOwn(LIMIT_FLAGS, a)) {
      if (args[i + 1] === undefined) throw new Error(`${a} takes a value\n${QUOTA_USAGE}`);
      const value = args[++i];
      limits[LIMIT_FLAGS[a]] = value.trim() ? Number(value) : NaN;
    } else if (a.startsWith('--')) throw new Error(`unknown flag ${a}\n${QUOTA_USAGE}`);
    else words.push(a);
  }
  const [verb = 'ls', ...rest] = words;
  // A fleet node's account has a space in its label (`PW @studio`), and its hold line names it unquoted.
  const turned = verb === 'holds' ? rest.pop() : null;
  const label = rest.join(' ');
  const setsLimits = Object.keys(limits).length > 0;
  if (!(verb === 'ls' ? !label && !setsLimits : label && (verb === 'limit' ? setsLimits : !setsLimits && (verb === 'resume' || (verb === 'holds' && ['on', 'off'].includes(turned ?? '')))))) throw new Error(QUOTA_USAGE);
  let done = null;
  if (verb !== 'ls') {
    const account = accountNamed(label, now);
    if (verb === 'resume') done = resume(account, now);
    else if (verb === 'holds') {
      setHolds(account, turned === 'on');
      done = `${account.label}: ${turned === 'on' ? 'held near its limits again' : 'never held, nor stopped in overage'}`;
    }
    else {
      setLimits(account, limits);
      const at = readAccount(account, now).limits;
      done = `${account.label}: held at ${at.fiveHour}% of its 5-hour limit and ${at.weekly}% of its weekly one`;
    }
  }
  if (args.includes('--json')) out(JSON.stringify(listOf(now)));
  else if (done) out(done);
  else say(out, listOf(now));
};
