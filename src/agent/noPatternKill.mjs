#!/usr/bin/env node
/**
 * The Bash hook every Claude job runs under (`claude.mjs`): refuses killing processes by name or pattern. It is copied
 * alone into a job's tree, so it imports nothing of skulkr's.
 *
 * A job shares its machine with everything else its user runs. macOS's `pkill` stops reading options at the first
 * pattern, so `pkill -f "vitest run" -u 501 -n` also kills whatever has `-u`, `501` or `-n` in its command line.
 */
import { readFileSync } from 'node:fs';

const NAMED = new Set(['pkill', 'killall']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'eval']);
/** Words that run the command after them, with their options and any duration or assignment between. */
const RUNS_NEXT = /^(?:(?:sudo|nohup|time|exec|command|env|nice|timeout|gtimeout|xargs|if|then|elif|else|do|while|until|!|\{)(?:\s+(?:-\S+|\d+[smh]?))*\s+|[A-Za-z_]\w*=\S*\s+)+/;
const LOOKS_UP = /\b(?:pgrep|pidof|lsof|ps)\b/;

const wordOf = (s) => (s.split(/\s+/)[0] ?? '').replace(/^\\/, '').replace(/^.*\//, '');

/** Whether `command`, or a script it hands to a shell, kills by name, by pattern, or by a process lookup's output. */
export const killsByPattern = (command) => {
  // A heredoc's body is data (a file, a commit message), unless a shell reads it.
  const text = command.replace(/^(.*)<<-?\s*(['"]?)(\w+)\2([^\n]*)\n([\s\S]*?)\n\s*\3[ \t]*(?=\n|$)/gm, (_, before, _q, _tag, after, body) =>
    (SHELLS.has(wordOf(before.trim())) ? `${before}${after}\n${body}` : `${before}${after}`));
  for (const m of text.matchAll(/\b(?:(?:ba|z)?sh\s+(?:-\w+\s+)*-\w*c|eval)\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")/g)) {
    if (killsByPattern(m[1] ?? m[2].replace(/\\(.)/g, '$1'))) return true;
  }
  // Quoted text is an argument, but double quotes still run their `$(…)`.
  const code = text.replace(/'[^']*'/g, "''").replace(/"((?:[^"\\]|\\.)*)"/g, (_, s) => `"${(s.match(/\$\([^)]*\)|`[^`]*`/g) ?? []).join(' ')}"`);
  const parts = code.split(/&&|\|\||[;\n|&()`]/).map((s) => s.trim());
  const run = parts.map((s) => s.replace(RUNS_NEXT, ''));
  if (run.some((s) => NAMED.has(wordOf(s)))) return true;
  const kills = run.some((s) => wordOf(s) === 'kill');
  if (!kills) return false;
  if (run.some((s) => /^kill\b.*\s-1\s*$/.test(s) && !/^kill\s+-1\s*$/.test(s))) return true;
  if (/\b(?:pgrep|pidof)\b/.test(code)) return true;
  // `kill $(lsof -ti :3000)`, `ps … | grep vite | xargs kill`; `ps -p 12 && kill 12` stands.
  return [...code.matchAll(/\bkill\b[^;\n|&]*(?:\$\(|`)([^)`]*)/g)].some((m) => LOOKS_UP.test(m[1]))
    || code.split(/&&|\|\||[;\n]/).some((s) => /\|\s*xargs\b[^|]*\bkill\b/.test(s) && LOOKS_UP.test(s))
    || /\bfor\s+\w+\s+in\s+(?:\$\(|`)[^)`]*\b(?:lsof|ps)\b/.test(code)
    || /\b\w+="?(?:\$\(|`)[^)`]*\b(?:lsof|ps)\b/.test(code);
};

const REFUSAL = 'Refused: this kills processes by name, pattern, or lookup, which takes down the user\'s own processes and other '
  + 'jobs on this machine. Kill only a process you started, by the PID you saved when you started it (`cmd & pid=$!`, then '
  + '`kill "$pid"`). Leave anything else running, and do not rephrase this command to get past the check.';

const main = () => {
  let command;
  try {
    command = JSON.parse(readFileSync(0, 'utf8')).tool_input.command;
    if (typeof command !== 'string') throw new Error('no command');
  } catch (error) {
    process.stderr.write(`skulkr's kill guard could not read the call, so it is refused: ${error.message}\n`);
    process.exit(2);
  }
  if (!killsByPattern(command)) return;
  process.stderr.write(`${REFUSAL}\n`);
  process.exit(2);
};

if (process.argv[2] === '--hook') main();
