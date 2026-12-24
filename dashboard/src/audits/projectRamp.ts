/** The `project` heat ramp's stops for the repository shown, which the pages set and every map, legend, and queue reads. */
import { useMemo, useSyncExternalStore } from 'react';
import type { ProjectColors } from '@shared/projectColors';
import { heatStopsOf, projectStopsOf, type HeatScheme, type HeatStops } from './heatSchemes';

let stops: HeatStops | null = null;
const listeners = new Set<() => void>();

/** Sets the `project` ramp to `colors`' own, or to the theme's thermal ramp for a repository with none. The root carries
 *  it too, where the prefs dialog's swatches read it. */
export function setProjectColors(colors: ProjectColors | null): void {
  const next = colors && projectStopsOf(colors);
  if (next?.join() === stops?.join()) return;
  stops = next;
  const root = document.documentElement.style;
  for (let i = 0; i < 5; i++) {
    if (stops) root.setProperty(`--audit-project-${i}`, stops[i]!);
    else root.removeProperty(`--audit-project-${i}`);
  }
  for (const on of listeners) on();
}

const subscribe = (on: () => void) => {
  listeners.add(on);
  return () => { listeners.delete(on); };
};

/** `scheme`'s stops for the repository shown; null where the theme's own ramp is what it draws. */
export function useSchemeStops(scheme: HeatScheme): HeatStops | null {
  const project = useSyncExternalStore(subscribe, () => stops);
  return useMemo(() => (scheme === 'project' ? project : heatStopsOf(scheme)), [scheme, project]);
}
