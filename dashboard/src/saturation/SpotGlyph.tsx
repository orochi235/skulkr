/** A spot fix's mark, a radio button as the Scour map draws it, `size` pixels square, in the current color. */
export function SpotGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <circle cx={10} cy={10} r={6.75} fill="none" stroke="currentColor" strokeWidth={1.5} />
      <circle cx={10} cy={10} r={2.5} fill="currentColor" />
    </svg>
  );
}
