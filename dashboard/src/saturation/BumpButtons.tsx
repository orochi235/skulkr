import { Button } from '@weasel-js/ui/components/Button';
import { Checkbox } from '@weasel-js/ui/components/Checkbox';
import { useState } from 'react';
import type { FixQueueRow, SaturationLedger } from './saturation.types';
import s from './BumpButtons.module.css';

export type BumpQueue = 'delve' | 'fix';

/** Puts areas at the head of a queue, in the order given; rejects with the server's reason. */
export type BumpArea = (ids: readonly string[], queue: BumpQueue) => Promise<void>;

/** Sets an area's tier, `off` to ignore it, `normal` to take it back (README "Tiers"); rejects with the server's reason. */
export type TierArea = (id: string, tier: 'normal' | 'off') => Promise<void>;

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
export function BumpButtons({ ledger, queue, fixQueue, onBump, queues = BOTH, tier = 'normal', onTier }: {
  ledger: BumpTarget; queue: readonly string[]; fixQueue: readonly FixQueueRow[]; onBump: BumpArea; queues?: readonly BumpQueue[];
  /** The area's tier, and what sets it, for the Ignore checkbox after the buttons; without `onTier`, no checkbox. */
  tier?: string | undefined; onTier?: TierArea;
}) {
  // Each ask holds the area it was made for: the panel keeps this instance when it moves to another area.
  const [asks, setAsks] = useState<ReadonlyMap<string, BumpQueue | 'tier'>>(new Map());
  const busy = asks.get(ledger.area) ?? null;
  const settle = (id: string) => setAsks((now) => {
    const next = new Map(now);
    next.delete(id);
    return next;
  });
  const start = (id: string, which: BumpQueue | 'tier') => setAsks((now) => new Map(now).set(id, which));
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const block = bumpBlockOf(ledger, queue, fixQueue);
  const press = (which: BumpQueue) => {
    const id = ledger.area;
    start(id, which);
    setError(null);
    onBump([id], which).catch((e: Error) => setError({ id, text: e.message })).finally(() => settle(id));
  };
  // The tier asked for, shown until the listing catches up with it (or the ask fails).
  const [asked, setAsked] = useState<{ id: string; off: boolean } | null>(null);
  const shownOff = asked?.id === ledger.area && asked.off !== (tier === 'off') ? asked.off : tier === 'off';
  const ignore = (on: boolean) => {
    const id = ledger.area;
    start(id, 'tier');
    setError(null);
    setAsked({ id, off: on });
    onTier!(id, on ? 'off' : 'normal').catch((e: Error) => { setAsked(null); setError({ id, text: e.message }); }).finally(() => settle(id));
  };
  return (
    <div className={s.bumps}>
      {queues.map((which) => (
        <Button key={which} size="sm" variant="ghost" className={s.button} loading={busy === which} disabled={busy !== null || block[which] !== null}
          title={block[which] ?? TITLE[which]} onClick={() => press(which)}>
          {LABEL[which]}
        </Button>
      ))}
      {onTier && (
        <Checkbox isSelected={shownOff} disabled={busy !== null} onChange={ignore}>
          <span title="Tier off: no delve or fix queue takes it; a run named for it still does">Ignore</span>
        </Checkbox>
      )}
      {error?.id === ledger.area && <span className={s.error} role="alert">{error.text}</span>}
    </div>
  );
}
