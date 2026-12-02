import type { QueuePlace } from './queueCut';
import s from './QueuePlaces.module.css';

const NAME = { delve: 'delve', fix: 'fix' } as const;

const textOf = (p: QueuePlace): string =>
  p.place === 'now' ? (p.queue === 'delve' ? 'delving' : 'fixing') : p.place === 'planned' ? 'delve planned' : `${NAME[p.queue]} #${p.place}`;

const titleOf = (p: QueuePlace): string =>
  p.place === 'now' ? `Its ${NAME[p.queue]} run is live`
    : p.place === 'planned' ? 'A live scour run has still to delve it'
      : `Number ${p.place} in the ${NAME[p.queue]} queue, ${p.above ? 'above the cut: a drain runs it' : 'below the cut'}`;

/** An area's places in the delve and fix queues (`queuePlacesOf`'s), beside its name in the detail panel; one a drain
 *  takes is marked. */
export function QueuePlaces({ places }: { places: readonly QueuePlace[] }) {
  if (places.length === 0) return null;
  return (
    <span className={s.places}>
      {places.map((p) => (
        <span key={p.queue} className={`${s.place}${p.above ? ` ${s.above}` : ''}`} title={titleOf(p)}>{textOf(p)}</span>
      ))}
    </span>
  );
}
