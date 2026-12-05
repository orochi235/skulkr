/**
 * The coding-agent session a command runs in, which a guided fix run makes its fixer and holds its area for: Claude
 * Code's from the environment it gives its commands (`CLAUDE_PID`), else the nearest Codex process above this one,
 * unless its launcher supplies CODEX_SESSION_PID explicitly.
 */
import { execFileSync } from 'node:child_process';

/** The processes above `pid`, nearest first: each one's pid and command path. */
export const ancestorsOf = (pid) => {
  const out = [];
  for (let at = pid, i = 0; at > 1 && i < 40; i++) {
    let line;
    try {
      line = execFileSync('ps', ['-o', 'ppid=,comm=', '-p', String(at)], { encoding: 'utf8' }).trim();
    } catch {
      break;
    }
    const m = /^(\d+)\s+(.*)$/.exec(line);
    if (!m) break;
    out.push({ pid: at, command: m[2] });
    at = Number(m[1]);
  }
  return out;
};

/** The session running this command, `{ pid, agent, kind, id, label }` (`agent` its display name, `kind` the agent id a
 *  lease records), or null outside one. `ancestors` is for tests. */
export const agentSessionOf = (env = process.env, ancestors = () => ancestorsOf(process.ppid)) => {
  const claude = Number(env.CLAUDE_PID);
  if (claude > 0) return withLabel({ pid: claude, agent: 'Claude Code', kind: 'claude', id: env.CLAUDE_CODE_SESSION_ID ?? null });
  const explicit = Number(env.CODEX_SESSION_PID);
  if (Number.isSafeInteger(explicit) && explicit > 1 && env.CODEX_THREAD_ID) {
    return withLabel({ pid: explicit, agent: 'Codex', kind: 'codex', id: env.CODEX_THREAD_ID });
  }
  const codex = ancestors().find((p) => /(^|\/)codex$/i.test(p.command));
  return codex ? withLabel({ pid: codex.pid, agent: 'Codex', kind: 'codex', id: env.CODEX_THREAD_ID ?? null }) : null;
};

const withLabel = (s) => ({ ...s, label: `${s.agent} session ${s.id ?? `pid ${s.pid}`}` });
