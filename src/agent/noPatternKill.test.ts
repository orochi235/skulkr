import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { withAgentRows } from '../agentTable.mjs';
import { resolveConfig } from '../config.mjs';
import { claude } from './claude.mjs';
import { killsByPattern } from './noPatternKill.mjs';
import { STAGES } from './stages.mjs';

describe('killsByPattern', () => {
  it.each([
    // The command of 2026-12-22, which killed processes all over the machine.
    'pkill -f "blits/trees/t1.*vitest"; pkill -f "vitest run" -u $(id -u) -n 2>/dev/null; sleep 1; (time npx vitest run a.test.ts)',
    'killall node',
    '/usr/bin/pkill vite',
    'sleep 1 && sudo pkill -9 node',
    'timeout 5 pkill vite',
    'if true; then pkill vite; fi',
    "bash -c 'pkill vite'",
    'bash -lc "sleep 1; pkill vite"',
    "bash <<'E'\npkill vite\nE",
    'echo "$(pkill vite)"',
    'kill $(pgrep -f vite)',
    'P=$(pgrep vite); kill $P',
    'pgrep vite | xargs kill -9',
    'kill -9 $(lsof -ti :3000)',
    'lsof -ti :3000 | xargs kill',
    "ps aux | grep vite | awk '{print $2}' | xargs kill",
    'for p in $(ps ax | grep vite); do kill $p; done',
    'kill -9 -1',
  ])('refuses %s', (command) => expect(killsByPattern(command)).toBe(true));

  it.each([
    'npx vitest run a.test.ts & pid=$!; sleep 5; kill "$pid"',
    'ps -p 123 -o pid,command && kill 123',
    'kill -0 123',
    'kill -1 123',
    'pgrep -fl vitest',
    'grep -rn "pkill" src',
    "git commit -m 'refuse pkill; killall'",
    'git commit -m "refuse pkill; killall"',
    "cat > notes.md <<'E'\npkill vite\nE",
    'cat src/noPkill.mjs | head',
  ])('allows %s', (command) => expect(killsByPattern(command)).toBe(false));
});

describe('a Claude job', () => {
  const dir = mkdtempSync(join(tmpdir(), 'skulkr-guard-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  /** The hook command in the settings a stage's line passes, run as Claude Code runs it, on a Bash `command`. */
  const hookOn = (command: unknown) => {
    const line = claude.line(resolveConfig({}), 'fix', { promptFile: 'p.md', budgetUsd: 1, progress: undefined });
    const settings = JSON.parse(/--settings '([^']*)'/.exec(line)![1]!);
    const [{ matcher, hooks }] = settings.hooks.PreToolUse;
    expect(matcher).toBe('Bash');
    return spawnSync('sh', ['-c', hooks[0].command], {
      cwd: tmpdir(), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    });
  };

  it('refuses every Bash call when its tree lacks the guard, rather than running unguarded', () => {
    expect(hookOn('ls').status).toBe(2);
  });

  it('refuses a kill by pattern and runs the rest, with the files its tree is given', () => {
    for (const { from, at } of claude.progress.copies()) {
      mkdirSync(dirname(join(dir, at)), { recursive: true });
      copyFileSync(from, join(dir, at));
    }
    const refused = hookOn('pkill -f "vitest run" -u $(id -u) -n');
    expect(refused.status).toBe(2);
    expect(refused.stderr).toContain('by the PID you saved');
    expect(hookOn('ls').status).toBe(0);
    expect(hookOn(undefined).status).toBe(2);
  });

  it('carries the guard and the rule at every stage, whatever settings the config loads', () => {
    for (const settingSources of ['project,local', null]) {
      for (const stage of STAGES.filter((s) => s !== 'scan')) {
        const cfg = withAgentRows(resolveConfig({ claude: { settingSources } }), { [stage]: { harness: 'claude', model: null, effort: null } });
        const line = claude.line(cfg, stage, { promptFile: 'p.md', budgetUsd: 1, progress: undefined });
        expect(line).toContain('noPatternKill.mjs');
        expect(line).toContain('--append-system-prompt');
      }
    }
  });
});
