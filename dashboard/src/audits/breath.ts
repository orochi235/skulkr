/**
 * The dashboard's one breathing clock: the fix shelf's batches out now (`FixShelf.module.css` `breathe`) and the map's
 * live cells breathe on it in step. Both read the document timeline, which `performance.now()` also reads, from 0.
 */
import { useLayoutEffect, type RefObject } from 'react';

/** How long one breath takes, in and out; `breathe`'s duration in `FixShelf.module.css`. */
export const BREATH_MS = 1600;

/** The clock's time this frame: the document timeline, the same for every tick in a frame, as CSS animations read it. */
export const clockNow = (): number => {
  const t = document.timeline?.currentTime;
  return typeof t === 'number' ? t : performance.now();
};

/** CSS's `ease-in-out`, `cubic-bezier(0.42, 0, 0.58, 1)`, at `x`. */
const easeInOut = (x: number): number => {
  const bez = (t: number, a: number, b: number) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const dx = 3 * (1 - t) * (1 - t) * 0.42 + 6 * (1 - t) * t * (0.58 - 0.42) + 3 * t * t * (1 - 0.58);
    if (Math.abs(dx) < 1e-6) break;
    t = Math.min(1, Math.max(0, t - (bez(t, 0.42, 0.58) - x) / dx));
  }
  return bez(t, 0, 1);
};

/** The breath at clock time `ms`: 1 at full, 0 at rest at mid-breath, eased in and out of each half as `breathe` is. */
export const breathAt = (ms: number): number => {
  const f = ((ms % BREATH_MS) + BREATH_MS) % BREATH_MS / BREATH_MS;
  return f < 0.5 ? 1 - easeInOut(f * 2) : easeInOut(f * 2 - 1);
};

/** A flat cell's live outline opacity at breath `b`: down to the shelf's 0.45 at rest, so the outline always reads. */
export const outlineOpacityAt = (b: number): number => 0.45 + 0.55 * b;

/** How far a raised cell's surfaces mix toward the live color at breath `b`: back to their own color at rest. */
export const surfaceMixAt = (b: number): number => 0.85 * b;

/** Puts every `breathe` animation under `ref` on the shared clock. A tile's element is remade as its batch changes,
 *  which would start its animation over, so this runs after every render. */
export function useSharedBreath(ref: RefObject<Element | null>): void {
  useLayoutEffect(() => {
    for (const a of ref.current?.getAnimations?.({ subtree: true }) ?? []) {
      if (a instanceof CSSAnimation && a.animationName.includes('breathe') && a.startTime !== 0) a.startTime = 0;
    }
  });
}
