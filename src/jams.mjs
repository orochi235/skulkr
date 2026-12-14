/**
 * Jams: landings stuck on each other, read from the locks on disk (README "Jams"). Each process waiting for a lock is an
 * edge to the process holding it: the merge lock (`merge.lock`, its waiters in `merge.lock.waiting/`), the tenant's
 * fleet gate (`fleet.mjs`), and a train's riders waiting on their leader. A cycle is a deadlock, which no wait ends; a
 * lock held past `saturate.jamHoldMin` minutes is a long hold, worth a look. A queue with items above its cut, not
 * paused, and no drain live is stalled: nothing will take them.
 */
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fleetDir, readFleet } from './fleet.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { mergeLock } from './runs.mjs';
import { QUEUE_KINDS, cutOf, liveDrainOf } from './scourCut.mjs';
import { fixQueueOf } from './scourFixQueue.mjs';
import { isPaused } from './scourPause.mjs';
import { trainOf } from './scourTrain.mjs';

const live = (dir) => {
  try {
    return readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => leaseAt(join(dir, n))).filter(heldAlive);
  } catch { return []; }
};

const whoOf = (r) => r.label ?? (r.round !== undefined ? `round ${r.round}` : r.saturate ? `the landing of ${r.saturate}` : 'a process');

/** The locks as `{ lock, holder: { pid, who, at }, waiters: [{ pid, who }] }`, held ones only. */
export const locksIn = (cfg) => {
  const merge = leaseAt(mergeLock(cfg.state));
  const gateDir = fleetDir(cfg.name);
  const gate = leaseAt(join(gateDir, 'gate.lease'));
  const train = trainOf(cfg);
  const of = (r) => ({ pid: r.pid, who: whoOf(r), at: r.at });
  return [
    heldAlive(merge) && { lock: 'the merge lock', holder: of(merge), waiters: live(`${mergeLock(cfg.state)}.waiting`).map(of) },
    heldAlive(gate) && { lock: 'the fleet gate', holder: of(gate), waiters: live(join(gateDir, 'waiting')).map(of) },
    train && !train.open && { lock: `${train.leader?.area}'s landing train`, holder: { pid: train.pid, who: `${train.leader?.area}'s landing`, at: train.at }, waiters: (train.riders ?? []).filter(heldAlive).map((r) => ({ pid: r.pid, who: `${r.area}'s landing` })) },
  ].filter(Boolean);
};

/** `locks`' jams: `{ kind: 'deadlock', cycle: [{ pid, who, waitsFor }] }` for each cycle, and `{ kind: 'long', lock,
 *  holder, minutes }` for each lock held past `holdMin` minutes at `now`. */
export const jamsOf = (locks, { holdMin, now = Date.now() }) => {
  const edges = new Map();
  const names = new Map();
  for (const l of locks) {
    names.set(l.holder.pid, l.holder.who);
    for (const w of l.waiters) {
      if (w.pid === l.holder.pid) continue;
      names.set(w.pid, names.get(w.pid) ?? w.who);
      edges.set(w.pid, [...(edges.get(w.pid) ?? []), { pid: l.holder.pid, lock: l.lock }]);
    }
  }
  const cycles = [];
  const seen = new Set();
  for (const start of edges.keys()) {
    const path = [];
    const walk = (pid) => {
      const at = path.findIndex((p) => p.pid === pid);
      if (at >= 0) {
        const cycle = path.slice(at);
        const key = cycle.map((p) => p.pid).sort().join(',');
        if (!seen.has(key)) { seen.add(key); cycles.push(cycle); }
        return;
      }
      for (const e of edges.get(pid) ?? []) {
        path.push({ pid, who: names.get(pid), waitsFor: e.lock });
        walk(e.pid);
        path.pop();
      }
    };
    walk(start);
  }
  const long = locks.filter((l) => l.holder.at && now - Date.parse(l.holder.at) > holdMin * 60_000)
    .map((l) => ({ kind: 'long', lock: l.lock, holder: l.holder, minutes: Math.round((now - Date.parse(l.holder.at)) / 60_000) }));
  return [...cycles.map((cycle) => ({ kind: 'deadlock', cycle })), ...long];
};

/** `{ kind: 'stalled', queue, waiting }` for each queue with items above its cut, not paused, and no drain live. */
export const stalledIn = (cfg) => QUEUE_KINDS
  // The fix cut keeps areas the queue has since dropped until its drain prunes them.
  .map((queue) => ({ queue, waiting: (queue === 'fix' ? cutOf(cfg, queue).filter((id) => fixQueueOf(cfg).includes(id)) : cutOf(cfg, queue)).length }))
  .filter(({ queue, waiting }) => waiting > 0 && !isPaused(cfg, queue) && liveDrainOf(cfg, queue) === null)
  .map((s) => ({ kind: 'stalled', ...s }));

/** The jams in `cfg`'s tenant now. */
export const jamsIn = (cfg, now = Date.now()) => [...jamsOf(locksIn(cfg), { holdMin: cfg.saturate.jamHoldMin ?? 120, now }), ...stalledIn(cfg)];

/** A jam as one line. */
export const jamLine = (j) => (j.kind === 'stalled'
  ? `jam: the ${j.queue} queue has ${j.waiting} above its cut and no drain; \`skulkr scour ${j.queue === 'fix' ? 'fix --queue' : j.queue === 'delve' ? 'run --cut' : 'split --queue'}\` starts one`
  : j.kind === 'deadlock'
  ? `jam: deadlock: ${j.cycle.map((p) => `${p.who} (pid ${p.pid}) waits for ${p.waitsFor}`).join(', held by ')}, held by ${j.cycle[0].who}; end one of them`
  : `jam: ${j.lock} held ${j.minutes} min by ${j.holder.who} (pid ${j.holder.pid})`);
