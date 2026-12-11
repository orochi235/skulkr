import { useId } from 'react';

/** A fat teardrop, point up, in a 20 × 24 box: its round body fills the lower two thirds. */
const DROP = 'M10 2.5 C10 2.5 3 10.6 3 15.2 a7 7 0 0 0 14 0 C17 10.6 10 2.5 10 2.5 Z';
const TOP = 2.5;
const BOTTOM = 22.2;

/** Saturation's mark: a teardrop outline filled solid up to a level line, `level` of the way from its bottom (0 to 1),
 *  `size` pixels tall, in the current color. */
export function SaturatedGlyph({ size = 13, level = 0.6 }: { size?: number; level?: number }) {
  const clip = useId();
  const y = BOTTOM - Math.min(1, Math.max(0, level)) * (BOTTOM - TOP);
  return (
    <svg viewBox="0 0 20 24" width={(size * 20) / 24} height={size} aria-hidden="true">
      <clipPath id={clip}><path d={DROP} /></clipPath>
      <rect x={0} y={y} width={20} height={24 - y} fill="currentColor" clipPath={`url(#${clip})`} />
      <path d={DROP} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" />
    </svg>
  );
}
