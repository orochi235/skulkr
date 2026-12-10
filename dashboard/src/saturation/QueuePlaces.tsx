import { DoesPill } from './does';
import type { QueuePlace } from './queueCut';
import s from './QueuePlaces.module.css';

const NAME = { delve: 'delve', fix: 'fix' } as const;

const textOf = (p: QueuePlace): string =>
  p.place === 'now' ? (p.queue === 'delve' ? 'delving' : 'fixing') : p.place === 'planned' ? 'delve planned' : `${NAME[p.queue]} #${p.place}`;

const titleOf = (p: QueuePlace): string =>
  p.place === 'now' ? `Its ${NAME[p.queue]} run is live`
    : p.place === 'planned' ? 'A live scour run has still to delve it'
      : `Number ${p.place} in the ${NAME[p.queue]} queue, ${p.above ? 'above the cut: a drain runs it' : 'below the cut'}`;

/** An area's places in the delve and fix queues (`queuePlacesOf`'s), beside its name in the detail panel, as the job
 *  cards' pills: a live run in its kind's color, a queued place in a muted ground of it, dimmed below its queue's cut.
 *  With `onShow`, a click on one shows its queue, scrolled to the area's row; each place names a row its list holds. */
export function QueuePlaces({ places, onShow }: { places: readonly QueuePlace[]; onShow?: (queue: QueuePlace['queue']) => void }) {
  if (places.length === 0) return null;
  return (
    <span className={s.places}>
      {places.map((p) => {
        const pill = <DoesPill key={p.queue} does={p.queue} text={textOf(p)} title={onShow ? `${titleOf(p)} · click to show its row` : titleOf(p)}
          className={[s.place, p.place !== 'now' && s.queued, !p.above && s.below].filter(Boolean).join(' ')} />;
        return onShow ? <button key={p.queue} type="button" className={s.show} onClick={() => onShow(p.queue)}>{pill}</button> : pill;
      })}
    </span>
  );
}
