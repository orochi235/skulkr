/** The agents table as the Agents prefs tab shows it (README "Agents"): its stages in pipeline order, the harnesses and
 *  efforts each can take, and each stage's built-in row, `src/agentTable.mjs`'s `DEFAULT_ROWS`, which
 *  agentRows.test.ts holds these to. */

/** The harnesses a stage can run on, as `skulkr agents --json` lists them. */
export const HARNESSES = ['claude', 'codex'] as const;
export type Harness = (typeof HARNESSES)[number];

/** Every effort a harness takes; '' is the model's own default. Claude takes low to max, Codex minimal to xhigh. */
export const EFFORTS = ['', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const;
export type Effort = (typeof EFFORTS)[number];

/** Delve's sources as one choice: a harness alone, or both, the first named reviewing first. */
export const SOURCE_CHOICES = ['codex', 'claude', 'codex,claude', 'claude,codex'] as const;

export interface AgentRow {
  readonly harness: Harness;
  readonly model: string | null;
  readonly effort: Exclude<Effort, ''> | null;
}

/** Every stage the table holds but delve, whose row is its sources, in pipeline order, each with what it does. */
export const AGENT_STAGES = [
  ['review', 'Review', "A round's blind reviewer."],
  ['match', 'Match', "A round's matcher, pairing its two reviewers' findings."],
  ['fold', 'Fold', "The scour ledger matcher, folding each pass's findings into the ledger (`--matcher` for one command)."],
  ['triage', 'Triage', 'The triage stage, reading queued defects for a shared cause.'],
  ['fix', 'Fix', 'A fixer, in rounds and scour fix runs.'],
  ['repair', 'Repair', "A repair of a fixer's verify or a landing's failures."],
  ['conflict', 'Conflict', 'A conflict repair, merging a branch the batch could not.'],
  ['causes', 'Causes', '`skulkr causes --read`, putting defects under the causes that keep making them.'],
  ['categorize', 'Categorize', '`skulkr categorize`, naming the kind of bug each registry defect is.'],
  ['scanVerify', 'Scan verify', "A scan's verify, judging LM Studio's leads."],
  ['scanProve', 'Scan prove', "A scan's prove, writing a failing test for a lead."],
] as const;

export type AgentStage = (typeof AGENT_STAGES)[number][0];

const OPUS_MEDIUM: AgentRow = { harness: 'claude', model: 'opus', effort: 'medium' };

/** Each stage's built-in row, delve's its sources. */
export const AGENT_DEFAULTS: Readonly<Record<AgentStage, AgentRow>> & { readonly delve: { readonly sources: readonly AgentRow[] } } = {
  delve: { sources: [{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }] satisfies AgentRow[] },
  review: OPUS_MEDIUM,
  match: { harness: 'claude', model: 'haiku', effort: null },
  fold: { harness: 'claude', model: 'opus', effort: null },
  triage: OPUS_MEDIUM,
  fix: OPUS_MEDIUM,
  repair: OPUS_MEDIUM,
  conflict: OPUS_MEDIUM,
  causes: { harness: 'claude', model: 'opus', effort: null },
  categorize: { harness: 'claude', model: 'haiku', effort: null },
  scanVerify: OPUS_MEDIUM,
  scanProve: OPUS_MEDIUM,
};
