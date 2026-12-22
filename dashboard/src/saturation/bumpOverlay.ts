/** A bump the page has asked for and the listing does not show yet, laid over the listing so its new order shows at once. */
import { useEffect, useState } from 'react';
import type { BumpQueue } from './BumpButtons';
import type { FixQueueRow, QueueBumps } from './saturation.types';

export interface AskedBump {
  readonly queue: BumpQueue;
  readonly ids: readonly string[];
  /** Those of `ids` a drag carried along, ranked but unmarked. */
  readonly keep?: readonly string[];
  /** Asked by a drag below the cut, which orders only the rows there; else it goes above the cut's first row. */
  readonly below?: boolean;
  /** When it was asked, ms: one the listing still does not show after `ASKED_BUMP_MS` is let go. */
  readonly at: number;
}

export const ASKED_BUMP_MS = 90_000;

/** Queue `which`'s bumps drawn with a bolt: those put at the head by hand, not those a drag carried along. */
export const markedBumpsOf = (bumps: QueueBumps, which: 'delve' | 'fix'): readonly string[] =>
  bumps[which].filter((id) => !bumps.kept?.[which].includes(id));

const startsWith = (list: readonly string[], head: readonly string[]) => head.every((id, i) => list[i] === id);

/** Whether `bumps` already shows `asked`, or it is too old to keep. */
export const settledBump = (asked: AskedBump, bumps: QueueBumps, now: number): boolean =>
  now - asked.at > ASKED_BUMP_MS || startsWith(bumps[asked.queue], asked.ids);

/** `ids` moved, in order, to the head of `list` after its first `keep`; any not in it left out. */
const toHead = (list: readonly string[], ids: readonly string[], keep: number): string[] => {
  const asked = new Set(ids);
  const head = list.slice(0, keep);
  const rest = list.slice(keep).filter((id) => !asked.has(id));
  return [...head.filter((id) => !asked.has(id)), ...ids.filter((id) => list.includes(id) && !head.includes(id)), ...rest];
};

/** The listing's queues as they stand once `asked` lands: the delve queue with it after the live run's planned areas,
 *  the fix queue's waiting rows led by it, after those running, and the bumps led by it. One not asked `below` the cut
 *  joins the head of the rows above it (`cut`, the delve queue's, or the fix rows' `run`), where there are any. */
export const withAskedBump = (asked: AskedBump | null, queue: readonly string[], planned: number, fixQueue: readonly FixQueueRow[], bumps: QueueBumps, cut: readonly string[] = []) => {
  if (!asked) return { queue, fixQueue, bumps, cut };
  const lead = [...asked.ids, ...bumps[asked.queue].filter((id) => !asked.ids.includes(id))];
  // As `skulkr scour bump --keep` marks them: a carried row stays marked if it was bumped by hand.
  const kept = bumps.kept?.[asked.queue] ?? [];
  const byHand = bumps[asked.queue].filter((id) => !kept.includes(id));
  const keep = asked.keep ?? [];
  const shownKept = [...kept.filter((id) => !asked.ids.includes(id) || keep.includes(id)), ...keep.filter((id) => !byHand.includes(id) && !kept.includes(id))];
  const shownBumps = { ...bumps, [asked.queue]: lead, kept: { delve: bumps.kept?.delve ?? [], fix: bumps.kept?.fix ?? [], [asked.queue]: shownKept } };
  if (asked.queue === 'delve') {
    const shownCut = asked.below || !cut.length ? cut : [...new Set([...asked.ids, ...cut])];
    return { queue: toHead(queue, asked.ids, planned), fixQueue, bumps: shownBumps, cut: shownCut };
  }
  const running = fixQueue.filter((r) => r.running);
  const waiting = fixQueue.filter((r) => !r.running);
  const order = toHead(waiting.map((r) => r.area), asked.ids, 0);
  const byArea = new Map(waiting.map((r) => [r.area, r]));
  const above = !asked.below && waiting.some((r) => r.run);
  const shown = order.map((id) => (above && asked.ids.includes(id) ? { ...byArea.get(id)!, run: true } : byArea.get(id)!));
  return { queue, fixQueue: [...running, ...shown], bumps: shownBumps, cut };
};

/** The bump the page asked for, kept until `bumps` (the listing's, null while none is read) shows it or it grows too old. */
export function useAskedBump(bumps: QueueBumps | null) {
  const held = useState<AskedBump | null>(null);
  const [asked, setAsked] = held;
  useEffect(() => {
    if (!asked || !bumps) return;
    if (settledBump(asked, bumps, Date.now())) {
      setAsked(null);
      return;
    }
    const t = setTimeout(() => setAsked((was) => (was === asked ? null : was)), asked.at + ASKED_BUMP_MS - Date.now());
    return () => clearTimeout(t);
  }, [asked, bumps, setAsked]);
  return held;
}
