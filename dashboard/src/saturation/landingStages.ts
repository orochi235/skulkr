import type { ScourLanding } from './saturation.types';

/** A landing's stages in the order it passes them; `repairing` hands back to `gate` until a cycle passes. The Landing
 *  panel numbers and colors its badges by place here, and live runs' cards sort by it. */
export const LANDING_STAGES: readonly ScourLanding['stage'][] = ['verifying', 'boarding', 'waiting', 'combining', 'preflight', 'gate', 'merging', 'repairing'];
