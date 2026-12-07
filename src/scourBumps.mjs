/**
 * Bumps: areas put at the head of the delve queue or the fix queue by hand (`skulkr scour bump`, the Scour page's
 * buttons), newest bump first, kept in `<state>/scour/bumps.json` as `{ delve: [ids], fix: [ids], spot: [ids], kept:
 * { delve: [ids], fix: [ids] } }`, `spot` marking the delve bumps a landed spot fix made, whose delve the fix drain
 * resumes, and `kept` the bumps a drag made only to keep rows above the one it moved, which the page draws unmarked. docs/scour.md,
 * "Bumps", is its documentation.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scourStateDirOf } from './scourPaths.mjs';

const fileOf = (cfg) => join(scourStateDirOf(cfg), 'bumps.json');

const ids = (x) => (Array.isArray(x) ? x.filter((id) => typeof id === 'string') : []);

/** The bumped ids of each queue, newest first; empty when the file is missing or garbled. */
export const bumpsOf = (cfg) => {
  try {
    const raw = JSON.parse(readFileSync(fileOf(cfg), 'utf8'));
    const delve = ids(raw?.delve);
    const fix = ids(raw?.fix);
    return { delve, fix, spot: ids(raw?.spot).filter((id) => delve.includes(id)), kept: { delve: ids(raw?.kept?.delve).filter((id) => delve.includes(id)), fix: ids(raw?.kept?.fix).filter((id) => fix.includes(id)) } };
  } catch { return { delve: [], fix: [], spot: [], kept: { delve: [], fix: [] } }; }
};

const writeBumps = (cfg, bumps) => {
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const tmp = `${fileOf(cfg)}.${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(bumps)}\n`);
  renameSync(tmp, fileOf(cfg));
};

/** The bump list with `bumped` moved to its head, in the order given, or taken out of it when `clear`. */
export const withBumped = (list, bumped, clear = false) => (clear ? list.filter((id) => !bumped.includes(id)) : [...new Set([...bumped, ...list])]);

/** Bumps `bumped` in queue `which` ('delve' or 'fix'), or clears their bumps; answers the queue's bump list after.
 *  `spot` marks a delve bump as a landed spot fix's, for the fix drain to resume; any other bump of the area unmarks it.
 *  `keep` names those of `bumped` bumped only to hold their place above the rest, which stay unmarked unless already
 *  bumped by hand; a bump of an area not in `keep` marks it. */
export const bump = (cfg, which, bumped, clear = false, { spot = false, keep = /** @type {string[]} */ ([]) } = {}) => {
  const bumps = bumpsOf(cfg);
  const marked = which !== 'delve' ? bumps.spot : spot && !clear ? withBumped(bumps.spot, bumped) : withBumped(bumps.spot, bumped, true);
  const byHand = bumps[which].filter((id) => !bumps.kept[which].includes(id));
  const kept = clear ? bumps.kept[which].filter((id) => !bumped.includes(id))
    : [...bumps.kept[which].filter((id) => !bumped.includes(id) || keep.includes(id)), ...keep.filter((id) => bumped.includes(id) && !byHand.includes(id) && !bumps.kept[which].includes(id))];
  const next = { ...bumps, [which]: withBumped(bumps[which], bumped, clear), spot: marked, kept: { ...bumps.kept, [which]: kept } };
  writeBumps(cfg, next);
  return next[which];
};

/** `order` (ids, or rows with `idOf`) with those in `bumped` first, in bump order; the rest keep their order. */
export const withBumpsFirst = (order, bumped, idOf = (x) => x) => {
  const rank = new Map(bumped.map((id, i) => [id, i]));
  const first = order.filter((x) => rank.has(idOf(x))).sort((a, b) => rank.get(idOf(a)) - rank.get(idOf(b)));
  return [...first, ...order.filter((x) => !rank.has(idOf(x)))];
};
