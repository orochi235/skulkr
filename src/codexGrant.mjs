/**
 * `skulkr grant`: the Codex permissions a session driving skulkr on a project needs, written into Codex's own config
 * (`$CODEX_HOME/config.toml`, else `~/.codex/config.toml`), so it works without stopping to ask (README "Codex
 * permissions"). `skulkr init` and `skulkr tenants add` grant them too.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { churnCacheOf } from './churn.mjs';
import { fleetDir } from './fleet.mjs';

/** Codex's config file. */
export const codexConfigPath = (env = process.env) => join(env.CODEX_HOME ?? join(homedir(), '.codex'), 'config.toml');

/** The profile written when Codex's default is none of the user's own. */
const OWN_PROFILE = 'skulkr';

/**
 * What the project `name`, whose main checkout is `root` and whose state is `state`, needs: the checkout trusted, and
 * write access to it, its Git metadata (the sandbox keeps `.git` read-only even in the workspace), the tenant's state,
 * its gate queue (kept outside that state, and a landing waits in it), its churn cache, and the homes skulkr's own jobs
 * write: onto's, Codex's, Claude's, and skulkr's registry.
 */
export const codexGrantsFor = ({ name, root, state }, home = homedir()) => {
  let common = join(root, '.git');
  try {
    common = execFileSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' }).trim();
  } catch { /* not a checkout yet: its .git */ }
  const write = [root, common, state, fleetDir(name), dirname(churnCacheOf(name)), join(home, '.config', 'onto'), join(home, '.codex'), join(home, '.config', 'anthropic'), join(home, '.config', 'skulkr')];
  return { trust: root, write: [...new Set(write)] };
};

const HEADER = /^\s*\[([^[\]]+)\]\s*(#.*)?$/;
const tableOf = (line) => HEADER.exec(line)?.[1].trim().replace(/\s*\.\s*/g, '.') ?? null;
const keyText = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k));
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** `lines` with `key = value` set in `table` (null for the top level), the table appended when there is none. */
const setKey = (lines, table, key, value) => {
  const k = keyText(key);
  const start = table === null ? 0 : lines.findIndex((l) => tableOf(l) === table);
  if (start < 0) {
    const out = [...lines];
    while (out.length && out.at(-1).trim() === '') out.pop();
    return [...out, ...(out.length ? [''] : []), `[${table}]`, `${k} = ${value}`, ''];
  }
  const from = table === null ? 0 : start + 1;
  let end = lines.findIndex((l, i) => i >= from && tableOf(l) !== null);
  if (end < 0) end = lines.length;
  const at = lines.findIndex((l, i) => i >= from && i < end && new RegExp(`^\\s*${escape(k)}\\s*=`).test(l));
  if (at >= 0) return lines[at].replace(/\s*#.*$/, '').split('=').slice(1).join('=').trim() === value ? lines : lines.with(at, `${k} = ${value}`);
  let last = end - 1;
  while (last >= from && lines[last].trim() === '') last--;
  return lines.toSpliced(last + 1, 0, `${k} = ${value}`);
};

/** The top-level string `key` in `lines`, if set. */
const topString = (lines, key) => {
  for (const l of lines) {
    if (tableOf(l) !== null) return undefined;
    const m = new RegExp(`^\\s*${key}\\s*=\\s*"([^"]*)"`).exec(l);
    if (m) return m[1];
  }
  return undefined;
};

/**
 * Codex config text `text` granting `grants` (`codexGrantsFor`) in its default permission profile: `trust` trusted
 * under `projects`, each of `write` written as `"<path>" = "write"` in the profile's `filesystem` table, and its
 * network on. Where the default is unset or one of Codex's own (`:workspace`), a `skulkr` profile extending it becomes
 * the default. Everything else in `text` is left as it was; granting twice changes nothing.
 */
export const withCodexGrants = (text, { trust, write }) => {
  let lines = text.split('\n');
  let profile = topString(lines, 'default_permissions');
  if (profile === undefined || profile.startsWith(':')) {
    lines = setKey(lines, `permissions.${OWN_PROFILE}`, 'extends', JSON.stringify(profile ?? ':workspace'));
    lines = setKey(lines, null, 'default_permissions', JSON.stringify(OWN_PROFILE));
    profile = OWN_PROFILE;
  }
  lines = setKey(lines, `projects.${JSON.stringify(trust)}`, 'trust_level', '"trusted"');
  lines = setKey(lines, `permissions.${profile}.network`, 'enabled', 'true');
  for (const path of write) lines = setKey(lines, `permissions.${profile}.filesystem`, path, '"write"');
  return lines.join('\n');
};

/**
 * Grants `grants` in the Codex config at `path`, writing it only when that changes it. Where chezmoi manages the file
 * (not as a template), its source is brought in line, since Codex writes the file itself and the source would
 * otherwise undo this on the next apply. Answers `{ path, changed, chezmoi }`.
 */
export const grantCodex = (grants, path = codexConfigPath()) => {
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const after = withCodexGrants(before, grants);
  if (after === before) return { path, changed: false, chezmoi: false };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, after);
  let chezmoi = false;
  try {
    const source = execFileSync('chezmoi', ['source-path', path], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    if (source && !source.endsWith('.tmpl')) {
      execFileSync('chezmoi', ['add', path], { stdio: 'ignore' });
      chezmoi = true;
    }
  } catch { /* no chezmoi, or it does not manage the file */ }
  return { path, changed: true, chezmoi };
};

/** What `grantCodex` did, as one line. */
export const grantLine = ({ path, changed, chezmoi }, name) => (changed
  ? `granted ${name}'s Codex permissions in ${path}${chezmoi ? ' (and its chezmoi source)' : ''}`
  : `${name}'s Codex permissions were already granted in ${path}`);
