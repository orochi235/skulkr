/** How long one breath of a live cell takes, in and out. */
export const BREATH_MS = 2200;

/** A live cell's breath at clock time `ms`: 1 at full, 0 at rest, on a cosine, so every live cell breathes in step and a
 *  restart picks up where the clock is rather than at full. */
export const breathAt = (ms: number): number => 0.5 + 0.5 * Math.cos((2 * Math.PI * (ms % BREATH_MS)) / BREATH_MS);

/** A flat cell's live outline opacity at breath `b`: it never goes out, so the outline always reads. */
export const outlineOpacityAt = (b: number): number => 0.35 + 0.65 * b;

/** How far a raised cell's surfaces mix toward the live color at breath `b`: back to their own color at rest. */
export const surfaceMixAt = (b: number): number => 0.85 * b;
