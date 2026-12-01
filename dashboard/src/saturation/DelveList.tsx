import { ItemList, type ItemListRow } from '@weasel-js/ui/components/ItemList';
import type { ReactNode } from 'react';
import { linesText, usd } from './format';
import { KlocTint } from './KlocTint';
import { DRAIN_ROW, delveSidesOf } from './queueCut';
import { BumpMark, StatusMarks, placeClassFor } from './queueMarks';
import { sortedRows, type QueueSort } from './queueOrder';
import { QueueHead, type OrderQueue } from './QueueRows';
import type { ListedLedger } from './saturation.types';
import { SpotGlyph } from './SpotGlyph';
import { useQueueCut, type RunAreas } from './useQueueCut';
import s from './ScourQueue.module.css';
import f from './QueueCut.module.css';

const DELVE_COLUMNS = [{ id: 'area', label: 'Area' }, { id: 'defects', label: 'Defects', num: true }];

/** A queued area's row's hover text: its next defect's price where its ledger has one, else that it is ranked at the
 *  project's opening price. */
export const queueTitleOf = (id: string, ledger: ListedLedger | undefined): string =>
  ledger && ledger.occasions >= 2 && ledger.nextUsd !== null
    ? `${id}: next defect ≈ ${usd(ledger.nextUsd)}${ledger.priceBy === 'kloc' ? ' per defect/kloc' : ''}`
    : `${id}: under two passes, ranked at the opening price`;

/** A live delve's status: the pass under way of its most. */
export const delvingText = (l: ListedLedger): string => `pass ${l.occasions + 1}/${l.running?.max ?? '?'}`;

/**
 * The delve queue as an `ItemList`: a status row for the delve drain, the live delves, the areas live `scour run`s have
 * planned, then the queued areas, split by a cut the drain delves the areas above (docs/scour.md "Delve queue cut").
 * Dragging the cut down delves more, up fewer; a queued row drags across it too, and one dropped below it is bumped.
 */
export function DelveList({ queue, planned, cut, delving, ledgers, bumped, spotted, picked, onPick, sort, onSort, onOrder, onRun, drain }: {
  queue: readonly string[]; planned: number; cut: readonly string[]; delving: readonly ListedLedger[]; ledgers: readonly ListedLedger[];
  bumped: readonly string[]; spotted: readonly string[]; picked: string | null; onPick: (id: string) => void;
  sort: QueueSort; onSort: (sort: QueueSort) => void; onOrder: OrderQueue | undefined; onRun: RunAreas | undefined;
  /** The live delve drain's pid, null when none runs. */
  drain: number | null;
}) {
  const sides = delveSidesOf(queue, planned, cut);
  const lead = [DRAIN_ROW, ...delving.map((l) => l.id), ...sides.planned];
  const { queued, error, listProps, rowProps, dragging } = useQueueCut({ run: sides.run, rest: sides.rest, lead, onRun, onOrder, onPick, sort });
  if (queue.length === 0 && delving.length === 0 && drain === null) return <p className={s.empty}>Nothing to delve: every area has stopped or is held.</p>;
  const byArea = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const shown = sortedRows(queued, sort, (id, c) => (c === 'area' ? id : byArea.get(id)?.distinct));
  const cells = (place: ReactNode, area: ReactNode, figure: ReactNode, title?: string, live = false) => (
    <span className={`${s.cells} ${f.cells}${live ? ` ${s.live}` : ''}`} title={title}>
      <span className={`${s.num} ${s.place}`}>{place}</span>{area}{figure}
    </span>
  );
  const areaCell = (id: string) => {
    const ledger = byArea.get(id);
    return (
      <span className={`${s.area} ${s.sized}`}>
        {spotted.includes(id) ? <SpotMark /> : bumped.includes(id) && <BumpMark />}<span className={s.name}>{id}</span><StatusMarks ledger={ledger} />
        {ledger?.lines != null && <KlocTint lines={ledger.lines} className={s.size}>({linesText(ledger.lines)})</KlocTint>}
      </span>
    );
  };
  const defects = (id: string) => <span className={s.num}>{byArea.get(id)?.distinct ?? '–'}</span>;
  const items: ItemListRow[] = [
    {
      id: DRAIN_ROW, muted: drain === null,
      label: cells('', <span className={s.area}>delve drain</span>, <span className={`${s.num} ${drain === null ? s.place : s.fixing}`}>{drain === null ? 'idle' : `running · pid ${drain}`}</span>, undefined, true),
    },
    ...delving.map((l): ItemListRow => ({
      id: l.id, selected: l.id === picked,
      label: cells('▸', <span className={s.area}>{l.id}</span>, <span className={`${s.num} ${s.fixing}`}>{delvingText(l)}</span>, `${l.id}: delving now`, true),
    })),
    ...sides.planned.map((id): ItemListRow => ({
      id, selected: id === picked,
      label: cells('·', areaCell(id), defects(id), `${queueTitleOf(id, byArea.get(id))}; planned by a live scour run`),
    })),
    ...shown.map((id): ItemListRow => {
      const i = queued.indexOf(id);
      return { id, selected: id === picked, dragging: dragging(id), label: cells(i + 1, areaCell(id), defects(id), queueTitleOf(id, byArea.get(id))), ...rowProps(id, i) };
    }),
  ];
  return (
    <div className={`${s.scroll} ${s.oneFigure} ${placeClassFor(queued.length)}`}>
      <QueueHead columns={DELVE_COLUMNS} sort={sort} onSort={onSort} />
      {error && <p className={s.error} role="alert">{error}</p>}
      <ItemList
        {...listProps}
        className={f.list}
        rows={items}
        selectionMode="single"
        containerProps={{ 'aria-label': 'Delve queue' }}
        onAction={(id) => id !== DRAIN_ROW && onPick(id)}
      />
    </div>
  );
}

/** A row a landed spot fix bumped: a radio button, the map's spot-fix mark, before its area. */
function SpotMark() {
  return (
    <span className={s.bumped} title="Bumped by a landed spot fix" role="img" aria-label="bumped by a spot fix">
      <SpotGlyph />
    </span>
  );
}
