/**
 * Rulings on scour defects: a person's (or an agent's) answer to a fix run's `question` or a design-sized defect, kept
 * in the project's record as `<record.dir>/scour/rulings.jsonl`, one line per ruling, the last line on a defect
 * standing. `fix` sends it back to a fixer, `dismiss` closes it as no defect, `filed` takes it out of the pipeline to
 * where it is tracked (`in`), `fixed` closes it as fixed outside a fix run (`in`, the commit that fixed it). `skulkr
 * scour rule` writes them and commits the file; the Scour page and the fix plan read them. A fix run that starts after
 * a ruling outranks it.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { gitIn } from './batch.mjs';
import { currentIdFor, formerIdsIn } from './scourIds.mjs';
import { carriedLinksOf } from './scourCarried.mjs';

export const RULINGS = ['fix', 'dismiss', 'filed', 'fixed'];

/** The rulings file, relative to the project's root. */
export const rulingsFileOf = (cfg) => `${cfg.record.dir}/scour/rulings.jsonl`;

/** Every ruling under `root`, oldest first, each on the id its area has now; none without a root or a file. */
export const rulingsUnder = (cfg, root) => {
  const path = root ? join(root, rulingsFileOf(cfg)) : null;
  if (!path || !existsSync(path)) return [];
  const former = formerIdsIn(cfg, root);
  return readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
    .map((r) => (Object.hasOwn(former, r.area) ? { ...r, area: currentIdFor(former, r.area) } : r));
};

const isOn = (r, area, commit) => r.area === area && (!r.commit || !commit || r.commit === commit);

/** The standing ruling on each of `ledger`'s defects, by id: the last of `rulings` on its area and frozen commit; for a
 *  defect carried from another ledger (`carried`, by a split or a carry) with none of its own, the last on the defect it
 *  was there, or where it was before that (`carriedLinksOf`), under its id here. */
export const rulingsOn = (ledger, rulings) => {
  const out = /** @type {Record<string, any>} */ ({});
  for (const r of rulings) if (isOn(r, ledger.area, ledger.commit)) out[r.id] = r;
  const carried = (ledger.defects ?? []).filter((d) => d.carried?.area && !out[d.id]);
  if (!carried.length) return out;
  const from = new Set(carried.flatMap((d) => carriedLinksOf(d).map((c) => c.area)));
  const theirs = rulings.filter((r) => from.has(r.area));
  for (const d of carried) {
    for (const c of carriedLinksOf(d)) {
      const r = theirs.findLast((x) => x.id === c.id && isOn(x, c.area, c.commit));
      if (!r) continue;
      out[d.id] = { ...r, id: d.id };
      break;
    }
  }
  return out;
};

/** The ids `rulings` (`rulingsOn`'s) send back to fix, each to its ruling's `why`: a design-sized one among them is
 *  fixed, not asked (`fixPlanFor`'s `cleared`). */
export const clearedIn = (rulings) => new Map(Object.values(rulings).filter((r) => r.ruling === 'fix').map((r) => [r.id, r.why ?? '']));

/** `ids` with each cause's (`F252`) replaced by its symptoms' under `ruled` (`rulingsOn`'s), each once; one no cause
 *  there has stays, for the caller to refuse. */
export const withSymptoms = (ids, ruled) => {
  const causes = new Map([...causesIn(ruled).values()].map((c) => [c.id, c.ids]));
  return [...new Set(ids.flatMap((id) => causes.get(id) ?? [id]))];
};

/** What a fix plan takes of `rulings` (`rulingsOn`'s): `clearedIn`'s ids and `causesIn`'s causes. */
export const clearedAndCausesIn = (rulings) => ({ cleared: clearedIn(rulings), causes: causesIn(rulings) });

/** The ids `rulings` (`rulingsOn`'s) take out of the fix plan: dismissed, filed or fixed. */
export const ruledOutIn = (rulings) => new Set(Object.values(rulings).filter((r) => r.ruling !== 'fix').map((r) => r.id));

