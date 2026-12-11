import { TILE_H } from './delveGeometry';
import { Tile } from './DelveTile';
import { StackFold, StackRefold, stackPiecesOf } from './StackFold';
import type { SaturationDefect } from './saturation.types';
import s from './DelveChart.module.css';

/** The defects no pass of the ledger saw, carried in from another area or found outside a pass, by id. */
export const unsightedOf = (defects: readonly SaturationDefect[]): SaturationDefect[] =>
  defects.filter((d) => !d.seenAt.length).sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));

/** An unsighted defect's tile title: where it came from, and its claim. */
export const carriedTitleOf = (d: SaturationDefect): string =>
  `${d.id}, ${d.carried ? `carried in from ${d.carried.area} ${d.carried.id}` : d.onlyBy ? `found outside a pass by ${d.onlyBy}` : 'seen in no pass'} · ${d.claim}`;

/** The stack pieces of the column ahead of the passes, as a pass's are: a tall run of resolved ones folds. */
export const carriedPiecesOf = (defects: readonly SaturationDefect[], resolved: (d: SaturationDefect) => boolean, open: (from: number) => boolean) =>
  stackPiecesOf(defects.map(resolved), open);

/** The column ahead of a delve chart's passes, at `x`: one tile per defect no pass saw, so every open defect has a tile. */
export function CarriedColumn({ defects, pieces, x, base, tileClass, traced, titled, setTraced, onPickDefect, onToggleRun }: {
  defects: readonly SaturationDefect[];
  pieces: ReturnType<typeof carriedPiecesOf>['pieces'];
  x: number; base: number;
  /** A tile's classes besides its trace: settled, held, merging, hot. Each tile is drawn as a first sighting, as its parent first saw it. */
  tileClass: (d: SaturationDefect) => string;
  traced: string | null;
  /** Whether tiles carry their own tooltips; off when the page's callout titles them. */
  titled: boolean;
  setTraced: (id: string | null) => void;
  onPickDefect?: ((id: string) => void) | undefined;
  onToggleRun: (from: number) => void;
}) {
  return (
    <>
      {pieces.map((piece) => {
        const y = base - (piece.slot + 1) * TILE_H;
        if ('fold' in piece) {
          const n = piece.fold.to - piece.fold.from + 1;
          return <StackFold key={`in-fold-${piece.fold.from}`} x={x} y={y} onToggle={() => onToggleRun(piece.fold.from)} label={`${n} resolved defects carried in, folded · click to unfold`} />;
        }
        if ('opened' in piece) {
          const n = piece.opened.to - piece.opened.from + 1;
          return <StackRefold key={`in-open-${piece.opened.from}`} x={x} top={base - (piece.slot + n) * TILE_H} bottom={base - piece.slot * TILE_H}
            onToggle={() => onToggleRun(piece.opened.from)} label={`fold the ${n} resolved defects carried in again`} />;
        }
        const d = defects[piece.tile]!;
        return (
          <Tile key={`in-${d.id}`} tile={`in:${d.id}`} x={x} y={y}
            className={[s.new, d.id === traced ? s.traced : '', tileClass(d)].filter(Boolean).join(' ')}
            title={titled ? carriedTitleOf(d) : null} onEnter={() => setTraced(d.id)} onLeave={() => setTraced(null)}
            onPick={onPickDefect ? () => onPickDefect(d.id) : undefined} />
        );
      })}
    </>
  );
}
