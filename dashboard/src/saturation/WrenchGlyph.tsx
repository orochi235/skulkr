import { WRENCH_PATH } from '@dash/audits/markShapes';

/** A fix queue's wrench, as the Scour map draws an area waiting for a fixer, `size` pixels square, in the current color. */
export function WrenchGlyph({ size = 11 }: { size?: number }) {
  return (
    <svg viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      <path d={WRENCH_PATH} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" />
    </svg>
  );
}
