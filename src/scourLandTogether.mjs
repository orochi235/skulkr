/**
 * `skulkr scour fix <area>… --land` with several areas (docs/scour.md "Landing again"): starts each area's
 * `scour fix <area> --land` at once, its output in `<state>/scour/land-<area>.log`, so they meet on one landing train
 * and share a batch and gate (`scourTrain.mjs`). Ends once every one has.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scourStateDirOf } from './scourPaths.mjs';
import { nodeBin } from './nodeBin.mjs';
import { accountArgsOf } from './account.mjs';

const BIN = fileURLToPath(new URL('../bin/skulkr.mjs', import.meta.url));

/** The last line of a log, or '' when it has none. */
const lastLineOf = (path) => readFileSync(path, 'utf8').trimEnd().split('\n').at(-1) ?? '';

export const landTogether = async (cfg, areas, { root, say, bin = BIN }) => {
  if (!cfg.file) throw new Error('landing several areas starts each with --config, and this config has no file');
  const twice = areas.filter((a, i) => areas.indexOf(a) !== i);
  if (twice.length) throw new Error(`named twice: ${[...new Set(twice)].join(', ')}`);
  mkdirSync(scourStateDirOf(cfg), { recursive: true });
  const runs = areas.map((area) => {
    const log = join(scourStateDirOf(cfg), `land-${area}.log`);
    const child = spawn(nodeBin(), [bin, 'scour', 'fix', area, '--land', ...accountArgsOf(cfg), '--config', cfg.file], { cwd: root, stdio: ['ignore', openSync(log, 'w'), openSync(log, 'a')] });
    say(`land: started ${area} (pid ${child.pid}); log ${log}`);
    return { area, log, done: new Promise((done) => child.on('exit', (code) => done(code))) };
  });
  const codes = await Promise.all(runs.map((r) => r.done));
  runs.forEach((r, i) => say(`land: ${r.area} ${codes[i] === 0 ? 'ended' : `failed (exit ${codes[i]})`}: ${lastLineOf(r.log)}`));
  if (codes.some((c) => c !== 0)) process.exitCode = 1;
  return runs.map((r, i) => ({ area: r.area, code: codes[i] }));
};
