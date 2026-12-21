/**
 * `skulkr scour symptoms`: the queued defects nobody has yet checked for a cause above the one their record names
 * (docs/scour.md "Symptoms"). A reviewer records one defect at a time, so several that one wrong design makes each come
 * with a local cause, and a fixer handed them patches each. Whoever rules on questions reads these too: a symptom gets a
 * `fix` ruling whose `why` names the cause to fix, which the fixer is handed as its direction, and the rest are marked
 * read. Kept in `<state>/scour/symptoms-read.json` as `{ "<area>@<ledger commit>": [ids] }`.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { ledgerOf } from './ledger.mjs';
import { registeredIn, registryLinesOf } from './saturationList.mjs';
import { fixQueueOf } from './scourFixQueue.mjs';
import { fixRunsIn, openTestFor } from './scourFixStatus.mjs';
import { scourStateDirOf } from './scourPaths.mjs';
import { rulingsOn, rulingsUnder } from './scourRulings.mjs';
import { recurredIn } from './scourFixPlan.mjs';

const readsFileOf = (cfg) => join(scourStateDirOf(cfg), 'symptoms-read.json');
const keyOf = (ledger) => `${ledger.area}@${ledger.commit}`;

const readsOf = (cfg) => {
  const path = readsFileOf(cfg);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
};

/** Each of `areas` (the fix queue's unless given) holding open defects with no ruling on them and no read mark, as
 *  `{ ledger, defects }`. */
export const unreadSymptomsIn = (cfg, root, areas = fixQueueOf(cfg), { runs = undefined, rulings = undefined } = {}) => {
  const ledgers = areas.map((id) => ledgerOf(cfg, id)).filter(Boolean);
  if (ledgers.length === 0) return [];
  runs ??= fixRunsIn(cfg);
  rulings ??= rulingsUnder(cfg, root);
  const registered = registeredIn(cfg, root);
  const reads = readsOf(cfg);
  return ledgers.map((ledger) => {
    const open = openTestFor(ledger, runs, registryLinesOf(ledger, registered), rulings);
    const ruled = rulingsOn(ledger, rulings);
    const read = new Set(reads[keyOf(ledger)] ?? []);
    return { ledger, defects: ledger.defects.filter((d) => open(d) && !ruled[d.id] && !read.has(d.id)) };
  }).filter((a) => a.defects.length > 0);
};

/** `unreadSymptomsIn`'s areas as terminal lines, each defect with what a reader judges its cause by. */
export const symptomLines = (unread) => (unread.length === 0 ? ['no defect is unread for symptoms'] : unread.flatMap(({ ledger, defects }) => [
  ledger.area,
  ...defects.flatMap((d) => [
    `  ${d.id}  ${d.claim}`,
    `      where: ${d.where}`,
    ...(d.cause ? [`      cause: ${d.cause}`] : []),
    ...(d.scenario ? [`      scenario: ${d.scenario}`] : []),
    ...recurredIn(ledger, d).map((r) => `      recurs: [${r.id}] ${r.claim}`),
  ]),
]));

/** Marks `ids` of `ledger` read, or with none given every defect unread on it now. Answers the ids marked. */
export const markSymptomsRead = (cfg, root, ledger, ids, say) => {
  const known = new Set(ledger.defects.map((d) => d.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length) throw new Error(`${ledger.area} has no defect ${unknown.join(', ')}`);
  const marked = ids.length ? ids : (unreadSymptomsIn(cfg, root, [ledger.area])[0]?.defects ?? []).map((d) => d.id);
  const reads = readsOf(cfg);
  const key = keyOf(ledger);
  const path = readsFileOf(cfg);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify({ ...reads, [key]: [...new Set([...(reads[key] ?? []), ...marked])] }, null, 1)}\n`);
  say(`${ledger.area}: ${marked.length} marked read`);
  return marked;
};

/** `skulkr scour symptoms [<area> [[<ids…>] --read]]`. @param {any} cfg @param {string} root @param {string[]} words @param {{ read?: boolean }} args @param {(line: string) => void} say */
export const symptomsCommand = (cfg, root, words, args, say) => {
  const [area, ...ids] = words;
  if (!area) {
    if (args.read) throw new Error('scour symptoms --read takes an area');
    const unread = unreadSymptomsIn(cfg, root);
    for (const line of symptomLines(unread)) say(line);
    if (unread.length) say(TRIAGE_POINTER);
    return undefined;
  }
  const ledger = ledgerOf(cfg, area);
  if (!ledger) throw new Error(`${area} has no scour ledger`);
  if (args.read) return markSymptomsRead(cfg, root, ledger, ids, say);
  if (ids.length) throw new Error('scour symptoms takes ids only with --read');
  for (const line of symptomLines(unreadSymptomsIn(cfg, root, [area]))) say(line);
  return undefined;
};

/** What a listing of work for triage ends with. */
export const TRIAGE_POINTER = 'the triage stage rules and reads these unattended: `skulkr scour triage ls`, `skulkr scour triage run <area>…`';

/** The line `scour rule` ends with while queued defects are unread, else null. */
export const unreadSymptomsLine = (unread) => {
  const n = unread.reduce((sum, a) => sum + a.defects.length, 0);
  return n === 0 ? null : `${n} queued defect${n === 1 ? '' : 's'} in ${unread.length} area${unread.length === 1 ? '' : 's'} not read for symptoms: \`skulkr scour symptoms\``;
};
