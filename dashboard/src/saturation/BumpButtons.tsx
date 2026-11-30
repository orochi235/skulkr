import { Button } from '@weasel-js/ui/components/Button';
import { useState } from 'react';
import type { FixQueueRow, SaturationLedger } from './saturation.types';
import s from './BumpButtons.module.css';

export type BumpQueue = 'delve' | 'fix';

/** Puts an area at the head of a queue; rejects with the server's reason. */
export type BumpArea = (id: string, queue: BumpQueue) => Promise<void>;

/** What the buttons read of an area: its ledger, or for one with none yet its id alone. */
export type BumpTarget = Pick<SaturationLedger, 'area' | 'running' | 'stopped'>;

/** Why a queue's button is off for `ledger`, or null when it can bump: a live run holds it, it heads that queue
 *  already, or (delve) the stop rule took it out of the queue. */
export const bumpBlockOf = (ledger: BumpTarget, queue: readonly string[], fixQueue: readonly FixQueueRow[]): Record<BumpQueue, string | null> => {
  const id = ledger.area;
  const fixing = ledger.running?.does === 'fix';
  const delving = ledger.running !== null && !fixing;
  return {
    delve: delving ? 'Delving now' : queue[0] === id ? 'First in the delve queue' : !queue.includes(id) ? `Not in the delve queue${ledger.stopped ? `: ${ledger.stopped}` : ''}` : null,
    fix: fixing ? 'Fixing now' : fixQueue.find((r) => !r.running)?.area === id ? 'First in the fix queue' : null,
  };
};

const LABEL: Record<BumpQueue, string> = { delve: 'Scour', fix: 'Fix' };
const TITLE: Record<BumpQueue, string> = { delve: 'Delve this area next', fix: 'Fix this area next, queuing it if it isn\'t' };

const BOTH: readonly BumpQueue[] = ['delve', 'fix'];

/** The detail panel's Scour and Fix buttons, each putting the area first in its queue; `queues` limits them (an area
 *  with no ledger has nothing to fix). */
export function BumpButtons({ ledger, queue, fixQueue, onBump, queues = BOTH }: {
  ledger: BumpTarget; queue: readonly string[]; fixQueue: readonly FixQueueRow[]; onBump: BumpArea; queues?: readonly BumpQueue[];
}) {
  const [busy, setBusy] = useState<BumpQueue | null>(null);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const block = bumpBlockOf(ledger, queue, fixQueue);
  const press = (which: BumpQueue) => {
    setBusy(which);
    setError(null);
    onBump(ledger.area, which).catch((e: Error) => setError({ id: ledger.area, text: e.message })).finally(() => setBusy(null));
  };
  return (
    <div className={s.bumps}>
      {queues.map((which) => (
        <Button key={which} size="sm" variant="ghost" loading={busy === which} disabled={busy !== null || block[which] !== null}
          title={block[which] ?? TITLE[which]} onClick={() => press(which)}>
          {LABEL[which]}
        </Button>
      ))}
      {error?.id === ledger.area && <span className={s.error} role="alert">{error.text}</span>}
    </div>
  );
}
