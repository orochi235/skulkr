/**
 * Canceling a live delve or fix run (docs/scour.md "Canceling"): `skulkr scour halt <area>` asks the process holding the
 * area's ledger to end once its current pass or batch is done. The ask names that process's lease, so it reaches no
 * later run of the area and needs no clearing after one that died.
 */
import { withAccount } from './account.mjs';
import { quotaHoldOf } from './quotaGate.mjs';
import { LOCAL } from './quotaStore.mjs';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { ledgerDirOf } from './ledger.mjs';
import { liveScourOf } from './delveLive.mjs';

const haltFileOf = (cfg, area) => join(ledgerDirOf(cfg, area), 'halt.json');
const lockOf = (cfg, area) => join(ledgerDirOf(cfg, area), 'lock');

/** Whether the process holding `area`'s ledger has been asked to end after its current pass or batch. */
export const isHalted = (cfg, area) => {
  const ask = readJson(haltFileOf(cfg, area));
  const lease = leaseAt(lockOf(cfg, area));
  return Boolean(ask && lease && ask.pid === lease.pid && ask.at === lease.at);
};

/** What a run that stopped on a halt says of why. */
export const HALTED = 'canceled';

const USAGE = 'usage: skulkr scour halt <area>… [--clear]';

/** `skulkr scour halt <area>… [--clear]`: asks each area's live delve or fix run to end after its current pass or batch,
 *  or takes the ask back. */
export const haltCommand = (cfg, ids, args, say) => {
  if (ids.length === 0 || ids.some((id) => id.startsWith('-'))) throw new Error(USAGE);
  const leases = ids.map((id) => {
    const lease = leaseAt(lockOf(cfg, id));
    if (!heldAlive(lease) || (lease.does !== 'delve' && lease.does !== 'fix')) throw new Error(`${id} has no live delve or fix run to cancel`);
    if (lease.landing) throw new Error(`${id}'s run is only landing; it has no batch left to cancel`);
    // A run held near a limit, or parked by one, has its batch yet to run, so there is something to cancel.
    const held = quotaHoldOf(withAccount({}, lease.configDir), { quota: true }, { node: LOCAL })
      || liveScourOf(cfg, id)?.jobs.some((j) => j.limitedUntil);
    if (lease.does === 'fix' && lease.max === 1 && !held) throw new Error(`${id}'s fix run has one batch; there is none after it to cancel`);
    return lease;
  });
  for (const [i, id] of ids.entries()) {
    if (args.clear) {
      rmSync(haltFileOf(cfg, id), { force: true });
      say(`${id}: goes on`);
    } else {
      writeJson(haltFileOf(cfg, id), { pid: leases[i].pid, at: leases[i].at });
      say(`${id}: ends after its current ${leases[i].does === 'fix' ? 'batch' : 'pass'}`);
    }
  }
  return ids;
};
