/**
 * The fleet queue: one batch gate at a time per tenant, across every run of it however started, since a gate is a
 * suite-sized fleet run; each tenant queues in its own directory, so one tenant's gate never waits on another's
 * (Mike, 2026-12-07). A lease (`lease.mjs`) holds the gate; a run waiting for it leaves a ticket,
 * and the oldest live ticket takes the lease next, so rounds take the fleet in the order they reached it.
 *
 *   <dir>/gate.lease            the holder: { pid, at, tenant, round }
 *   <dir>/waiting/<ticket>.json  each waiting run, named so they sort oldest first; a dead pid's is cleared
 */
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { sleep } from './after.mjs';
import { heldAlive, leaseAt, takeLease } from './lease.mjs';

/** Tenant `tenant`'s fleet queue directory, under `SKULKR_FLEET`, else `~/.local/state/skulkr/fleet`. */
export const fleetDir = (tenant, env = process.env) => join(env.SKULKR_FLEET ?? join(homedir(), '.local', 'state', 'skulkr', 'fleet'), tenant);

const leasePath = (dir) => join(dir, 'gate.lease');
const waitingDir = (dir) => join(dir, 'waiting');

/** The live tickets, oldest first, as `{ file, pid, at, ...about }`; a dead holder's ticket is deleted. */
const tickets = (dir) => {
  let names;
  try {
    names = readdirSync(waitingDir(dir)).filter((n) => n.endsWith('.json')).sort();
  } catch {
    return [];
  }
  return names.flatMap((name) => {
    const file = join(waitingDir(dir), name);
    const t = leaseAt(file);
    if (heldAlive(t)) return [{ file, ...t }];
    // A half-written ticket reads as undefined; only one naming a dead pid is cleared.
    if (t) rmSync(file, { force: true });
    return [];
  });
};

const about = ({ file: _file, pid: _pid, ...rest }) => rest;

/** Who holds the gate (`{ tenant, round, at }` or null) and who waits for it, oldest first. */
export const readFleet = (dir) => {
  const held = leaseAt(leasePath(dir));
  return { holder: heldAlive(held) ? about(held) : null, waiting: tickets(dir).map(about) };
};

/** A gate this process took ahead of its batch (`handFleetToGate`), for its next `waitForFleet` to take as its own. */
let handed = null;

/**
 * Hands `release`, the gate this process holds, to its next `waitForFleet`, which answers it at once: a landing train
 * takes the gate while it still boards, so riders join for as long as another tenant's gate runs. Answers a release
 * that frees the gate if no `waitForFleet` took it.
 */
export const handFleetToGate = (release) => {
  handed = release;
  return () => {
    if (handed !== release) return;
    handed = null;
    release();
  };
};

/**
 * Frees a gate `handFleetToGate` holds for this process's next wait, which then waits for it in turn again. A landing
 * calls it before it waits for the merge lock: a gate held while waiting for that lock deadlocks against a landing
 * holding the lock and waiting for the gate (weasel's 398 and 412, 2026-12-08).
 */
export const freeHandedFleet = () => {
  if (!handed) return;
  const release = handed;
  handed = null;
  release();
};

/**
 * Waits for the gate, in turn, and answers its `release`. `who` (`{ tenant, round }`) is recorded in the ticket and
 * the lease. `onWait({ holder, ahead })` hears that it waits, with what is ahead of it, and again whenever the holder
 * changes.
 */
/** @param {string} dir @param {object} who @param {{ pollMs?: number, onWait?: (q: { holder: any, ahead: any[] }) => void }} [opts] */
export const waitForFleet = async (dir, who, { pollMs = 15_000, onWait } = {}) => {
  if (handed) {
    const release = handed;
    handed = null;
    return release;
  }
  const at = new Date();
  const mine = join(waitingDir(dir), `${String(at.getTime()).padStart(15, '0')}-${process.pid}-${Math.random().toString(36).slice(2, 8)}.json`);
  const ticket = JSON.stringify({ pid: process.pid, at: at.toISOString(), ...who });
  let heard;
  try {
    for (;;) {
      let queue = tickets(dir);
      if (!queue.some((t) => t.file === mine)) {
        mkdirSync(waitingDir(dir), { recursive: true });
        writeFileSync(mine, ticket);
        queue = tickets(dir);
      }
      const release = queue[0]?.file === mine ? takeLease(leasePath(dir), who) : undefined;
      if (release) return release;
      const holder = readFleet(dir).holder;
      const key = JSON.stringify(holder);
      if (key !== heard) {
        heard = key;
        onWait?.({ holder, ahead: queue.slice(0, queue.findIndex((t) => t.file === mine)).map(about) });
      }
      await sleep(pollMs);
    }
  } finally {
    rmSync(mine, { force: true });
  }
};

/**
 * The gate a new job of `role` waits behind, or null: while any gate runs, no new review starts, since a gate is a
 * suite-sized fleet run and the runner's queue has no priorities. Fixers and verify steps go on.
 */
export const gateAhead = (role, dir) => (role === 'review' ? readFleet(dir).holder : null);
