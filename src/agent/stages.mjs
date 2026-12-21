/**
 * The stages a model job runs as, each with its slot in the config's `agents` (README "Agents"). A stage's kind says
 * what its harness lets it do; its chain is where an unset setting is read from instead (`models`, `effort`,
 * `cacheTtl`, `budget`), so a stage that borrowed another's settings before keeps them until given its own. Its
 * harness, unset in `agents`, is what the stage ran on before slots: `agent` by the role it ran as, `saturate.matcher`
 * for the ledger matcher, Claude for a scan's verify and prove, LM Studio for the scan itself.
 */

/** @typedef {'review' | 'answer' | 'edit' | 'read' | 'scan'} Kind */

/** Each stage: its kind; its settings chain (itself first); the stage whose harness it takes when `agents` names none
 *  (`as`), else `legacy`, the harness it ran on before slots. */
const TABLE = /** @type {Record<string, { kind: Kind, chain: string[], as?: string, legacy?: (cfg: any) => string }>} */ ({
  review: { kind: 'review', chain: ['review'], legacy: (cfg) => byRole(cfg, 'review') },
  delve: { kind: 'review', chain: ['delve', 'review'], as: 'review' },
  match: { kind: 'answer', chain: ['match'], legacy: (cfg) => byRole(cfg, 'match') },
  fold: { kind: 'answer', chain: ['fold', 'ledgerMatch', 'match'], legacy: (cfg) => cfg?.saturate?.matcher ?? 'claude' },
  fix: { kind: 'edit', chain: ['fix'], legacy: (cfg) => byRole(cfg, 'fix') },
  repair: { kind: 'edit', chain: ['repair', 'fix'], as: 'fix' },
  conflict: { kind: 'edit', chain: ['conflict', 'repair', 'fix'], as: 'repair' },
  scanVerify: { kind: 'review', chain: ['scanVerify', 'review'], legacy: () => 'claude' },
  scanProve: { kind: 'edit', chain: ['scanProve', 'fix'], legacy: () => 'claude' },
  causes: { kind: 'answer', chain: ['causes', 'fold', 'ledgerMatch', 'match'], as: 'fold' },
  categorize: { kind: 'answer', chain: ['categorize', 'match'], as: 'match' },
  triage: { kind: 'read', chain: ['triage', 'fix'], as: 'fix' },
  scan: { kind: 'scan', chain: ['scan'], legacy: () => 'lmstudio' },
});

/** `agent`, a name for every role or `{ review, match, fix }`, for `role`. */
const byRole = (cfg, role) => (typeof cfg?.agent === 'string' ? cfg.agent : cfg?.agent?.[role] ?? 'claude');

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

/** The harness `stage` runs on: `agents[stage]`, else the stage it takes after's, else what it ran on before slots. */
export const harnessNameOf = (cfg, stage) => {
  const e = entryOf(stage);
  return cfg?.agents?.[stage] ?? (e.as ? harnessNameOf(cfg, e.as) : e.legacy(cfg));
};
