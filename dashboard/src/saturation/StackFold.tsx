import type { KeyboardEvent } from 'react';
import { TILE_H, TILE_W, sideOf, topOf } from './delveGeometry';
import s from './DelveChart.module.css';

/** The fewest resolved findings in a row that a pass's stack folds into one tile, with folding on. */
export const TALL_RESOLVED = 8;

/** A piece of a pass's stack, `slot` tiles up from the ground: a finding (its index in the stack), a fold of findings
 *  `from` through `to`, or the bar beside such a run, unfolded, that folds it again. */
export type StackPiece =
  | { tile: number; slot: number }
  | { fold: { from: number; to: number }; slot: number }
  | { opened: { from: number; to: number }; slot: number };

/** A stack's pieces, bottom to top, and how many tile slots tall it stands: each run of at least `tall` resolved findings
 *  is one fold, unless `open` holds its first index. */
export const stackPiecesOf = (resolved: readonly boolean[], open: (from: number) => boolean, tall = TALL_RESOLVED) => {
  const pieces: StackPiece[] = [];
  let slot = 0;
  for (let j = 0; j < resolved.length; j++) {
    let to = j;
    if (resolved[j]) while (to + 1 < resolved.length && resolved[to + 1]) to++;
    if (to - j + 1 < tall || open(j)) {
      if (to - j + 1 >= tall) pieces.push({ opened: { from: j, to }, slot });
      for (let i = j; i <= to; i++) pieces.push({ tile: i, slot: slot++ });
    } else pieces.push({ fold: { from: j, to }, slot: slot++ });
    j = to;
  }
  return { pieces, slots: slot };
};

/** What makes an SVG element a button named `label` that `act` answers, by click, Enter, or Space. */
export const buttonPropsOf = (label: string, act: () => void) => ({
  role: 'button', tabIndex: 0, 'aria-label': label, onClick: act,
  onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } },
});

/** A folded run of resolved findings, in one tile's slot at (`x`, `y`): a pile of three thin slabs a click unfolds. */
export function StackFold({ x, y, label, onToggle }: { x: number; y: number; label: string; onToggle: () => void }) {
  const h = TILE_H / 3;
  return (
    <g className={s.fold} {...buttonPropsOf(label, onToggle)}>
      <title>{label}</title>
      {[0, 1, 2].map((i) => <rect key={i} x={x} y={y + i * h} width={TILE_W} height={h} />)}
      <polygon className={s.top} points={topOf(x, y)} />
      <polygon className={s.side} points={sideOf(x, y)} />
    </g>
  );
}

/** The bar beside an unfolded run of resolved findings, from `top` down to `bottom`, that folds it again. */
export function StackRefold({ x, top, bottom, label, onToggle }: { x: number; top: number; bottom: number; label: string; onToggle: () => void }) {
  return (
    <rect className={s.unfold} x={x - 2.5} y={top} width={2} height={bottom - top} {...buttonPropsOf(label, onToggle)}>
      <title>{label}</title>
    </rect>
  );
}
