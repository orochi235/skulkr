/** An ejected fix's mark, the eject symbol (a triangle over a bar), `size` pixels square, in the current color. */
export function EjectGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path d="M10 3.5 17 12H3Z" fill="currentColor" />
      <rect x={3} y={14} width={14} height={2.5} rx={0.5} fill="currentColor" />
    </svg>
  );
}
