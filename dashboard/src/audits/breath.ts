/**
 * The dashboard's one breathing clock: the fix shelf's batches out now (`FixShelf.module.css` `breathe`) and the map's
 * live cells (`Treemap.module.css` `.breath`) breathe on it in step, both CSS animations started at the timeline's 0.
 */
import { useLayoutEffect, type RefObject } from 'react';

/** How long one breath takes, in and out; `breathe`'s duration in `FixShelf.module.css`. */
export const BREATH_MS = 1600;

/** How far a live cell's surfaces mix toward the live color at breath `b`: back to their own color at rest. */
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
