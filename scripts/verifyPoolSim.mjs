#!/usr/bin/env node
/**
 * Replays past scour fix verifies as a verify pool would have run them: one verify at a time per kind (plain, GUI),
 * each taking every fix that asked for one while the last ran, over the union of the test files their own verifies
 * ran. Reports fleet core time and the wait from asking to verdict, today's against the pool's.
 *
 *   node scripts/verifyPoolSim.mjs --state <scour state dir> --jobs <onto jobs --json file> --out <dir> [--lanes 1,2] [--hold 0,5,10]
 *
 * `--jobs` is `onto jobs --json --since <window> --limit 0` saved to a file, so a replay reads one snapshot of the
 * fleet's history. `--out` gets `runs.jsonl`, one record per past verify, and `report.txt`.
 */
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { stripAnsi } from '../src/ansi.mjs';

const USAGE = 'usage: node scripts/verifyPoolSim.mjs --state <dir> --jobs <onto-jobs.json> --out <dir> [--lanes 1,2] [--hold 0,5,10]\n';
const args = process.argv.slice(2);
if (args.includes('-h') || args.includes('--help')) { process.stdout.write(USAGE); process.exit(0); }
const opt = {};
for (let i = 0; i < args.length; i += 2) {
  const k = args[i];
  if (!['--state', '--jobs', '--out', '--lanes', '--hold'].includes(k) || args[i + 1] === undefined) { process.stderr.write(`unknown or empty flag ${k}\n${USAGE}`); process.exit(2); }
  opt[k.slice(2)] = args[i + 1];
}
if (!opt.state || !opt.jobs || !opt.out) { process.stderr.write(USAGE); process.exit(2); }
const lanes = (opt.lanes ?? '1,2').split(',').map(Number);
const holds = (opt.hold ?? '0').split(',').map(Number);

// --- extract: one record per past verify --------------------------------------------------------------------------

const raw = JSON.parse(readFileSync(opt.jobs, 'utf8'));
const jobsByTask = new Map();
for (const j of Array.isArray(raw) ? raw : raw.jobs) (jobsByTask.get(j.task) ?? jobsByTask.set(j.task, []).get(j.task)).push(j);

const TEST_LINE = /^\s*[✓×❯↓]\s+(?:.*?\s)?(\S+\.(?:test|spec|stories)\.[cm]?[jt]sx?)\b/;
const testFilesIn = (log) => {
  const files = new Set();
  for (const line of stripAnsi(log).split('\n')) { const m = TEST_LINE.exec(line); if (m) files.add(m[1]); }
  return files;
};

/** Every `verify.log` a fix or repair job left (not the landing's gate or baselines). */
const verifyLogs = [];
for (const run of readdirSync(opt.state).filter((d) => /^fix-\d+$/.test(d))) {
  const jobs = join(opt.state, run, 'jobs');
  if (!existsSync(jobs)) continue;
  for (const batch of readdirSync(jobs).filter((d) => d.includes('~'))) {
    for (const step of readdirSync(join(jobs, batch))) {
      if (!/^(fix|repair-\d+)$/.test(step)) continue;
      for (const sub of ['', 'gui']) {
        const log = join(jobs, batch, step, sub, 'verify.log');
        if (existsSync(log)) verifyLogs.push({ run, batch, step, gui: sub === 'gui', log, stepLog: join(jobs, batch, `${step}.log`) });
      }
    }
  }
}

