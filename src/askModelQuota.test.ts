import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { askModel, runStage } from './askModel.mjs';
import { resolveConfig } from './config.mjs';
import { accountOf, clearHold, readAccount, recordReading } from './quotaStore.mjs';

const base = resolveConfig({});
const cfg = { ...base, claude: { ...base.claude, configDir: '/x/.claude-pw' } } as any;
const PW = accountOf(cfg);
const was = { quota: process.env.SKULKR_QUOTA, path: process.env.PATH };
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'skulkr-ask-quota-'));
  process.env.SKULKR_QUOTA = join(dir, 'quota');
  const event = { type: 'rate_limit_event', rate_limit_info: { isUsingOverage: false, unifiedWindows: { seven_day: { utilization: 0.12, resetsAt: Math.round(Date.now() / 1000) + 9000 } } } };
  writeFileSync(join(dir, 'claude'), `#!/bin/bash\necho '${JSON.stringify(event)}'\necho '${JSON.stringify({ type: 'result', is_error: false, result: 'hello' })}'\n`);
  chmodSync(join(dir, 'claude'), 0o755);
  process.env.PATH = `${dir}:${was.path}`;
});
afterEach(() => {
  process.env.SKULKR_QUOTA = was.quota;
  process.env.PATH = was.path;
  rmSync(dir, { recursive: true, force: true });
});
const hold = () => recordReading(PW, { at: Date.now(), weekly: { used: 85, resetsAt: Date.now() + 9_000_000 } }, Date.now());

describe('one question on a held account', () => {
  it('askModel refuses while held, naming skulkr quota resume', () => {
    hold();
    expect(() => askModel(cfg, 'q')).toThrow('PW is at 85% of its weekly limit; waiting for `skulkr quota resume PW`');
  });

  it('askModel records what its job reported', () => {
    expect(askModel(cfg, 'q').reply).toBe('hello');
    expect(readAccount(PW, Date.now()).reading).toMatchObject({ weekly: { used: 12 }, overage: false });
  });

  it('runStage waits until the hold is cleared, then records what its job reported', async () => {
    hold();
    const said: string[] = [];
    const got = await runStage(cfg, 'triage', 'q', { cwd: mkdtempSync(join(dir, 'run-')), say: (l: string) => { said.push(l); clearHold(PW, Date.now()); } });
    expect(got.reply).toBe('hello');
    expect(said[0]).toMatch(/^triage: held, PW is at 85%/);
    expect(readAccount(PW, Date.now()).reading).toMatchObject({ weekly: { used: 12 } });
  }, 20_000);
});
