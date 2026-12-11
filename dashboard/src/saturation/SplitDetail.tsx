import { useMemo } from 'react';
import { AreaName } from './areaNames';
import type { ListedLedger, SaturationDefect, SaturationLedger, ScourHistoryRow, SplitMove } from './saturation.types';
import { useWholeLedgers } from './useWholeLedgers';
import l from './LedgerDetail.module.css';
import s from './SplitDetail.module.css';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** What became of the parent or donor: retired into its parts, kept with fewer files, or unknown from an old line. */
const fateOf = (r: ScourHistoryRow): string | null => {
  if (r.retired === undefined) return null;
  if (!r.moved) return `${r.area} set aside`;
  return r.retired ? `${r.area} retired, holding no files now` : `${r.area} kept its other files`;
};

/** `SplitDetail` for `row`, its parts' standing ledgers asked for whole by `urlOf` for their defects' claims. */
export function SplitPick({ row, listed, urlOf, onPick, onPickDefect }: {
  row: ScourHistoryRow; listed: readonly ListedLedger[]; urlOf: ((ids: readonly string[]) => string) | null;
  onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
}) {
  const ids = useMemo(() => (row.parts ?? []).filter((p) => listed.some((x) => x.id === p)), [row, listed]);
  const whole = useWholeLedgers(urlOf, ids, listed) ?? [];
  return <SplitDetail row={row} ledgers={whole} onPick={onPick} onPickDefect={onPickDefect} />;
}

/**
 * The detail panel for a History row of a split or a carry: who gave what to whom. Each part lists the files that moved
 * into it (a carry's; a split's part holds all of its own) and each defect as it was numbered in the donor and is now,
 * with its claim where the part's ledger still stands. A part's name picks it; a defect's ids pick it in that ledger.
 */
export function SplitDetail({ row, ledgers, onPick, onPickDefect }: {
  row: ScourHistoryRow;
  /** The parts' ledgers, whole, where they stand (`useWholeLedgers`). */
  ledgers: readonly SaturationLedger[];
  onPick: (id: string) => void;
  onPickDefect: (area: string, id: string) => void;
}) {
  const donor = row.area ?? row.ledger ?? '?';
  const moves = row.moves ?? (row.parts ?? []).map((to): SplitMove => ({ to, defects: [] }));
  const defects = moves.reduce((n, m) => n + m.defects.length, 0);
  const when = row.ended ?? row.started;
  const fate = fateOf(row);
  return (
    <section className={l.detail} aria-label={`${row.moved ? 'carry' : 'split'} of ${donor}`}>
      <header className={l.head}>
        <h2 className={l.title}>
          {row.moved ? 'Carried ' : 'Split '}
          <button type="button" className={s.area} onClick={() => onPick(donor)}><AreaName id={donor} /></button>
          {' → '}
          {moves.map((m, i) => (
            <span key={m.to}>{i > 0 && ', '}<button type="button" className={s.area} onClick={() => onPick(m.to)}><AreaName id={m.to} /></button></span>
          ))}
        </h2>
        <p className={l.facts}>
          {when ? new Date(when).toLocaleString() : 'when unknown'}
          {row.commit && <> · its ledger at <code>{row.commit.slice(0, 10)}</code></>}
          {` · ${plural(defects, 'defect')} moved`}
          {fate && ` · ${fate}`}
          {row.movesDerived && ' · read back from the ledgers, not recorded'}
        </p>
      </header>
      <div className={`${l.scroll} ${s.moves}`}>
        {moves.map((m) => <MoveTo key={m.to} move={m} carry={row.moved === true} ledger={ledgers.find((x) => x.id === m.to) ?? null} onPick={onPick} onPickDefect={onPickDefect} />)}
      </div>
    </section>
  );
}

/** One part's share: its files, then its defects as `D<n> → D<m>` with each one's severity and claim. */
function MoveTo({ move, carry, ledger, onPick, onPickDefect }: {
  move: SplitMove; carry: boolean; ledger: SaturationLedger | null;
  onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
}) {
  const byId = new Map<string, SaturationDefect>((ledger?.defects ?? []).map((d) => [d.id, d]));
  const files = move.files;
  return (
    <section className={s.move} aria-label={`into ${move.to}`}>
      <h3 className={s.to}>
        <button type="button" className={s.area} onClick={() => onPick(move.to)}><AreaName id={move.to} /></button>
        <span className={s.counts}>
          {files ? plural(files.length, 'file') : carry ? 'files not recorded' : `${ledger ? plural(ledger.files, 'file') : 'its own files'}`}
          {` · ${plural(move.defects.length, 'defect')}`}
        </span>
      </h3>
      {files && files.length > 0 && (
        <ul className={s.files}>{files.map((f) => <li key={f}>{f}</li>)}</ul>
      )}
      {move.defects.length > 0 && (
        <table className={s.defects}>
          <tbody>
            {move.defects.map((d) => {
              const now = byId.get(d.to);
              return (
                <tr key={d.to}>
                  <td className={s.ids}>
                    <button type="button" className={s.idPick} disabled={!ledger} title={ledger ? `Show ${d.to} in ${move.to}` : `${move.to} has no ledger now`} onClick={() => onPickDefect(move.to, d.to)}>
                      {d.from} → {d.to}
                    </button>
                  </td>
                  <td className={s.severity}>{now?.severity ?? ''}</td>
                  <td className={s.claim}>{now?.claim ?? ''}{now?.where && <span className={s.where}> {now.where}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
