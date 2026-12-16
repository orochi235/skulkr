/**
 * What kind of bug each defect in the registry is, by a fixed taxonomy: a cheap model reads each defect's claim, its
 * triage's cause and scenario, and names one category. Categories are kept per tenant in the state directory
 * (`categories.json`, by registry id), not committed: they are a reading of the registry, made again at will. A change
 * of the taxonomy bumps `TAXONOMY_VERSION`, and `skulkr categorize` reads every defect again.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JOB_OUT } from './config.mjs';
import { agentFor } from './agent/index.mjs';
import { readRegistry } from './registry.mjs';

/** The categories, each with what it covers, in the order the dashboard lists them; `other` last. */
export const CATEGORIES = [
  ['lifecycle', 'setup and teardown: disposal, listener, subscription, timer or resource leaks, init order, use after dispose'],
  ['stale-state', 'derived, cached or duplicated state left out of step with its source; a field one path updates and another forgets'],
  ['reentrancy', 'callbacks or notifications re-entering, mutation during iteration, the order events or updates are delivered in'],
  ['async', 'races between async operations, promises, cancellation, debouncing and timing'],
  ['edge-input', 'inputs at their edges: empty, zero, NaN, negative, out of range, duplicates, off-by-one, unusual but valid values'],
  ['error-handling', 'throws, partial failure, rollback, swallowed or misreported errors, a failure that leaves state half-written'],
  ['contract', 'behavior that breaks what its API, types, name or docs promise: wrong result, wrong semantics, misleading signature'],
  ['numeric', 'arithmetic: precision, rounding, units, coordinate and geometry math, overflow'],
  ['performance', 'needless work, poor complexity, unbounded growth, work on a hot path'],
  ['ui', 'rendering, layout, styling, accessibility, focus, keyboard and pointer handling'],
  ['persistence', 'serialization, parsing, schemas and migrations, storage, round trips'],
  ['tooling', 'build, test, lint, scripts and configuration rather than shipped behavior'],
  ['other', 'none of the above'],
];
export const TAXONOMY_VERSION = 1;
const NAMES = new Set(CATEGORIES.map(([c]) => c));

/** Where a tenant's categories are kept. */
export const categoriesFileOf = (cfg) => join(cfg.state, 'categories.json');

/** A tenant's kept categories, `{ version, byId: { <registry id>: category } }`; empty where none are kept or they
 *  were made under another taxonomy. */
export const readCategories = (cfg) => {
  const path = categoriesFileOf(cfg);
  if (!existsSync(path)) return { version: TAXONOMY_VERSION, byId: {} };
  const got = JSON.parse(readFileSync(path, 'utf8'));
  return got.version === TAXONOMY_VERSION ? got : { version: TAXONOMY_VERSION, byId: {} };
};

const writeCategories = (cfg, kept) => {
  mkdirSync(cfg.state, { recursive: true });
  writeFileSync(categoriesFileOf(cfg), `${JSON.stringify(kept)}\n`);
};

const clip = (text, n) => (text && text.length > n ? `${text.slice(0, n)}…` : text ?? '');

/** The prompt that asks for `entries`' categories (registry entries). */
export const categoryPrompt = (entries) => [
  'Classify each software defect below into exactly one category, by the kind of bug it is.',
  '',
  'Categories:',
  ...CATEGORIES.map(([c, what]) => `- ${c}: ${what}`),
  '',
  'Defects, one a line, as `id | claim | cause | scenario`:',
  ...entries.map((e) => [e.id, clip(e.claim, 240), clip(e.triage?.cause, 200), clip(e.triage?.scenario, 300)].map((s) => String(s).replace(/\s+/g, ' ')).join(' | ')),
  '',
  'Answer with one JSON object and nothing else, mapping each id to its category: {"d-…": "lifecycle", …}. Every id above, once.',
].join('\n');

/** `reply`'s categories for `ids`: those it names with a known category; throws on a reply with no JSON object. */
export const categoriesOf = (reply, ids) => {
  const m = /\{[\s\S]*\}/.exec(reply);
  if (!m) throw new Error('no JSON object in the reply');
  const got = JSON.parse(m[0]);
  return Object.fromEntries(ids.filter((id) => NAMES.has(got[id])).map((id) => [id, got[id]]));
};

/** Runs the `match` role's agent (a cheap model with no tools) on `prompt`, in a scratch directory; `{ reply, costUsd }`. */
const ask = (cfg, prompt) => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-categorize-'));
  try {
    mkdirSync(join(dir, JOB_OUT), { recursive: true });
    writeFileSync(join(dir, 'prompt.md'), prompt);
    const agent = agentFor(cfg, 'match');
    spawnSync('bash', ['-c', agent.line(cfg, 'match', { promptFile: 'prompt.md', budgetUsd: 1, stdin: true })], { cwd: dir, stdio: 'ignore' });
    const raw = existsSync(join(dir, JOB_OUT, agent.resultFile)) ? readFileSync(join(dir, JOB_OUT, agent.resultFile), 'utf8') : '';
    const { reply, record } = agent.resultOf(raw, { cfg, role: 'match' });
    return { reply, costUsd: record?.costUsd ?? 0 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * `skulkr categorize`: names the category of every registry defect under `root` that has none kept, `batch` at a time,
 * `limit` at most (all by default), keeping each batch's answer as it comes so a stopped run loses nothing. With `dry`,
 * says what it would classify and spends nothing. Answers `{ classified, left, costUsd }`.
 */
export const categorize = (cfg, root, { batch = 60, limit = Infinity, dry = false, say = () => {} } = {}) => {
  const kept = readCategories(cfg);
  const todo = readRegistry(cfg, root).filter((e) => !kept.byId[e.id]);
  const take = todo.slice(0, limit);
  say(`categorize: ${todo.length} of the registry's defects have no category; ${dry ? 'would classify' : 'classifying'} ${take.length}`);
  if (dry) return { classified: 0, left: todo.length, costUsd: 0 };
  let costUsd = 0;
  let classified = 0;
  for (let i = 0; i < take.length; i += batch) {
    const part = take.slice(i, i + batch);
    const ids = part.map((e) => e.id);
    try {
      const run = ask(cfg, categoryPrompt(part));
      costUsd += run.costUsd;
      const got = categoriesOf(run.reply, ids);
      Object.assign(kept.byId, got);
      writeCategories(cfg, kept);
      classified += Object.keys(got).length;
      say(`categorize: ${classified}/${take.length}, $${costUsd.toFixed(2)}`);
    } catch (error) {
      say(`categorize: a batch of ${part.length} failed (${error.message}); its defects stay uncategorized`);
    }
  }
  return { classified, left: todo.length - classified, costUsd };
};

/**
 * `skulkr categorize --json`: the taxonomy and, by registry id, each defect's category (null where none is kept yet)
 * with its triage's `cause`, `scenario` and `size`, for the dashboard's Dredge page; `uncategorized`, how many have none.
 */
export const categoryListOf = (cfg, root) => {
  const kept = readCategories(cfg).byId;
  const byId = {};
  let uncategorized = 0;
  for (const e of readRegistry(cfg, root)) {
    const category = kept[e.id] ?? null;
    if (!category) uncategorized++;
    byId[e.id] = { category, cause: e.triage?.cause ?? null, scenario: e.triage?.scenario ?? null, size: e.triage?.size ?? null };
  }
  return { version: TAXONOMY_VERSION, taxonomy: CATEGORIES.map(([id, what]) => ({ id, what })), byId, uncategorized };
};
