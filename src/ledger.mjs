/**
 * A saturation ledger: one area's occasions at one frozen commit and the distinct defects they found, on disk at
 * `<state>/scour/<area>/ledger.json`, each occasion's raw report beside it under `reviews/`. The ledger is the
 * only state; every statistic is recomputed from it (`saturation.mjs`).
 */
import { existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { JOB_ROLES, configDir } from './account.mjs';
import { LOCAL, accountOf, quotaNodeOf } from './quotaStore.mjs';
import { agentFor } from './agent/index.mjs';
import { gitIn } from './batch.mjs';
import { firstJson, severityOf } from './findings.mjs';
import { partitionAt } from './partition.mjs';
import { readJson, writeJson } from './json.mjs';
import { amendLease, takeLease } from './lease.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { withNoted } from './scourNoted.mjs';
import { mergedTriage, triageFrom, triageOf } from './triageFields.mjs';

/** The directory holding `area`'s ledger. */
export const ledgerDirOf = (cfg, area) => join(scourStateDirOf(cfg), area);

/** `area`'s ledger, its noted defects marked (`withNoted`), or undefined when it has none. */
export const ledgerOf = (cfg, area) => withNoted(cfg, readJson(join(ledgerDirOf(cfg, area), 'ledger.json')));

/** Whether ledger `id` is set aside (`<area>.<commit>`, by a split or a fresh delve): its ledger's area is not its id.
 *  Nothing fixes or delves it again; it stays for pricing, history and landing. */
export const isSetAside = (cfg, id) => { const l = ledgerOf(cfg, id); return Boolean(l && l.area !== id); };

/** An empty ledger for `area` at `commit` over `files`. */
export const emptyLedger = (area, commit, files) => ({ area, commit, files, occasions: [], defects: [] });

/** The full sha a new ledger freezes at: `at`, else `main`'s tip, in the checkout at `root`. */
export const freezeCommitOf = (cfg, root, at) => {
  const ref = at ?? cfg.git.main;
  try {
    return gitIn(root)('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  } catch {
    throw new Error(`no commit ${ref} in ${root}`);
  }
};

/** `area`'s files in the partition at `commit`; throws when no area has that id there. */
export const requireAreaFilesAt = (cfg, root, area, commit) => {
  const found = partitionAt(cfg, root, commit).find((a) => a.id === area);
  if (!found) throw new Error(`no area named ${area} at ${commit.slice(0, 10)}; see ${cfg.partition.path}`);
  return found.files;
};

/**
 * Throws when an existing `ledger` is at another commit than `--at` asks for: its occasions and the new ones would
 * review different code. Starting over takes `--fresh`.
 */
export const requireSameCommit = (ledger, at, commit) => {
  if (ledger && at !== undefined && ledger.commit !== commit) {
    throw new Error(`${ledger.area}'s ledger is at ${ledger.commit.slice(0, 10)}, not ${at}; --fresh sets it aside and starts a new one there`);
  }
};

/** The commit a ledger's passes review: where a spot fix moved it (`reviewAt`, docs/scour.md "Spot fixes"), else the
 *  commit it froze at, which stays its identity in the registry, rulings and fix records. */
export const reviewCommitOf = (ledger) => ledger.reviewAt ?? ledger.commit;

/** Writes `ledger` atomically. */
export const writeLedger = (cfg, ledger) => writeJson(join(ledgerDirOf(cfg, ledger.area), 'ledger.json'), ledger, 1);

/** Deletes `area`'s ledger directory, reviews and job outputs included. Answers whether there was one. */
export const removeLedger = (cfg, area) => {
  const dir = ledgerDirOf(cfg, area);
  const had = existsSync(dir);
  rmSync(dir, { recursive: true, force: true });
  return had;
};

/** The agent a lease's jobs run on, for the card's badge: a fix run's fixers', else the reviewers'. */
const leaseAgentOf = (cfg, does) => {
  if (!Object.hasOwn(JOB_ROLES, does)) return undefined;
  try {
    return agentFor(cfg, JOB_ROLES[does]).name;
  } catch {
    return undefined;
  }
};

/** Puts the account a job of `areas`' starts under on each one's lease this process holds, for its card's badge: the agents
 *  table may name another than when the lease was taken. */
export const showAccount = (cfg, areas, dir) => {
  for (const area of areas) amendLease(join(ledgerDirOf(cfg, area), 'lock'), { configDir: dir });
};

/**
 * Runs `work(ledger)` with `area`'s ledger (undefined when it has none) held by this process alone, letting it go
 * however `work` ends. With `fresh`, an existing ledger is first moved aside to `<area>.<its commit>`, so `work` starts
 * a new one. `about` is recorded on the lease, for whoever asks what the holder is doing.
 */
export const withLedgerHeld = async (cfg, area, { fresh = false, about = {} } = {}, work) => {
  const lock = () => {
    const unlock = takeLease(join(ledgerDirOf(cfg, area), 'lock'), { saturate: area, configDir: quotaNodeOf(cfg) === LOCAL ? accountOf(cfg).configDir : configDir(), agent: leaseAgentOf(cfg, about.does), ...about });
    if (!unlock) throw new Error(`another skulkr scour is working on ${area}`);
    return unlock;
  };
  let release = lock();
  try {
    let ledger = ledgerOf(cfg, area);
    if (ledger && fresh) {
      const aside = ledgerDirOf(cfg, `${area}.${ledger.commit.slice(0, 10)}`);
      release();
      renameSync(ledgerDirOf(cfg, area), existsSync(aside) ? `${aside}-${Date.now()}` : aside);
      release = lock();
      ledger = undefined;
    }
    return await work(ledger);
  } finally {
    release();
  }
};

/** The file an occasion's raw report is kept in, relative to the ledger's directory. */
export const reviewFileOf = (n, source) => `reviews/${String(n).padStart(2, '0')}-${source.replace(/[^\w.-]+/g, '-')}.md`;

/** Keeps `text` as occasion `n`'s raw report. Answers its path relative to the ledger's directory. */
export const keepReview = (cfg, area, n, source, text) => {
  const file = reviewFileOf(n, source);
  const path = join(ledgerDirOf(cfg, area), file);
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
  return file;
};

export { severityOf };

/**
 * The ledger matcher's prompt: its brief, the ledger's defects, then the new report, either as its parsed `findings`
 * numbered from 0 or, for an ingested report, as `raw` text for the matcher to enumerate. The defects in `fixed`
 * (`fixedHereOf`'s: their landed fix is in the code reviewed) are listed apart, never to be sighted: a finding like one
 * is new, its `recurs` naming it.
 * @param {{ findings?: { claim: string, where: string }[], raw?: string }} report
 * @param {Map<string, number>} [fixed]
 */
export const ledgerMatchPrompt = (brief, ledger, report, fixed = new Map()) => {
  const { findings, raw } = report;
  const line = (d) => `${d.id}. ${d.claim}\n   where: ${d.where}`;
  const defects = ledger.defects.filter((d) => !fixed.has(d.id)).map(line).join('\n') || '(empty)';
  const gone = ledger.defects.filter((d) => fixed.has(d.id));
  const fixedPart = gone.length
    ? `\n\n# Fixed in the code reviewed\n\nThese defects' fixes are in the code the report reviewed, so the report cannot have seen them. Never sight one: a finding that reads like one is a new defect, under \`new\` with \`"recurs": "<its id>"\`.\n\n${gone.map(line).join('\n')}`
    : '';
  const body = raw !== undefined
    ? `# The new report, whole\n\nEnumerate its findings yourself and reply with \`findings\` as well.\n\n${raw}`
    : `# The new report's findings\n\n${(findings ?? []).map((f, i) => `${i}. ${f.claim}\n   where: ${f.where}`).join('\n') || '(empty)'}`;
  return `${brief}\n\n# The ledger\n\n${defects}${fixedPart}\n\n${body}\n`;
};

/**
 * The matcher's reply, checked: `{ findings, sightings, new }`, `findings` the report's (`given`, or for an ingest, the
 * reply's own list). Each finding is accounted for once: sighting one or more ledger defects, new, or the `same` as a
 * new one before it in the report (`same`, which folds nothing further in, listed as `{ finding, as }`); every defect
 * id exists. A sighting of a defect in `fixed` (`fixedHereOf`'s) is no sighting: a finding with no other sighting is
 * new, `recurs` naming that defect. Throws on anything else.
 */
export const matchOf = (reply, ledger, given, fixed = new Map()) => {
  const json = firstJson(reply);
  const findings = given ?? json.findings;
  if (!Array.isArray(findings)) throw new Error('the reply lists no `findings`');
  const n = findings.length;
  const ids = new Set(ledger.defects.map((d) => d.id));
  const sightings = Array.isArray(json.sightings) ? json.sightings : [];
  const fresh = Array.isArray(json.new) ? json.new : [];
  const index = (i, what) => {
    if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error(`${what} names finding ${i}, not one of 0–${n - 1}`);
    return i;
  };
  const sighted = new Set();
  // Sightings of a defect fixed in the code reviewed, by finding: none count, and a finding with no other is new.
  const recurring = new Map();
  for (const s of sightings) {
    index(s.finding, 'a sighting');
    if (!ids.has(s.defect)) throw new Error(`a sighting names ${s.defect}, which the ledger does not hold`);
    if (fixed.has(s.defect)) { if (!recurring.has(s.finding)) recurring.set(s.finding, s.defect); continue; }
    sighted.add(s.finding);
  }
  const isNew = new Set();
  for (const f of fresh) {
    index(f.finding, 'a new defect');
    if (typeof f.claim !== 'string' || !f.claim.trim()) throw new Error(`new finding ${f.finding} has no claim`);
    isNew.add(f.finding);
  }
  const recursOf = (f) => (typeof f.recurs === 'string' && ids.has(f.recurs) ? f.recurs : recurring.get(f.finding));
  const turned = [...recurring].filter(([i]) => !sighted.has(i) && !isNew.has(i))
    .map(([i, defect]) => ({ finding: i, claim: String(findings[i]?.claim ?? '').trim(), where: String(findings[i]?.where ?? '').trim(), severity: String(findings[i]?.severity ?? ''), recurs: defect }));
  for (const t of turned) {
    if (!t.claim) throw new Error(`finding ${t.finding} sights fixed ${t.recurs} and has no claim to stand as new`);
    isNew.add(t.finding);
  }
  const same = Array.isArray(json.same) ? json.same : [];
  const repeated = new Set();
  for (const d of same) {
    index(d.finding, 'a repeat');
    if (sighted.has(d.finding) || isNew.has(d.finding) || repeated.has(d.finding)) throw new Error(`finding ${d.finding} is accounted for twice`);
    if (!isNew.has(d.as)) throw new Error(`finding ${d.finding} repeats ${d.as}, which is not a new defect`);
    repeated.add(d.finding);
  }
  const missing = findings.map((_, i) => i).filter((i) => !sighted.has(i) && !isNew.has(i) && !repeated.has(i));
  if (missing.length) throw new Error(`findings ${missing.join(', ')} are not accounted for`);
  return {
    findings: findings.map(findingOf),
    sightings: sightings.filter((s) => !fixed.has(s.defect)).map((s) => ({ finding: s.finding, defect: s.defect })),
    new: [...fresh, ...turned].map((f) => {
      const recurs = recursOf(f);
      return { finding: f.finding, claim: f.claim.trim(), where: String(f.where ?? '').trim(), severity: String(f.severity ?? '').toLowerCase(), ...(recurs ? { recurs } : {}) };
    }),
    same: same.map((d) => ({ finding: d.finding, as: d.as })),
  };
};

/**
 * A report's finding as a match keeps it: claim and where, and the severity and triage fields it gives, from a parsed
 * finding's body or a matcher's JSON.
 */
const findingOf = (f) => {
  const severity = f.body !== undefined ? severityOf(f) : String(f.severity ?? '').toLowerCase();
  return { claim: String(f.claim ?? ''), where: String(f.where ?? ''), ...(severity ? { severity } : {}), ...(f.body !== undefined ? triageOf(f) : triageFrom(f)) };
};

/** Every finding of a report new, for the first occasion of an empty ledger, which needs no matcher. */
export const allNew = (findings) => ({
  findings: findings.map(findingOf),
  sightings: [],
  new: findings.map((f, i) => ({ finding: i, claim: f.claim, where: f.where, severity: severityOf(f) })),
});

const nextId = (defects) => `D${defects.reduce((max, d) => Math.max(max, Number(d.id.slice(1)) || 0), 0) + 1}`;
const add = (list = [], n) => (list.includes(n) ? list : [...list, n]);

/** `ledger` with `occasion` (its `n` the next number) and what `match` says it saw folded in. */
export const withOccasion = (ledger, occasion, match) => {
  const { n, source } = occasion;
  const seenBy = new Map();
  for (const s of match.sightings) seenBy.set(s.defect, [...(seenBy.get(s.defect) ?? []), match.findings[s.finding] ?? {}]);
  const defects = ledger.defects.map((d) => (seenBy.has(d.id)
    ? seenBy.get(d.id).reduce((at, f) => mergedTriage(at, { ...triageFrom(f), severity: f.severity ?? '' }), {
      ...d, firstOccasion: d.firstOccasion ?? n, sightings: add(d.sightings, n), sources: { ...d.sources, [source]: add(d.sources?.[source], n) },
    })
    : d));
  for (const f of match.new) {
    const found = match.findings[f.finding] ?? {};
    const triage = triageFrom(found);
    defects.push({ id: nextId(defects), claim: f.claim, where: f.where, severity: f.severity || found.severity || '', ...triage, ...(f.recurs ? { recurs: f.recurs } : {}), firstOccasion: n, sightings: [n], sources: { [source]: [n] } });
  }
  return { ...ledger, occasions: [...ledger.occasions, { ...occasion, findings: match.findings.length }], defects };
};
