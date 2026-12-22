import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { agentsCommand } from './agentsCommand.mjs';
import { resolveConfig } from './config.mjs';

let dir = '';
let before: string | undefined;
const file = () => join(dir, 'agents.json');
const stored = () => JSON.parse(readFileSync(file(), 'utf8'));
const run = (...args: string[]) => {
  const lines: string[] = [];
  agentsCommand(resolveConfig({}), args, (l: string) => lines.push(l));
  return lines;
};

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-agents-cmd-'));
  before = process.env.SKULKR_AGENTS;
  process.env.SKULKR_AGENTS = file();
});
afterEach(() => {
  process.env.SKULKR_AGENTS = before;
  rmSync(dir, { recursive: true, force: true });
});

describe('skulkr agents', () => {
  it('lists every stage in pipeline order, marking those the file leaves built in, and writes nothing', () => {
    const lines = run();
    expect(lines[0]).toContain(file());
    expect(lines.slice(1, -1).map((l) => l.split(/\s+/)[0])).toEqual(['delve', 'review', 'match', 'fold', 'triage', 'fix', 'repair', 'conflict', 'causes', 'categorize', 'scanVerify', 'scanProve']);
    expect(lines[2]).toMatch(/^review\s+claude\s+opus\s+medium\s+\*$/);
    expect(existsSync(file())).toBe(false);
    const json = JSON.parse(run('--json')[0]);
    expect(json.harnesses).toEqual(['claude', 'codex']);
    expect(json.rows[0]).toEqual({ stage: 'delve', kind: 'review', stored: false, sources: [{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }] });
    expect(json.rows[1]).toEqual({ stage: 'review', kind: 'review', stored: false, harness: 'claude', model: 'opus', effort: 'medium' });
    expect(json.defaults.fold).toEqual({ harness: 'claude', model: 'opus', effort: null });
  });

  it("sets a stage's row, a changed harness taking the first row it has unless its model is named", () => {
    run('set', 'fix', '--harness', 'codex');
    expect(stored().fix).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: null });
    run('set', 'fix', '--effort', 'high');
    expect(stored().fix).toEqual({ harness: 'codex', model: 'gpt-6.2-sol', effort: 'high' });
    run('set', 'review', '--model', 'sonnet', '--effort', 'none');
    expect(stored().review).toEqual({ harness: 'claude', model: 'sonnet', effort: null });
    const json = JSON.parse(run('set', 'match', '--model', 'sonnet', '--json')[0]);
    expect(json.rows.find((r: { stage: string }) => r.stage === 'match')).toMatchObject({ stored: true, model: 'sonnet' });
  });

  it("sets delve's sources, keeping each one's settings, and a source's own with set delve", () => {
    run('sources', 'claude', 'codex');
    expect(stored().delve.sources).toEqual([{ harness: 'claude', model: 'opus', effort: 'medium' }, { harness: 'codex', model: 'gpt-6.2-sol', effort: null }]);
    run('set', 'delve', '--harness', 'codex', '--effort', 'low');
    run('sources', 'codex');
    expect(stored().delve.sources).toEqual([{ harness: 'codex', model: 'gpt-6.2-sol', effort: 'low' }]);
    run('set', 'delve', '--model', 'gpt-6.2-sol', '--effort', 'none');
    expect(stored().delve.sources).toEqual([{ harness: 'codex', model: 'gpt-6.2-sol', effort: null }]);
  });

  it('refuses scan, an unknown stage or harness, one the stage cannot run, and a bare set', () => {
    expect(() => run('set', 'scan', '--harness', 'claude')).toThrow('scan runs on LM Studio');
    expect(() => run('set', 'reviewer', '--harness', 'claude')).toThrow('no stage reviewer in the agents table');
    expect(() => run('set', 'fix', '--harness', 'gemini')).toThrow('no harness gemini; there are claude, codex');
    expect(() => run('set', 'fix', '--harness', 'codex', '--model', 'gpt-unpriced')).toThrow("codex.prices['gpt-unpriced']");
    expect(() => run('set', 'fix', '--harness', 'codex', '--model', 'none')).toThrow('codex needs a model for fix');
    expect(() => run('sources', 'codex', 'codex')).toThrow('a delve source once');
    expect(() => run('sources', 'lmstudio')).toThrow('no harness lmstudio');
    expect(() => run('set', 'fix')).toThrow('usage: skulkr agents');
    expect(() => run('set', 'fix', '--size', '3')).toThrow('unknown flag --size');
    expect(() => run('sources', 'claude', 'codex')).not.toThrow();
    expect(() => run('set', 'delve', '--effort', 'high')).toThrow('name the one to set with --harness');
    run('sources', 'codex');
    expect(() => run('set', 'delve', '--harness', 'claude', '--model', 'opus')).toThrow("claude is not one of delve's sources (codex)");
    expect(existsSync(file())).toBe(true);
  });

  it('runs from the command line with no project config', () => {
    const out = execFileSync('node', [join(__dirname, '..', 'bin', 'skulkr.mjs'), 'agents', 'set', 'categorize', '--model', 'sonnet', '--json'], { cwd: dir, encoding: 'utf8', timeout: 10_000, env: { ...process.env, SKULKR_AGENTS: file(), SKULKR_CONFIG: '' } });
    expect(JSON.parse(out).rows.find((r: { stage: string }) => r.stage === 'categorize').model).toBe('sonnet');
    expect(stored().categorize).toEqual({ harness: 'claude', model: 'sonnet', effort: null });
  });
});
