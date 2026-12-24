import { afterEach, describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { withAgentRows } from '../agentTable.mjs';
import { claude } from './claude.mjs';

const lineFor = (cfg: ReturnType<typeof resolveConfig>, role: string) => claude.line(cfg, role, { promptFile: 'p.md', budgetUsd: 1, progress: undefined });

const was = process.env.SKULKR_QUOTA;
afterEach(() => { process.env.SKULKR_QUOTA = was; });

describe('claude.line', () => {
  it('refuses `claude.denied` to every role, beside each role\'s own refusals', () => {
    const cfg = resolveConfig({}, { local: true, env: {} });
    expect(lineFor(cfg, 'review')).toContain("--disallowedTools 'Task,Agent,WebFetch,WebSearch'");
    expect(lineFor(cfg, 'match')).toContain("--disallowedTools 'Bash,Edit,Write,Task,Agent,WebFetch,WebSearch'");
    expect(lineFor(cfg, 'fix')).toContain("--dangerously-skip-permissions --disallowedTools 'WebFetch,WebSearch'");
  });

  it("refuses a local fixer the config's fleet-only commands run bare, unless checks stay on this machine", () => {
    const local = (over: Record<string, unknown> = {}) => resolveConfig({ local: { fleetOnly: ['npm run checks:gate'], ...over } }, { local: true, env: {} });
    expect(lineFor(local(), 'fix')).toContain("--disallowedTools 'Bash(npm run checks:gate),Bash(npm run checks:gate:*),WebFetch,WebSearch'");
    expect(lineFor(local(), 'review')).not.toContain('checks:gate');
    expect(lineFor(local({ fleetChecks: false }), 'fix')).toContain("--disallowedTools 'WebFetch,WebSearch'");
    expect(lineFor(resolveConfig({ local: { fleetOnly: ['npm run checks:gate'] } }), 'fix')).not.toContain('--disallowedTools');
  });

  it("sets flags by a stage's kind and its model and effort by the stage's row in the agents table", () => {
    const cfg = withAgentRows(resolveConfig({}), { conflict: { harness: 'claude', model: 'sonnet', effort: 'high' } });
    expect(lineFor(cfg, 'conflict')).toContain('--model sonnet --effort high');
    expect(lineFor(cfg, 'conflict')).toContain('--dangerously-skip-permissions');
    expect(lineFor(cfg, 'fix')).toContain('--model opus --effort medium');
    expect(lineFor(cfg, 'match')).toContain('--model haiku');
    expect(lineFor(withAgentRows(cfg, { fix: { harness: 'claude', model: null, effort: null } }), 'fix')).not.toMatch(/--model|--effort/);
    expect(lineFor(cfg, 'scanVerify')).toContain('--allowedTools');
    expect(lineFor(cfg, 'scanVerify')).toContain('CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1');
    expect(lineFor(cfg, 'causes')).toContain("--disallowedTools 'Bash,Edit,Write,Task,Agent'");
  });

  it('lets a triage job read and nothing more', () => {
    const line = lineFor(resolveConfig({}), 'triage');
    expect(line).toContain('--allowedTools');
    expect(line).toContain('Read');
    expect(line).toContain('Bash(git log:*)');
    expect(line).not.toContain('Write(');
    expect(line).not.toContain('--dangerously-skip-permissions');
    expect(line).toContain('CLAUDE_BASH_MAINTAIN_PROJECT_WORKING_DIR=1');
  });

  it('refuses a fixer nothing when nothing is denied', () => {
    expect(lineFor(resolveConfig({}), 'fix')).not.toContain('--disallowedTools');
  });

  it('a match job streams, so its limits are read', () => {
    const line = lineFor(resolveConfig({}), 'match');
    expect(line).toContain('stream-json');
    expect(line).toContain('--plain');
  });

  it('lets the filter stop it in overage, unless metered usage was allowed', () => {
    const cfg = resolveConfig({});
    process.env.SKULKR_QUOTA = '/nowhere/quota';
    const at = (c: any) => claude.line(c, 'fix', { promptFile: 'p.md', budgetUsd: 1, progress: '--commits 1', holdFile: '/a b/hold.json' });
    expect(at(cfg)).toContain("--commits 1 --pid .skulkr/out/claude.pid --hold '/a b/hold.json' .skulkr/out/claude.json");
    expect(at({ ...cfg, quota: { guard: false } })).toContain('--commits 1 .skulkr/out/claude.json');
    process.env.SKULKR_QUOTA = 'off';
    expect(at(cfg)).toContain('--commits 1 .skulkr/out/claude.json');
  });
});