/**
 * The causes among `ruled` (`rulingsOn`'s), by each symptom's id: a `fix` ruling over several defects makes them one fix,
 * `{ id, ids, why }`, its `ids` in number order and `why` the ruling's direction. Its id is its lowest symptom's number,
 * D252 and D255 making F252, so it needs no record of its own and a ruling made before causes had ids has one too.
 * @param {Record<string, any>} ruled @returns {Map<string, { id: string, ids: string[], why: string }>}
 */
export const causesIn = (ruled) => {
  const groups = Map.groupBy(Object.values(ruled).filter((r) => r.ruling === 'fix'), (r) => `${r.date}\n${r.why}`);
  return new Map([...groups.values()].filter((g) => g.length > 1).flatMap((g) => {
    const ids = g.map((r) => r.id).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    const cause = { id: `F${ids[0].slice(1)}`, ids, why: g[0].why ?? '' };
    return ids.map((id) => [id, cause]);
  }));
};

/** A ruling as a shelf status: `fix` reads as `to fix` (waiting for a fixer), or `symptom` where it named several
 *  (`cause`, `causesIn`'s) as one cause's, `dismiss` as a verified `not a defect`,
 *  `filed` as `filed`, `fixed` as a verified `fixed`; `verdict` the fix run's it overrides. */
export const rulingStatusOf = (r, was, cause = null) => ({
  status: r.ruling === 'fix' ? (cause ? 'symptom' : 'to fix') : r.ruling === 'dismiss' ? 'not a defect' : r.ruling,
  run: was?.run ?? null,
  branch: was?.branch ?? null,
  verdict: was?.status ?? null,
  ...(r.ruling === 'dismiss' || r.ruling === 'fixed' ? { verified: true } : {}),
  ...(cause ? { cause: { id: cause.id, ids: cause.ids } } : {}),
  why: r.in ? `${r.why} (${r.ruling === 'fixed' ? 'fixed' : 'filed'} in ${r.in})` : r.why,
  ruled: { ruling: r.ruling, date: r.date, ...(r.in ? { in: r.in } : {}) },
});

/** `statuses` (`fixStatusesFor`'s) with each of `ruled` (`rulingsOn`'s) as its status (`rulingStatusOf`), but where its
 *  batch is out, it moved, or the run that gave its verdict started after the ruling (`startedOf`, a run number's start). */
export const withRulings = (statuses, ruled, startedOf) => {
  const out = { ...statuses };
  const causes = causesIn(ruled);
  for (const r of Object.values(ruled)) {
    const was = out[r.id];
    if (was?.status === 'fixing' || was?.status === 'moved' || (was?.run != null && (startedOf(was.run) ?? '') > r.date)) continue;
    out[r.id] = rulingStatusOf(r, was, causes.get(r.id));
  }
  return out;
};

/**
 * What on `ledger` awaits a ruling, from its `shelf` (`fixShelfOf`'s, rulings applied): each fix run's `question`, and
 * each design-sized defect triage set aside to ask with no ruling yet, as lines: id, why it waits, claim, where, and the
 * fixer's reason.
 */
export const heldLinesOf = (ledger, shelf) => {
  const held = heldIn(ledger, shelf);
  return held.length ? held : [`${ledger.area}: nothing awaits a ruling`];
};

/** Each defect of `ledger` awaiting a ruling, from its `shelf`, as `{ defect, why, fixer }`: `why` a fix run's
 *  `question` or `design-sized`, `fixer` the fixer's reason where it gave one. */
export const heldIdsIn = (ledger, shelf) => ledger.defects.flatMap((d) => {
  const at = shelf?.statuses[d.id];
  const why = at?.status === 'question' ? `question (fix run ${at.run})` : shelf?.ask.includes(d.id) && !at?.ruled ? 'design-sized' : null;
  return why ? [{ defect: d, why, fixer: at?.why ?? null }] : [];
});

/** `heldLinesOf`'s lines, none when nothing awaits a ruling. */
export const heldIn = (ledger, shelf) => heldIdsIn(ledger, shelf).flatMap(({ defect: d, why, fixer }) =>
  [`${d.id}  ${why}: ${d.claim}`, `    where: ${d.where}`, ...(fixer ? [`    fixer: ${fixer}`] : [])]);

