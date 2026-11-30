/** The viewer's dashboard settings: one prefs store, kept in this browser, that the prefs dialog edits and the page reads. */
import { pref, type PrefPath } from '@weasel-js/prefs';
import { usePref, usePrefsStore } from '@weasel-js/prefs/react';
import { capStorage } from './capStorage';
import { ALL_METRICS, HEAT_METRIC_SPECS, HEAT_METRICS, SATURATION_METRICS, type HeatMetric } from './heatMetrics';
import { HEAT_SCHEMES, type HeatScheme } from './heatSchemes';

/** What the Scour page's map raises its areas by: one of its metrics, or nothing. */
export type HeightMetric = 'flat' | (typeof SATURATION_METRICS)[number];

/** The most the map numbers: eight rounds of the queue, in half rounds. */
export const MAX_HALVES = 16;

/** The most areas the Scour page's map numbers, counted one by one. */
export const MAX_COUNTED = 64;

/** A ramp to choose for each metric the map can shade by but defects left, whose ramp the charts share (`map.scheme`). */
function schemePrefs() {
  const others = ALL_METRICS.filter((m): m is Exclude<HeatMetric, 'left'> => m !== 'left');
  return Object.fromEntries(others.map((m) => [m, pref.enum<HeatScheme>(HEAT_METRIC_SPECS[m].name, HEAT_METRIC_SPECS[m].scheme, HEAT_SCHEMES, {
    description: `The ramp the map shades ${HEAT_METRIC_SPECS[m].legend} along.`,
  })])) as Record<Exclude<HeatMetric, 'left'>, ReturnType<typeof pref.enum<HeatScheme>>>;
}

export const DASH_PREFS = pref.group('Dashboard', {
  map: pref.group('Map', {
    colorBy: pref.enum<HeatMetric>('Color by', 'left', HEAT_METRICS, {
      description: 'What the map shades its areas by; the legend under the map switches it too.',
    }),
    scheme: pref.enum<HeatScheme>('Heat colors: defects left', 'thermal', HEAT_SCHEMES, {
      description: 'The ramp the map shades estimated defects left along, and the rounds and calibration charts with it.',
    }),
    schemes: pref.group('Heat colors by metric', schemePrefs()),
    invert: pref.boolean('Invert the ramp', false, {
      description: "Run the map's heat ramp the other way, its legend with it, on both pages; the checkbox under the map switches it too.",
    }),
    grayOut: pref.boolean('Gray out areas the round shown skipped', false, {
      description: 'The round picked on the slider, or the last round at now.',
    }),
    gray: pref.number('How gray', 100, {
      description: 'How much color a skipped area loses: 100% is fully gray.',
      min: 0, max: 100, step: 5, control: 'slider', unit: { scale: 1, suffix: '%' },
    }),
    loupe: pref.boolean('Loupe', false, {
      description: 'A magnifier over the map, following the pointer; F2 toggles it.',
    }),
    recut: pref.boolean('Flash recut areas', true, {
      description: 'Outline in lime, fading, the areas a round made or split as the slider reaches it.',
    }),
    upcoming: pref.number('Number the queue', 6, {
      description: 'How many half rounds of the queue to number on the map.',
      min: 0, max: MAX_HALVES, step: 1, control: 'slider',
    }),
  }),
  saturation: pref.group('Scour', {
    colorBy: pref.enum<HeatMetric>('Color by', 'saturation', SATURATION_METRICS, {
      description: "What the Scour page's map shades its areas by; the legend under the map switches it too.",
    }),
    upcoming: pref.number('Number the queue', 24, {
      description: "How many areas of scour's queue to number on the Scour page's map.",
      min: 0, max: MAX_COUNTED, step: 1, control: 'slider',
    }),
    heightBy: pref.enum<HeightMetric>('Height by', 'saturationOpen', ['flat', ...SATURATION_METRICS], {
      description: "What each area of the Scour page's map stands as high as, or flat; the legend under the map switches it too.",
    }),
    sizeBy: pref.enum<'files' | 'lines'>('Size by', 'files', ['files', 'lines'], {
      description: "Whether each area of the Scour page's map takes room by its source files or its lines; the legend under the map switches it too.",
    }),
    shelfOrder: pref.enum<'batch' | 'status'>('Order the fix shelf by', 'batch', ['batch', 'status'], {
      description: "Whether an area's fix shelf groups its defects by batch or runs them in one row by status; the switch at the shelf's edge switches it too.",
    }),
    clock: pref.enum<'run' | 'step'>('Live run clock', 'run', ['run', 'step'], {
      description: "What a live run's clock counts: the whole run, or the pass or batch under way; clicking any live run's clock switches it for all of them.",
    }),
    delves: pref.number('Delves at once', 2, {
      description: "How many delves may be live before the fix queue resumes another, for the tenant shown; it is the tenant's, not this browser's (`skulkr scour cap`).",
      min: 0, max: 8, step: 1, control: 'slider',
    }),
    collapseResolved: pref.boolean('Fold resolved and pre-fix passes', true, {
      description: "Fold each run of an area's delve chart passes from before its last landed fix, or whose defects are all fixed or closed, into one column a click unfolds; the checkbox under an area's chart switches it too.",
    }),
  }),
  lanes: pref.group('Lanes', {
    hideComplete: pref.boolean('Hide complete', false, { description: 'Hide a lane once its pass is done.' }),
    mode: pref.enum('View', 'steps', ['steps', 'clock'], { description: "As a grid of steps, or on the run's clock." }),
  }),
});

export type DashPrefs = typeof DASH_PREFS;

/** The page's one store over `DASH_PREFS`; every component naming it shares it. */
export const useDashPrefs = () => usePrefsStore(DASH_PREFS, { storage: capStorage, prefix: 'skulkr.dashboard.prefs.' });

/** One dashboard setting as React state. */
export const useDashPref = <P extends PrefPath<DashPrefs>>(path: P) => usePref(useDashPrefs(), path);
