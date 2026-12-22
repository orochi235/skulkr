/**
 * The stages a model job runs as, each with its row in the agents table (`agentTable.mjs`, README "Agents"), which
 * names its harness, model, and effort. A stage's kind says what its harness lets it do; its chain is where an unset
 * `budget` or `cacheTtl` is read from instead, so a stage that borrowed another's before keeps them until given its own.
 */
import { agentRowOf } from '../agentTable.mjs';

/** @typedef {'review' | 'answer' | 'edit' | 'read' | 'scan'} Kind */

/** Each stage: its kind, and its settings chain (itself first). */
const TABLE = /** @type {Record<string, { kind: Kind, chain: string[] }>} */ ({
  review: { kind: 'review', chain: ['review'] },
  delve: { kind: 'review', chain: ['delve', 'review'] },
  match: { kind: 'answer', chain: ['match'] },
  fold: { kind: 'answer', chain: ['fold', 'ledgerMatch', 'match'] },
  fix: { kind: 'edit', chain: ['fix'] },
  repair: { kind: 'edit', chain: ['repair', 'fix'] },
  conflict: { kind: 'edit', chain: ['conflict', 'repair', 'fix'] },
  scanVerify: { kind: 'review', chain: ['scanVerify', 'review'] },
  scanProve: { kind: 'edit', chain: ['scanProve', 'fix'] },
  causes: { kind: 'answer', chain: ['causes', 'fold', 'ledgerMatch', 'match'] },
  categorize: { kind: 'answer', chain: ['categorize', 'match'] },
  triage: { kind: 'read', chain: ['triage', 'fix'] },
  scan: { kind: 'scan', chain: ['scan'] },
});

export const STAGES = Object.keys(TABLE);

const entryOf = (stage) => {
  const e = TABLE[stage];
  if (!e) throw new Error(`no stage ${stage}; stages: ${STAGES.join(', ')}`);
  return e;
};

/** @returns {Kind} */
export const kindOf = (stage) => entryOf(stage).kind;

/** A dispatch role's stage: `review-verify` a scan's verify, any other `review-…` a reviewer, `match-T` a trial pair's
 *  matcher, a stage itself. */
export const stageOf = (role) => {
  if (role === 'review-verify') return 'scanVerify';
  if (role.startsWith('review-')) return 'review';
  if (role.startsWith('match-')) return 'match';
  entryOf(role);
  return role;
};

/** The first value `map` gives along `stage`'s chain. */
export const settingOf = (map, stage) => {
  for (const key of entryOf(stage).chain) if (map?.[key] !== undefined) return map[key];
  return undefined;
};

/** The harness `stage` runs on, as the agents table names it. */
export const harnessNameOf = (cfg, stage) => {
  entryOf(stage);
  return agentRowOf(cfg, stage).harness;
};

/** The model `stage` runs, or undefined for the harness's own default. */
export const modelOf = (cfg, stage) => agentRowOf(cfg, stage).model ?? undefined;

/** The effort `stage` runs at, or undefined for the model's own default. */
export const effortOf = (cfg, stage) => agentRowOf(cfg, stage).effort ?? undefined;
