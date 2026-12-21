import { describe, expect, it } from 'vitest';
import { resolveConfig } from '../config.mjs';
import { weaselConfig } from '../../test/weaselConfig.ts';
import { agentFor } from './index.mjs';

// The job lines each harness ran before stages had slots of their own (2026-12-20): a config that names no `agents`
// must keep producing them exactly. Each key is a job; its value, the stage its shell now passes (before slots, a
// repair's shell passed `fix`, so the `repair` lines are those of `fix`).
const JOBS = { review: 'review', match: 'match', fix: 'fix', repair: 'repair' };
const linesOf = (cfg: ReturnType<typeof resolveConfig>) => Object.fromEntries(Object.entries(JOBS).flatMap(([job, stage]) =>
  [false, true].map((progress) => [`${job}${progress ? ' progress' : ''}`, agentFor(cfg, stage).line(cfg, stage, { promptFile: 'p.md', budgetUsd: 5, progress: progress ? '--x' : '', stdin: false })])));

describe('job lines are unchanged with no agents slots', () => {
  it("for weasel's config", () => expect(linesOf(weaselConfig())).toMatchSnapshot());
  it('for the defaults', () => expect(linesOf(resolveConfig({}))).toMatchSnapshot());
  it('for an all-Codex config', () => expect(linesOf(resolveConfig({ agent: 'codex' }))).toMatchSnapshot());
  it('for a local config', () => expect(linesOf(resolveConfig({ local: { fleetOnly: ['npm run checks:gate'] } }, { local: true, env: {} }))).toMatchSnapshot());
});
