import type { ReactNode } from 'react';
import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '../icons.gen';
import { toneClassOf, type StatTone } from './HeaderStats';
import { firstDirOf, nextSort, type QueueSort } from './queueOrder';
import s from './ScourQueue.module.css';

/** Sets a queue's order from its head: `head` goes first, in that order (`skulkr scour bump`), those in `keep` only
 *  holding their place, unmarked; rejects with the server's reason. */
export type OrderQueue = (head: readonly string[], keep?: readonly string[]) => Promise<void>;

/** A queue column: its id, its word, whether it holds figures, the icon (`glyph`) or drawn mark (`mark`) its head shows
 *  in place of the word, the top bar's tone for the count it holds, and a control its head shows after its sort button
 *  (`head`), such as a menu choosing what the column holds, and whether its head centers over it (`center`). */
export type QueueColumn = { id: string; label: string; num?: boolean; glyph?: Parameters<typeof icon>[0]; mark?: ReactNode; tone?: StatTone; head?: ReactNode; center?: boolean };

/** A queue's column heads, every one but the place column a sort button cycling ascending, descending and the
 *  queue's own order, the sorted one marked with its direction before its title; a column with a glyph or mark shows it, its word on hover. */
export function QueueHead({ columns, sort, onSort }: {
  columns: readonly QueueColumn[]; sort: QueueSort; onSort: (sort: QueueSort) => void;
}) {
  return (
    <div className={`${s.cells} ${s.columns}`}>
      <span />
      {columns.map((c) => {
        const dir = sort?.column === c.id ? sort.dir : null;
        const marked = Boolean(c.glyph || c.mark);
        const button = (
          <button key={c.id} type="button" className={`${s.sort}${c.num && !c.head ? ` ${s.num}` : ''}${c.center ? ` ${s.centered}` : ''}${dir ? ` ${s.sorted}` : ''}`}
            aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
            aria-label={marked ? c.label : undefined}
            title={`${marked ? `${c.label} · ` : ''}${dir !== null && dir !== firstDirOf(Boolean(c.num)) ? 'Back to queue order' : `Sort by ${c.label.toLowerCase()}`}`}
            onClick={() => onSort(nextSort(sort, c.id, Boolean(c.num)))}>
            {dir === 'asc' ? '↑ ' : dir === 'desc' ? '↓ ' : ''}{c.glyph ? <Icon name={icon(c.glyph)} size={12} className={c.tone ? `${s.headGlyph} ${toneClassOf(c.tone)}` : s.headGlyph} /> : c.mark ? <span className={s.headGlyph}>{c.mark}</span> : c.label}
          </button>
        );
        return c.head ? <span key={c.id} className={`${s.num} ${s.headMenu}`}>{button}{c.head}</span> : button;
      })}
    </div>
  );
}
