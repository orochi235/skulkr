import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { claude } from './claude.mjs';

const lineFor = (cfg: ReturnType<typeof resolveConfig>, role: string) => claude.line(cfg, role, { promptFile: 'p.md', budgetUsd: 1, progress: undefined });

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

  it("sets flags by a stage's kind and its model by the stage's own slot", () => {
    const cfg = resolveConfig({ agents: { conflict: 'claude' }, claude: { models: { conflict: 'opus' } } });
    expect(lineFor(cfg, 'conflict')).toContain("--model opus");
    expect(lineFor(cfg, 'conflict')).toContain('--dangerously-skip-permissions');
    expect(lineFor(cfg, 'fix')).not.toContain('--model opus');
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
});
