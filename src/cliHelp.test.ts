import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { unknownFlagIn } from './cliFlags.mjs';
import { asksHelp, helpFor, requireKnownFlags, USAGE } from './cliHelp.mjs';
import { saturateArgsOf } from './saturate.mjs';

describe('skulkr --help', () => {
  it("prints a command's own usage, and the whole CLI's for one it does not know", () => {
    expect(helpFor('service')).toMatch(/^usage: skulkr service /);
    expect(helpFor('sat')).toBe(helpFor('scour'));
    expect(helpFor('nonsense')).toBe(USAGE);
    expect(asksHelp(['area', '-h'])).toBe(true);
    expect(asksHelp(['area', '--hours'])).toBe(false);
  });

  it('answers a command asked for help without running it, even one that would start a server', () => {
    const out = execFileSync('node', ['bin/skulkr.mjs', 'service', '--help'], { encoding: 'utf8', timeout: 10_000, env: { ...process.env, SKULKR_TENANTS: '/nonexistent' } });
    expect(out).toMatch(/^usage: skulkr service /);
  });

  it('refuses a flag a command does not know, with its usage, exiting 2', () => {
    expect(() => requireKnownFlags('night', ['--dyr'])).toThrow(/^unknown flag --dyr\nusage: skulkr night /);
    expect(() => requireKnownFlags('night', ['--dry', '--fix-only', '--areas', '2'])).not.toThrow();
    expect(() => requireKnownFlags('night', ['--fix-only', 'a,b', '--dry'])).not.toThrow();
    expect(() => requireKnownFlags('defects', ['src', '--json'])).toThrow('unknown flag --json');
    try { requireKnownFlags('map', ['--outt', 'x']); } catch (e: any) { expect(e.exitCode).toBe(2); }
    expect(unknownFlagIn(['--out', '--weird'], { values: ['--out'] })).toBeNull();
    expect(() => saturateArgsOf({ saturate: { max: 40, sources: ['claude'] } }, ['fix', 'src', '--szie', '1'])).toThrow(/^unknown flag --szie\nusage: skulkr scour /);
    expect(saturateArgsOf({ saturate: { max: 40, sources: ['claude'] } }, ['fix', 'src', '--size', '1', '--fleet']).size).toBe('1');
  });

  it('says a refusal in one line, without a stack, exiting 2 for an unknown flag', () => {
    let err: any;
    try {
      execFileSync('node', ['bin/skulkr.mjs', 'tenants', 'ls', '--jsn'], { encoding: 'utf8', timeout: 10_000, stdio: 'pipe', env: { ...process.env, SKULKR_TENANTS: '/nonexistent' } });
    } catch (e) { err = e; }
    expect(err.status).toBe(2);
    expect(err.stderr).toMatch(/^skulkr: unknown flag --jsn\nusage: skulkr tenants /);
    expect(err.stderr).not.toMatch(/\n\s+at /);
  });
});
