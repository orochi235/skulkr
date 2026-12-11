import { useEffect, useMemo, useState } from 'react';
import { AreaName } from './areaNames';
import type { ListedLedger, MoveWhy, SaturationDefect, SaturationLedger, ScourHistoryRow, SplitMove } from './saturation.types';
import { useWholeLedgers } from './useWholeLedgers';
import { SplitWhy } from './SplitWhy';
import { SplitByDir } from './SplitByDir';
import l from './LedgerDetail.module.css';
import { CommitLink } from './CommitLink';
import s from './SplitDetail.module.css';

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/** The lines `move` moved, or null where its files' lines are not known. */
const linesOf = (move: SplitMove): number | null => (move.fileLines ? Object.values(move.fileLines).reduce((a, b) => a + b, 0) : null);

/** How much `moves` moved, as the header says it: files, lines where known, and defects. */
const movedText = (moves: readonly SplitMove[]): string => {
  const files = moves.reduce((n, m) => n + (m.files?.length ?? 0), 0);
  const lines = moves.map(linesOf);
  const known = lines.every((n) => n !== null);
  const defects = moves.reduce((n, m) => n + m.defects.length, 0);
  return [
    ...(files ? [plural(files, 'file')] : []),
    ...(files && known ? [plural(lines.reduce<number>((a, b) => a + (b ?? 0), 0), 'line')] : []),
    plural(defects, 'defect'),
  ].join(', ') + ' moved';
};

/** What became of the parent or donor: retired into its parts, kept with fewer files, or unknown from an old line. */
const fateOf = (r: ScourHistoryRow): string | null => {
  if (r.retired === undefined) return null;
  if (!r.moved) return `${r.area} set aside`;
  return r.retired ? `${r.area} retired, holding no files now` : `${r.area} kept its other files`;
};

/** What `whyUrlFor` asks with, for a row it can ask about. */
type WhyAsk = (row: { area: string; commit: string; when: string; files: readonly string[] }) => string;

/** `row`'s why: its own, else asked of `whyOf` for a line recorded without one; null until it answers or where it cannot. */
function useWhy(row: ScourHistoryRow, whyOf: WhyAsk | null): MoveWhy | null {
  const area = row.area ?? row.ledger;
  const when = row.ended ?? row.started;
  const url = row.cause || !whyOf || !area || !row.commit || !when ? null
    : whyOf({ area, commit: row.commit, when, files: (row.moves ?? []).flatMap((m) => m.files ?? []) });
  const [answer, setAnswer] = useState<{ url: string; why: MoveWhy } | null>(null);
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    void fetch(url)
      .then((res) => (res.ok ? res.json() as Promise<MoveWhy> : Promise.reject(new Error(String(res.status)))))
      .then((why) => { if (live) setAnswer({ url, why }); })
      // Left unanswered, the panel says the line recorded no why.
      .catch(() => {});
    return () => { live = false; };
  }, [url]);
  return row.cause ?? (answer?.url === url ? answer.why : null);
}

/** `SplitDetail` for `row`, its parts' standing ledgers asked for whole by `urlOf` for their defects' claims, and its why
 *  asked of `whyOf` where its line recorded none. */
export function SplitPick({ row, listed, urlOf, whyOf, onPick, onPickDefect }: {
  row: ScourHistoryRow; listed: readonly ListedLedger[]; urlOf: ((ids: readonly string[]) => string) | null; whyOf: WhyAsk | null;
  onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
}) {
  const ids = useMemo(() => (row.parts ?? []).filter((p) => listed.some((x) => x.id === p)), [row, listed]);
  const whole = useWholeLedgers(urlOf, ids, listed) ?? [];
  const why = useWhy(row, whyOf);
  return <SplitDetail row={why && !row.cause ? { ...row, cause: why } : row} ledgers={whole} onPick={onPick} onPickDefect={onPickDefect} />;
}

/**
 * The detail panel for a History row of a split or a carry: who gave what to whom, what started it, and why the
 * areas were cut that way (`SplitWhy`). Each part lists the files that moved into it with their lines, and each defect
 * as it was numbered in the donor and is now, with its claim where the part's ledger still stands. A part's name picks it; a defect's ids pick it in that ledger.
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
          {row.by ? ` · started by ${row.by}` : ' · what started it was not recorded'}
          {` · ${movedText(moves)}`}
          {fate && ` · ${fate}`}
          {row.movesDerived && ' · read back from the ledgers, not recorded'}
        </p>
      </header>
      <div className={`${l.scroll} ${s.moves}`}>
        {row.cause ? <SplitWhy why={row.cause} from={row.commit} onPick={onPick} />
          : <p className={s.rule}>This line did not record why it moved.{row.commit && <> The donor's ledger was at <CommitLink sha={row.commit} />.</>}</p>}
        <SplitByDir moves={moves} donor={donor} carry={row.moved === true} onPick={onPick} />
        {moves.map((m) => <MoveTo key={m.to} move={m} carry={row.moved === true} ledger={ledgers.find((x) => x.id === m.to) ?? null} onPick={onPick} onPickDefect={onPickDefect} />)}
      </div>
    </section>
  );
}

/** One part's share: its files with their lines, then its defects as `D<n> → D<m>` with each one's severity and claim. */
function MoveTo({ move, carry, ledger, onPick, onPickDefect }: {
  move: SplitMove; carry: boolean; ledger: SaturationLedger | null;
  onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
}) {
  const byId = new Map<string, SaturationDefect>((ledger?.defects ?? []).map((d) => [d.id, d]));
  const files = move.files;
  const lines = linesOf(move);
  return (
    <section className={s.move} aria-label={`into ${move.to}`}>
      <h3 className={s.to}>
        <button type="button" className={s.area} onClick={() => onPick(move.to)}><AreaName id={move.to} /></button>
        <span className={s.counts}>
          {files ? plural(files.length, 'file') : carry ? 'files not recorded' : `${ledger ? plural(ledger.files, 'file') : 'its own files'}`}
          {files && lines !== null && `, ${plural(lines, 'line')}`}
          {` · ${plural(move.defects.length, 'defect')}`}
        </span>
      </h3>
      {files && files.length > 0 && (
        <table className={s.fileLines}>
          <tbody>
            {files.map((f) => <tr key={f}><td className={s.n}>{move.fileLines ? (move.fileLines[f] ?? 0).toLocaleString('en-US') : ''}</td><td className={s.path}>{f}</td></tr>)}
          </tbody>
        </table>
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