/**
 * `skulkr scour rule <area> <ids…> fix|dismiss|filed|fixed --why "…" [--in <where>]`: appends a ruling per id to `root`'s
 * rulings file and commits that file alone on the branch `root` has out. Answers the rulings.
 */
export const ruleDefects = (cfg, root, ledger, ids, ruling, { why, where }, say) =>
  ruleGroups(cfg, root, ledger, [{ ids, ruling, why, in: where }], say, `rule ${ruling} on scour ${ledger.area} ${ids.join(' ')}`);

/** The full sha of `rev` (`git`, `gitIn`'s or any `(...args) => stdout`) where it is a commit `cfg.git.main` holds, else
 *  null: what triage takes as a `fixed` ruling's commit. A person's `fixed --in` stays free text ("weasel <sha>", a spec's
 *  path), as 217 of weasel's 467 and 10 of windease's 283 `fixed` rulings name it (2026-12-21). */
export const mainCommitOf = (cfg, git, rev) => {
  try {
    const sha = git('rev-parse', '--verify', '--quiet', `${rev}^{commit}`).trim();
    git('merge-base', '--is-ancestor', sha, cfg.git.main);
    return sha;
  } catch { return null; }
};

/**
 * Appends a ruling per id of each of `groups` (`{ ids, ruling, why, in }`) to `root`'s rulings file and commits that file
 * alone, once, with `message`; every group is checked before anything is written. A commit that meets another git's
 * lock is tried again after each of `lockRetryMs` (`gitIn`'s); one that still fails takes the lines back out of the
 * file before it throws, so no ruling stands uncommitted. Answers the rulings.
 * @param {any} cfg @param {string} root @param {any} ledger @param {{ ids: string[], ruling: string, why: string, in?: string }[]} groups
 *  @param {(line: string) => void} say @param {string} [message] @param {{ lockRetryMs?: number[] }} [opts] */
export const ruleGroups = (cfg, root, ledger, groups, say, message = `rule on scour ${ledger.area} ${groups.flatMap((g) => g.ids).join(' ')}`, { lockRetryMs = undefined } = {}) => {
  const known = new Set(ledger.defects.map((d) => d.id));
  for (const { ids, ruling, why, in: where } of groups) {
    if (!RULINGS.includes(ruling)) throw new Error(`a ruling is one of ${RULINGS.join(', ')}, not ${ruling}`);
    if (!why || !String(why).trim()) throw new Error('a ruling needs --why "<the reason>"');
    if (ruling === 'filed' && !where) throw new Error('a filed ruling needs --in "<where it is tracked>"');
    if (ruling === 'fixed' && !where) throw new Error('a fixed ruling needs --in "<the commit that fixed it>"');
    const unknown = ids.filter((id) => !known.has(id));
    if (unknown.length) throw new Error(`${ledger.area} has no defect ${unknown.join(', ')}`);
  }
  const date = new Date().toISOString();
  const rulings = groups.flatMap(({ ids, ruling, why, in: where }) => ids.map((id) => ({ area: ledger.area, commit: ledger.commit, id, ruling, why: String(why).trim(), ...(where ? { in: where } : {}), date })));
  const file = rulingsFileOf(cfg);
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  const was = existsSync(path) ? readFileSync(path, 'utf8') : null;
  appendFileSync(path, rulings.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const git = gitIn(root, lockRetryMs ? { retryMs: lockRetryMs } : {});
  try {
    git('add', '--', file);
    git('commit', '--quiet', '--only', '-m', message, '--', file);
  } catch (e) {
    if (was === null) rmSync(path, { force: true });
    else writeFileSync(path, was);
    try { git('reset', '--quiet', '--', file); } catch { /* the index is locked, or the file was never staged */ }
    throw e;
  }
  const sha = git('rev-parse', '--short=10', 'HEAD').trim();
  const said = groups.map((g) => `${g.ids.join(' ')} ruled ${g.ruling}`).join('; ');
  say(`${ledger.area}: ${said}; committed ${file} at ${sha} on ${git('branch', '--show-current').trim() || 'a detached HEAD'}`);
  return rulings;
};
