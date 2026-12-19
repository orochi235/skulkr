/** `skulkr causes` (README "Recurring causes"): its arguments, what it prints, and the to-dos it files. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitIn } from './batch.mjs';
import { causeListOf, readCauses, readForCauses, unreadOf, withCauses } from './defectCauses.mjs';
import { readRegistry } from './registry.mjs';
import { holds } from './scourCycles.mjs';

const HEADING = '## Recurring causes, from skulkr';
/** How many example defects a to-do names; `skulkr causes <cause>` lists them all. */
const EXAMPLES = 8;

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A cause's to-do: one structural fix, with what it would end. */
export const todoOf = (c) => {
  const ids = [...c.defects].sort((a, b) => Number(b.status === 'open') - Number(a.status === 'open')).slice(0, EXAMPLES).map((e) => e.id);
  return [
    `- **[scour] ${c.name}** (\`${c.id}\`): ${count(c.defects.length, 'defect')} in ${count(c.areas.length, 'area')}, ${c.open} open. ${c.what}`,
    `  Proposed change: ${c.change} A model named this cause and its defects, so check both in the code first.`,
    `  Defects: ${ids.join(', ')}; all of them: \`skulkr causes ${c.id}\`. Closes with the change landed and recorded by`,
    `  \`skulkr causes --done ${c.id} --in <sha>\`.`,
  ].join('\n');
};

/** `text` with `todos` under the causes heading, made at its end where it has none. */
export const withTodos = (text, todos) => {
  const block = todos.join('\n');
  const at = text.split('\n').indexOf(HEADING);
  if (at < 0) return `${text.trimEnd()}\n\n${HEADING}\n\n${block}\n`;
  const lines = text.split('\n');
  const rest = lines.slice(at + 1).join('\n').trimStart();
  return `${lines.slice(0, at + 1).join('\n')}\n\n${block}\n${rest.startsWith('#') ? '\n' : ''}${rest}`;
};

const stateOf = (c) => {
  if (c.done) return c.back.length ? `CAME BACK: ${count(c.back.length, 'defect')} since ${c.done.sha.slice(0, 10)}` : `fixed ${c.done.date}`;
  return c.filed ? `filed ${c.filed}` : 'not filed';
};

const valueOf = (rest, flag) => {
  const at = rest.indexOf(flag);
  if (at < 0) return undefined;
  const value = rest[at + 1];
  if (!value || value.startsWith('--')) throw new Error(`${flag} takes a value`);
  return value;
};

export const causesCommand = (cfg, root, rest, { print = console.log, ask = undefined, today = new Date().toISOString().slice(0, 10) } = {}) => {
  const has = (flag) => rest.includes(flag);
  const git = gitIn(root);
  const entries = readRegistry(cfg, root);
  const seen = new Map();
  /** Whether the code at `commit` holds `sha`, asked of git once each. */
  const holdsAt = (commit, sha) => {
    const key = `${commit} ${sha}`;
    if (!seen.has(key)) seen.set(key, holds(git, commit, sha));
    return seen.get(key);
  };
  const list = (kept = readCauses(cfg)) => causeListOf(cfg, entries, kept, holdsAt);
  const doneId = valueOf(rest, '--done');
  const inSha = valueOf(rest, '--in');
  const limit = has('--limit') ? Number(valueOf(rest, '--limit')) : Infinity;
  if (has('--limit') && !(Number.isInteger(limit) && limit > 0)) throw new Error('--limit takes a whole number above 0');
  const named = rest.filter((a, i) => !a.startsWith('--') && !['--done', '--in', '--limit'].includes(rest[i - 1]));
  if (named.length > 1) throw new Error(`one cause at a time, not ${named.join(' ')}`);
  if (Boolean(doneId) !== Boolean(inSha)) throw new Error('--done <cause> and --in <sha> go together');
  if (!has('--read') && (has('--limit') || has('--again'))) throw new Error('--limit and --again go with --read');
  if ([has('--read'), has('--file'), Boolean(doneId), named.length > 0].filter(Boolean).length > 1) throw new Error('--read, --file, --done and a cause are each a command of their own');
  if (has('--dry') && !has('--read') && !has('--file')) throw new Error('--dry goes with --read or --file');

  if (has('--read')) {
    const got = readForCauses(cfg, root, { limit, again: has('--again'), dry: has('--dry'), say: print, ...(ask ? { ask } : {}) });
    if (!has('--dry')) print(`causes: ${got.read} read, ${got.left} left, $${got.costUsd.toFixed(2)}; ${list().filter((c) => c.recurs).length} recur`);
    return got.failed ? 1 : 0;
  }
  if (doneId) {
    const sha = git('rev-parse', '--verify', `${inSha}^{commit}`);
    withCauses(cfg, (kept, keep) => {
      if (!Object.hasOwn(kept.causes, doneId)) throw new Error(`no cause ${doneId}: \`skulkr causes\` lists them`);
      kept.causes[doneId].done = { sha, date: today };
      keep();
    });
    print(`${doneId}: its structural fix is ${sha.slice(0, 10)}; a defect found on code that holds it counts as coming back`);
    return 0;
  }
  if (has('--file')) {
    const path = join(root, cfg.causes.todo);
    const toFile = (kept) => list(kept).filter((c) => c.recurs && !c.filed && !c.done);
    if (has('--dry')) {
      print(toFile(readCauses(cfg)).map(todoOf).join('\n') || 'nothing new to file');
      return 0;
    }
    if (!existsSync(path)) throw new Error(`no to-do file at ${path}: set \`causes.todo\``);
    withCauses(cfg, (kept, keep) => {
      const todo = toFile(kept);
      if (!todo.length) return print('nothing new to file');
      writeFileSync(path, withTodos(readFileSync(path, 'utf8'), todo.map(todoOf)));
      for (const c of todo) kept.causes[c.id].filed = today;
      keep();
      return print(`filed ${count(todo.length, 'cause')} in ${path}, uncommitted: ${todo.map((c) => c.id).join(', ')}`);
    });
    return 0;
  }
  const all = list();
  if (named.length) {
    const c = all.find((x) => x.id === named[0]);
    if (!c) throw new Error(`no cause ${named[0]}: \`skulkr causes\` lists them`);
    if (has('--json')) print(JSON.stringify(c));
    else {
      print(`${c.name} (${c.id}), ${stateOf(c)}\n${c.what}\nChange: ${c.change}\n`);
      for (const e of c.defects) print(`${e.id}  ${e.status.padEnd(8)}  ${e.area}  ${e.claim}`);
    }
    return 0;
  }
  const unread = unreadOf(entries, readCauses(cfg)).length;
  if (has('--json')) {
    print(JSON.stringify({ unread, causes: all.map((c) => ({ ...c, defects: c.defects.map((e) => e.id), back: c.back.map((e) => e.id) })) }));
    return 0;
  }
  const recurring = all.filter((c) => c.recurs);
  if (recurring.length) print('defects  areas  open  cause');
  for (const c of recurring) print(`${String(c.defects.length).padStart(7)}  ${String(c.areas.length).padStart(5)}  ${String(c.open).padStart(4)}  ${c.id}: ${c.name} (${stateOf(c)})`);
  print(`${count(recurring.length, 'recurring cause')}, ${all.length - recurring.length} under ${cfg.causes.min} defects or ${cfg.causes.areas} areas; ${count(unread, 'defect')} not read yet${unread ? ' (`--read`)' : ''}`);
  return 0;
};
