import { useMemo, type PointerEvent, type ReactNode } from 'react';
import { DefectCallout, useDefectCallout } from './DefectCallout';
import { statesOf } from './fixStatus';
import type { TableRow } from './LedgerDetail';

/** The row under `target`, by the key its id cell carries (`data-row`), or null where there is none, or over a part of
 *  it with a tooltip of its own. */
const rowKeyAt = (target: EventTarget): string | null => {
  if (!(target instanceof Element) || target.closest('[title], [data-tip]')) return null;
  return target.closest('tr')?.querySelector<HTMLElement>('[data-row]')?.dataset.row ?? null;
};

/** The defects table (`children`), a hovered row showing the callout its tiles show on the charts. Its state is kept
 *  here, so a moving pointer redraws the callout and not the table. */
export function DefectRows({ rows, children }: { rows: readonly TableRow[]; children: ReactNode }) {
  const { hostEvents, traced, setTraced, at } = useDefectCallout<HTMLDivElement>();
  const byKey = useMemo(() => new Map(rows.map((r) => [r.id, r])), [rows]);
  const row = traced ? byKey.get(traced) : undefined;
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => { setTraced(rowKeyAt(e.target)); hostEvents.onPointerMove(e); };
  return (
    <div {...hostEvents} onPointerMove={onPointerMove}>
      {children}
      {row && <DefectCallout ledger={row.of} states={statesOf(row.of)} id={row.d.id} at={at} />}
    </div>
  );
}
