/**
 * What keeps making a project's defects: the structure in its code behind many of them, over every area (README
 * "Recurring causes"). A fixer sees one area and one batch, so it cannot know its bug is the fiftieth of a kind. A model
 * reads each registry defect once, putting it under a known cause or naming a new one; what it answers is kept per tenant
 * in the state directory (`causes.json`), not committed, since it can be read again at will.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { askModel, defectLine, jsonIn } from './askModel.mjs';
import { takeLease } from './lease.mjs';
import { readRegistry } from './registry.mjs';
import { ledgerMatchConfigOf } from './saturateJobs.mjs';

/** How many defects of one batch a new cause must explain to be kept: fewer is a guess. */
export const NEW_CAUSE_MIN = 3;
/** What the registry says is no defect, or is another one's. */
const NOT_COUNTED = new Set(['dismissed', 'duplicate']);
const ID = /^[a-z][a-z0-9-]{2,48}$/;

/**
 * What a tenant has kept: `causes`, each `{ name, what, change, filed?, done?: { sha, date } }` by id, and `read`, the
 * cause each read defect was put under by registry id, or null for none.
 * @typedef {{ name: string, what: string, change: string, filed?: string, done?: { sha: string, date: string } }} Cause
 * @typedef {{ causes: Record<string, Cause>, read: Record<string, string | null> }} Kept
 */
export const causesFileOf = (cfg) => join(cfg.state, 'causes.json');

/** @returns {Kept} */
export const readCauses = (cfg) => {
  const path = causesFileOf(cfg);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { causes: {}, read: {} };
};

const writeCauses = (cfg, kept) => {
  mkdirSync(cfg.state, { recursive: true });
  const path = causesFileOf(cfg);
  writeFileSync(`${path}.new`, `${JSON.stringify(kept)}\n`);
  renameSync(`${path}.new`, path);
};

/** Runs `change` on what is kept and writes it, refusing while another `causes` command holds it. */
export const withCauses = (cfg, change) => {
  const release = takeLease(join(cfg.state, 'causes.lock'), { what: 'causes' });
  if (!release) throw new Error('another `skulkr causes` is reading or writing the causes: wait for it');
  try {
    const kept = readCauses(cfg);
    return change(kept, () => writeCauses(cfg, kept));
  } finally {
    release();
  }
};

export const countedIn = (entries) => entries.filter((e) => !NOT_COUNTED.has(e.status));

/** The counted defects not read yet, in id order: ids are hashes, so every batch mixes the areas. */
export const unreadOf = (entries, kept, { again = false } = {}) =>
  countedIn(entries).filter((e) => !Object.hasOwn(kept.read, e.id) || (again && kept.read[e.id] === null)).sort((a, b) => (a.id < b.id ? -1 : 1));

export const causePrompt = (entries, causes) => [
  'Each line below is a defect found in one codebase, from many parts of it. Nearly all were fixed one at a time. Find what',
  'keeps making them: the structure in the code that lets a whole run of them happen, and that one change could end.',
  '',
  'A cause is specific to this codebase and names the structure: "a pin stores an index that must agree with the child',
  'order", "each control works out for itself when an edit has ended". It is not a kind of bug ("stale state", "missing',
  'null check"), not a feature or file ("drag and drop bugs"), and not somebody\'s carelessness.',
  '',
  'Known causes, as `id: what it is`:',
  ...(Object.keys(causes).length ? Object.entries(causes).map(([id, c]) => `- ${id}: ${c.what}`) : ['(none yet)']),
  '',
  'Defects, one a line, as `id | claim | cause | scenario`:',
  ...entries.map(defectLine),
  '',
  'Put a defect under a known cause only where that structure made it and the change that ends the cause would have',
  `prevented it. Name a new cause only where at least ${NEW_CAUSE_MIN} defects below share it and no known cause covers it. Leave out`,
  'every defect that fits none: most will not fit, and a wrong one is worse than a missing one.',
  '',
  'Answer with one JSON object and nothing else:',
  '{"new": {"<id, lowercase words joined by hyphens>": {"name": "<a few plain words>", "what": "<the structure, one sentence>",',
  '"change": "<the one change that would end it, one sentence>"}}, "defects": {"<defect id>": "<cause id>"}}',
].join('\n');

/**
 * `reply` read against the batch's `ids` and the known `causes`: `{ causes, read }`, the new causes worth keeping and
 * every id's cause, null where it has none. A cause the reply never defined, and a new one under `NEW_CAUSE_MIN`
 * defects, put nothing under them. Throws on a reply that is not an answer, so its batch stays unread.
 */