const records = [];
let unmatched = 0;
for (const v of verifyLogs) {
  const stepText = existsSync(v.stepLog) ? readFileSync(v.stepLog, 'utf8') : '';
  const plainTask = /skulkr: on the fleet as (weasel-verify-[0-9a-f]+)/.exec(stepText)?.[1];
  const task = v.gui ? plainTask?.replace('weasel-verify-', 'weasel-verify-gui-') : plainTask;
  const exitPath = join(dirname(v.log), 'verify.exit');
  const end = existsSync(exitPath) ? statSync(exitPath).mtimeMs : statSync(v.log).mtimeMs;
  const job = (jobsByTask.get(task) ?? []).filter((j) => j.finished).sort((a, b) => Math.abs(Date.parse(a.finished) - end) - Math.abs(Date.parse(b.finished) - end))[0];
  if (!job) { unmatched++; continue; }
  const started = Date.parse(job.started);
  const finished = Date.parse(job.finished);
  // Asked: when the fix job handed its commits to the fleet (its log's last write); a GUI part asks when it starts.
  const asked = v.gui ? started : Math.min(existsSync(v.stepLog) ? statSync(v.stepLog).mtimeMs : started, started);
  const files = [...testFilesIn(readFileSync(v.log, 'utf8'))];
  const exit = Number(readFileSync(exitPath, 'utf8').trim());
  records.push({ run: v.run, batch: v.batch, step: v.step, gui: v.gui, task, node: job.node, asked, started, finished, cpuS: job.cpu_seconds, wallS: (finished - started) / 1000, ok: exit === 0, files });
}
mkdirSync(opt.out, { recursive: true });
writeFileSync(join(opt.out, 'runs.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n');

// --- cost model: a verify's cost from how many test files it runs ---------------------------------------------------

const fit = (xs, ys) => {
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  const b = sxy / sxx, a = my - b * mx;
  return { a, b, r2: (sxy * sxy) / (sxx * syy), at: (x) => Math.max(0, a + b * x) };
};

const lines = [];
const say = (s = '') => { lines.push(s); process.stdout.write(`${s}\n`); };
const pad = (s, n) => String(s).padStart(n);
const min = (s) => (s / 60).toFixed(1);

for (const gui of [false, true]) {
  const kind = gui ? 'GUI verify' : 'verify';
  const rs = records.filter((r) => r.gui === gui && r.files.length > 0).sort((a, b) => a.asked - b.asked);
  if (rs.length < 5) { say(`${kind}: ${rs.length} usable runs, too few to replay`); continue; }
  const cpu = fit(rs.map((r) => r.files.length), rs.map((r) => r.cpuS));
  const wall = fit(rs.map((r) => r.files.length), rs.map((r) => r.wallS));
  const universe = new Set(rs.flatMap((r) => r.files)).size;
  say(`${kind}: ${rs.length} past runs (${records.filter((r) => r.gui === gui && !r.files.length).length} with no test files read, left out), ${universe} distinct test files among them`);
  say(`  cost per run = ${cpu.a.toFixed(0)}s + ${cpu.b.toFixed(2)}s per test file of CPU (r² ${cpu.r2.toFixed(2)}); wall ${wall.a.toFixed(0)}s + ${wall.b.toFixed(3)}s per file (r² ${wall.r2.toFixed(2)})`);
  const actualCpu = rs.reduce((s, r) => s + r.cpuS, 0);
  const actualWait = rs.map((r) => (r.finished - r.asked) / 1000);
  const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
  say(`  today:   ${pad(rs.length, 4)} runs  ${pad(min(actualCpu), 8)} core min  (model on same runs: ${pad(min(rs.reduce((s, r) => s + cpu.at(r.files.length), 0)), 8)})  wait median ${pad(min(median(actualWait)), 5)} min`);

  for (const k of lanes) for (const hold of holds) {
    // Event replay: up to k pooled runs at once; a free lane takes everyone queued.
    const free = Array(k).fill(-Infinity);
    let i = 0, runs = 0, cpuS = 0, red = 0, redMembers = 0, solo = 0;
    const waits = [], sizes = [];
    while (i < rs.length) {
      const lane = free.indexOf(Math.min(...free));
      const start = Math.max(free[lane], rs[i].asked + hold * 60_000);
      const members = [];
      while (i < rs.length && rs[i].asked <= start) members.push(rs[i++]);
      const union = new Set(members.flatMap((m) => m.files));
      const dur = wall.at(union.size);
      runs++; cpuS += cpu.at(union.size); sizes.push(members.length);
      if (members.some((m) => !m.ok)) { red++; redMembers += members.length; solo += members.filter((m) => m.ok).length; }
      for (const m of members) waits.push((start + dur * 1000 - m.asked) / 1000);
      free[lane] = start + dur * 1000;
    }
    say(`  pool ×${k} hold ${pad(hold, 2)}m: ${pad(runs, 4)} runs  ${pad(min(cpuS), 8)} core min  (${(100 * (1 - cpuS / actualCpu)).toFixed(0)}% less)  wait median ${pad(min(median(waits)), 5)} min, worst ${min(Math.max(...waits))}`);
    say(`           fixes per run: median ${median(sizes)}, max ${Math.max(...sizes)}; ${red} runs red, holding ${solo} passing fixes that a blame miss would rerun alone`);
  }
}
say(`\n${records.length} verifies matched to fleet jobs; ${unmatched} not found in the jobs snapshot.`);
say('Waits leave out time spent waiting for a fleet node, which the pool would also shrink; today\'s wait includes it.');
writeFileSync(join(opt.out, 'report.txt'), lines.join('\n') + '\n');
