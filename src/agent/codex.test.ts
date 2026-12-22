import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { withAgentRows } from '../agentTable.mjs';
import { resolveConfig } from '../config.mjs';
import { reviewShell } from '../jobs.mjs';
import { codex } from './codex.mjs';
import { briefPathFor, requireAgents } from './index.mjs';

/** A real `codex exec --json` run (codex-cli 0.169.0, 2026-11-21) that read one file with `sed` and replied. */
const EVENTS = readFileSync(fileURLToPath(new URL('./fixtures/codex-events.jsonl', import.meta.url)), 'utf8');
const FILTER = fileURLToPath(new URL('../codexProgress.mjs', import.meta.url));
const PRICES = { 'gpt-x': { input: 2, cachedInput: 0.5, output: 10 } };
/** A config pricing gpt-x, its `stages` run on codex at `model`. */
const codexAt = (stages: string[], model: string | null = 'gpt-x') =>
  withAgentRows(resolveConfig({ codex: { prices: PRICES } }), Object.fromEntries(stages.map((s) => [s, { harness: 'codex', model, effort: null }])));
const ALL = ['review', 'match', 'fold', 'fix', 'repair', 'conflict', 'causes', 'categorize', 'triage', 'scanVerify', 'scanProve'];

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the codex agent', () => {
  it('runs a reviewer in the workspace sandbox on its model, through its progress filter, never waiting on stdin', () => {
    const shell = reviewShell(codexAt(['review']), 'core', 8);
    expect(shell).toContain("codex exec --json --ephemeral --sandbox workspace-write --skip-git-repo-check --ignore-user-config --model 'gpt-x'");
    expect(shell).toContain("< /dev/null 2> .skulkr/out/codex.err | node .skulkr/in/codexProgress.mjs '.skulkr/in/core/files.txt' .skulkr/out/codex.jsonl");
    expect(shell).not.toContain('claude -p');
  });

  it('reads the last message and prices the turn from the config, input counted without its cached part', () => {
    const { reply, record, error } = codex.resultOf(EVENTS, { cfg: codexAt(['review']), role: 'review-A' });
    expect(reply).toBe('beta');
    expect(error).toBe(false);
    expect(record).toMatchObject({ models: ['gpt-x'], tokens: { input: 3780, cacheRead: 30720, output: 58 }, terminalReason: 'completed', budgetHit: false });
    expect(record.costUsd).toBeCloseTo((3780 * 2 + 30720 * 0.5 + 58 * 10) / 1e6, 10);
    expect(codex.resultOf('', {}).record.terminalReason).toBe('no envelope');
    expect(codex.resultOf('{"type":"turn.failed","error":{"message":"x"}}\n', {}).error).toBe(true);
  });

  it('refuses a config that names codex for a role it cannot run, or leaves its model unpriced', () => {
    expect(() => requireAgents(codexAt(['review']))).not.toThrow();
    expect(() => requireAgents(codexAt(['review', 'match', 'fix'], 'gpt-6.2-sol'))).not.toThrow();
    expect(() => requireAgents(codexAt(['review'], null))).toThrow('codex needs a model for review in the agents table');
    expect(() => requireAgents(codexAt(['review'], 'gpt-y'))).toThrow("codex.prices['gpt-y']");
  });

  it("runs a stage on its row's model, with its kind's sandbox, and refuses a scan", () => {
    const cfg = codexAt(['fix', 'repair', 'conflict', 'triage', 'scanVerify']);
    expect(codex.problemFor(cfg, 'repair')).toBe('');
    const conflict = codex.line(cfg, 'conflict', { promptFile: 'p.md' });
    expect(conflict).toContain("--model 'gpt-x'");
    expect(conflict).toContain('--add-dir');
    expect(codex.line(cfg, 'scanVerify', { promptFile: 'p.md' })).not.toContain('--add-dir');
    expect(codex.problemFor(cfg, 'scan')).toBe('codex runs no scan jobs');
  });

  it('runs a triage job read-only, on its own row\'s model', () => {
    const cfg = codexAt(['fix', 'repair', 'conflict', 'triage', 'scanVerify']);
    expect(codex.problemFor(cfg, 'triage')).toBe('');
    const triage = codex.line(cfg, 'triage', { promptFile: 'p.md' });
    expect(triage).toContain('--sandbox read-only');
    expect(triage).not.toContain('workspace-write');
    expect(triage).not.toContain('--add-dir');
    expect(triage).toContain("--model 'gpt-x'");
  });

  it("gives a codex reviewer the shipped codex brief, and every other role the config's", () => {
    const cfg = codexAt(['review']);
    expect(briefPathFor(cfg, 'reviewer')).toMatch(/briefs\/codex\/reviewer\.md$/);
    expect(briefPathFor(cfg, 'fixer')).toBe(cfg.briefPath('fixer'));
  });

  it('counts each listed file a command first names, and keeps only the events skulkr reads back', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skulkr-codex-'));
    dirs.push(dir);
    writeFileSync(join(dir, 'files.txt'), 'a.txt\nb.txt\n');
    const run = spawnSync(process.execPath, [FILTER, 'files.txt', 'codex.jsonl'], { cwd: dir, input: EVENTS, encoding: 'utf8' });
    expect(run.status).toBe(0);
    expect(run.stdout).toBe('onto: progress 0/2\nonto: progress 1/2\n');
    const kept = readFileSync(join(dir, 'codex.jsonl'), 'utf8');
    expect(kept).not.toContain('command_execution');
    expect(codex.resultOf(kept, {}).reply).toBe('beta');
  });

  it('lets a fixer commit from the sandbox by adding the git common dir, and streams it through the commit filter', () => {
    const cfg = codexAt(ALL);
    expect(() => requireAgents(cfg)).not.toThrow();
    const fix = codex.line(cfg, 'fix', { promptFile: 'p.md', progress: '--commits 3' });
    expect(fix).toContain('--add-dir "$(git rev-parse --path-format=absolute --git-common-dir)"');
    expect(fix).toContain('node .skulkr/in/codexProgress.mjs --commits 3 .skulkr/out/codex.jsonl');
    const match = codex.line(cfg, 'match', { promptFile: 'p.md' });
    expect(match).not.toContain('--add-dir');
    expect(match).toContain('node .skulkr/in/codexProgress.mjs .skulkr/out/codex.jsonl');
    expect(codex.progress.copies().map((c) => c.at)).toEqual(['.skulkr/in/codexProgress.mjs', '.skulkr/in/progress.mjs']);
    expect(codex.resultOf('', { cfg, role: 'repair' }).record.models).toEqual(['gpt-x']);
  });

  it("gives a codex fixer the config's brief where no codex one ships", () => {
    const cfg = codexAt(ALL);
    expect(briefPathFor(cfg, 'fixer')).toBe(cfg.briefPath('fixer'));
    expect(briefPathFor(cfg, 'reviewer')).toMatch(/briefs\/codex\/reviewer\.md$/);
  });
});