export const causesFrom = (reply, ids, causes) => {
  const got = jsonIn(reply);
  if (!got.defects || typeof got.defects !== 'object') throw new Error('no `defects` in the reply');
  const asked = new Set(ids);
  const members = Map.groupBy(Object.entries(got.defects).filter(([id]) => asked.has(id)), ([, cause]) => cause);
  const text = (v) => typeof v === 'string' && v.trim() !== '';
  const fresh = Object.fromEntries(Object.entries(got.new ?? {})
    .filter(([id, c]) => ID.test(id) && !Object.hasOwn(causes, id) && text(c?.name) && text(c?.what) && text(c?.change)
      && (members.get(id)?.length ?? 0) >= NEW_CAUSE_MIN)
    .map(([id, { name, what, change }]) => [id, { name, what, change }]));
  const known = (id) => Object.hasOwn(causes, id) || Object.hasOwn(fresh, id);
  const causeOf = (id) => (Object.hasOwn(got.defects, id) && known(got.defects[id]) ? got.defects[id] : null);
  return { causes: fresh, read: Object.fromEntries(ids.map((id) => [id, causeOf(id)])) };
};

/**
 * Reads the registry's unread defects under `root`, `batch` at a time and `limit` at most, keeping each batch's answer as
 * it comes so a stopped run loses nothing. With `again`, also the ones no cause fit, against the causes known now. With
 * `dry`, says what it would read and spends nothing. Answers `{ read, left, failed, costUsd }`, `failed` in batches.
 */
export const readForCauses = (cfg, root, { batch = 200, limit = Infinity, again = false, dry = false, say = () => {}, ask = askModel } = {}) => {
  const entries = readRegistry(cfg, root);
  if (dry) {
    const left = unreadOf(entries, readCauses(cfg), { again }).length;
    say(`causes: would read ${Math.min(left, limit)} of ${left} defects, in ${Math.ceil(Math.min(left, limit) / batch)} batches`);
    return { read: 0, left, failed: 0, costUsd: 0 };
  }
  return withCauses(cfg, (kept, keep) => {
    const todo = unreadOf(entries, kept, { again });
    const take = todo.slice(0, limit);
    const model = ledgerMatchConfigOf(cfg);
    let [read, failed, costUsd] = [0, 0, 0];
    for (let i = 0; i < take.length; i += batch) {
      const part = take.slice(i, i + batch);
      try {
        const run = ask(model, causePrompt(part, kept.causes), { budgetUsd: cfg.budget.ledgerMatch });
        costUsd += run.costUsd;
        const got = causesFrom(run.reply, part.map((e) => e.id), kept.causes);
        Object.assign(kept.causes, got.causes);
        Object.assign(kept.read, got.read);
        keep();
        read += part.length;
        say(`causes: ${read}/${take.length} read, ${Object.keys(kept.causes).length} causes, $${costUsd.toFixed(2)}`);
      } catch (error) {
        failed += 1;
        say(`causes: a batch of ${part.length} failed (${error.message}); its defects stay unread`);
      }
    }
    return { read, left: todo.length - read, failed, costUsd };
  });
};

/**
 * Every kept cause with its defects, most first: `{ id, …cause, defects, areas, open, recurs, back }`. `recurs` where it
 * made `cfg.causes.min` defects in `cfg.causes.areas` areas. `back`, for one whose structural fix is recorded, is the
 * defects found on code that already held the fix (`holds(commit, sha)`): it came back.
 */
export const causeListOf = (cfg, entries, kept, holds) => {
  const byCause = Map.groupBy(countedIn(entries).filter((e) => kept.read[e.id]), (e) => kept.read[e.id]);
  return Object.entries(kept.causes).map(([id, cause]) => {
    const defects = byCause.get(id) ?? [];
    const areas = [...new Set(defects.map((e) => e.area))].sort();
    const back = cause.done ? defects.filter((e) => e.first?.commit && holds(e.first.commit, cause.done.sha)) : [];
    return {
      id, ...cause, defects, areas, back,
      open: defects.filter((e) => e.status === 'open').length,
      recurs: defects.length >= cfg.causes.min && areas.length >= cfg.causes.areas,
    };
  }).sort((a, b) => b.defects.length - a.defects.length || (a.id < b.id ? -1 : 1));
};
