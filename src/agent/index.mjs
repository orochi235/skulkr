/**
 * The agents a model job can run, one per role, named by the config's `agent` (`'claude'`, or `{ review, match, fix }`
 * by role). An agent answers:
 *
 * - `name`, and `resultFile`, what its job leaves under `.skulkr/out` for skulkr to read its reply and usage from;
 * - `line(cfg, role, { promptFile, budgetUsd, progress, stdin })`: the shell that runs it on `promptFile` as `role`,
 *   `stdin` asking for the prompt on stdin rather than as an argument where the agent can
 *   (`review`, `match` or `fix`) within `budgetUsd`, writes `resultFile`, and writes its exit status to `exit`;
 *   `progress`, when given, is the progress filter's arguments, and the line streams through `progress.at`;
 * - `progress`: `{ copies(), at }`, the files a job's tree needs for its filter (`{ from, at }`, local path and where the
 *   tree holds it) and where the filter itself is;
 * - `resultOf(raw, { cfg, role })`: `{ reply, record, error }` from `resultFile`'s text, `record` the job's usage
 *   record (tokens, `weightedTokens`, `costUsd`, `turns`, `terminalReason`, `budgetHit`, …) and `error` a reply that
 *   did no work;
 * - `timeoutMin(cfg)` and `reviewExpect(cfg)`: how long a job may run, and a reviewer's expected duration;
 * - `stdin`: true where `line` honors `stdin`, so a prompt too large for one argument (a preloaded review's) can go;
 * - `instructions`, the repository instructions file it loads on its own, and `coAuthor`, the `Co-Authored-By` value
 *   its commits carry: a brief's `{{instructions}}` and `{{coAuthor}}`;
 * - `limitResetOf(reply, now)`: when the usage limit an error reply reports resets (a Date), or null for none, so the
 *   job runs again then; and `meteredOf(record)`, whether a usage record shows the job ran metered rather than on plan usage;
 * - optionally `problemFor(cfg, role)`, why the config cannot run `role` on it ('' when it can), and
 *   `briefPath(cfg, brief)`, its own brief for `reviewer`, `matcher`, `fixer` or `repair` in place of the config's.
 */
import { claude } from './claude.mjs';
import { codex } from './codex.mjs';
import { ROLES, agentRoleOf } from './roles.mjs';

const AGENTS = { claude, codex };
export { ROLES, agentRoleOf };

/** The agent the config names for `role`; throws on a name no agent answers to. */
export const agentFor = (cfg, role) => {
  const r = agentRoleOf(role);
  const name = typeof cfg?.agent === 'string' ? cfg.agent : cfg?.agent?.[r] ?? 'claude';
  const agent = AGENTS[name];
  if (!agent) throw new Error(`no agent named ${name} for ${r} jobs (config \`agent\`); known: ${Object.keys(AGENTS).join(', ')}`);
  return agent;
};

/** Every role's agent, so a config naming an unknown one, or one it cannot run, fails before a run spends anything. */
export const requireAgents = (cfg) => ROLES.map((role) => {
  const agent = agentFor(cfg, role);
  const problem = agent.problemFor?.(cfg, role);
  if (problem) throw new Error(`${problem} (config \`agent\`)`);
  return agent;
});

const BRIEF_ROLE = { reviewer: 'review', matcher: 'match', fixer: 'fix', repair: 'fix', conflict: 'fix' };

/** The brief template's path for `brief` (`reviewer`, `matcher`, `fixer`, `repair`, `conflict`): its agent's own, else the config's. */
export const briefPathFor = (cfg, brief) => briefAgentOf(cfg, brief).briefPath?.(cfg, brief) ?? cfg.briefPath(brief);

/** The agent that runs `brief`'s role (`reviewer`, `matcher`, `fixer`, `repair`, `conflict`). */
export const briefAgentOf = (cfg, brief) => agentFor(cfg, BRIEF_ROLE[brief] ?? 'fix');
