import s from './MapScale.module.css';

/** The map's scale in its legend: a swatch and how many files or lines a cell of its size holds. */
export function MapScale({ scale, unit }: { scale: { side: number; count: number } | null; unit: 'files' | 'lines' }) {
  if (!scale) return null;
  const side = Math.round(scale.side);
  const noun = scale.count === 1 ? unit.slice(0, -1) : unit;
  return (
    <span className={s.scale} title={`A cell this size holds about ${scale.count.toLocaleString()} ${noun}`}>
      <svg className={s.swatch} width={side} height={side} aria-hidden>
        <rect x={0.5} y={0.5} width={side - 1} height={side - 1} />
      </svg>
      <span className={s.count}>= {scale.count.toLocaleString()} {noun}</span>
    </span>
  );
}
