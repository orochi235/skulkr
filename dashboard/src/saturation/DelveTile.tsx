import { TILE_H, TILE_W, sideOf, topOf } from './delveGeometry';
import s from './DelveChart.module.css';

type TileProps = { tile: string; x: number; y: number; className: string; title: string | null; onEnter: () => void; onLeave: () => void; onPick?: (() => void) | undefined };

/** One finding's tile in a delve chart's stack, at (`x`, `y`). */
export function Tile({ tile, x, y, className, title, onEnter, onLeave, onPick }: TileProps) {
  return (
    <g data-tile={tile} className={onPick ? `${className} ${s.pickable}` : className} onPointerEnter={onEnter} onPointerLeave={onLeave} onClick={onPick}>
      {title !== null && <title>{title}</title>}
      <rect className={s.front} x={x} y={y} width={TILE_W} height={TILE_H} />
      <polygon className={s.top} points={topOf(x, y)} />
      <polygon className={s.side} points={sideOf(x, y)} />
    </g>
  );
}
