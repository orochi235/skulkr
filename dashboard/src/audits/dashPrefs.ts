/** The viewer's dashboard settings: one prefs store, kept in this browser, that the prefs dialog edits and the page reads. */
import { pref, type PrefPath, type PrefsMigration } from '@weasel-js/prefs';
import { usePref, usePrefsStore } from '@weasel-js/prefs/react';
import { PREFS_PREFIX, createTenantStorage } from './laneStorage';
import { ALL_METRICS, HEAT_METRIC_SPECS, HEAT_METRICS, SATURATION_METRICS, SCOUR_COLOR_METRICS, type HeatMetric } from './heatMetrics';
import { SCHEME_RAMPS } from './heatSchemes';
import { AGENT_DEFAULTS, AGENT_STAGES, EFFORTS, HARNESSES, SOURCE_CHOICES, type AgentRow } from './agentRows';

/** What the Scour page's map raises its areas by: one of its metrics, or nothing. */
export type HeightMetric = 'flat' | (typeof SATURATION_METRICS)[number];

/** The most the map numbers: eight rounds of the queue, in half rounds. */
export const MAX_HALVES = 16;

/** The map height the most height (`saturation.maxRise`) is for when it scales with the map. */
export const RISE_REFERENCE_PX = 400;

/** The most areas the Scour page's map numbers, counted one by one. */
export const MAX_COUNTED = 64;

/** A ramp to choose for each metric the map can shade by but defects left, whose ramp the charts share (`map.scheme`). */
function schemePrefs() {
  const others = ALL_METRICS.filter((m): m is Exclude<HeatMetric, 'left'> => m !== 'left');
  return Object.fromEntries(others.map((m) => [m, pref.ramp(HEAT_METRIC_SPECS[m].name, HEAT_METRIC_SPECS[m].scheme, SCHEME_RAMPS, {
    description: `The ramp the map shades ${HEAT_METRIC_SPECS[m].legend} along.`,
  })])) as Record<Exclude<HeatMetric, 'left'>, ReturnType<typeof pref.ramp<typeof SCHEME_RAMPS>>>;
}

/** The Stop gates tab: the tenant's stop rule (`skulkr scour gates`), each gate switched on or off with its threshold,
 *  then how many gates must trip at once and the passes a delve runs. Defaults are the config's. */
function gatePrefs() {
  const gate = (name: string, on: boolean, what: string, at: ReturnType<typeof pref.number>) =>
    pref.group(name, { on: pref.boolean('On', on, { description: what }), at });
  const tenant = "the tenant shown's, not this browser's";
  return pref.group('Stop gates', {
    unseen: gate('Unseen', true, `Stop once fewer defects than this are estimated unseen per thousand lines (under one where an area's lines are not known); ${tenant}.`,
      pref.number('Under, per thousand lines', 1, { min: 0.25, max: 5, step: 0.25, control: 'slider' })),
    new: gate('Next new', true, `Stop once the next pass's chance of a new finding falls under this; ${tenant}.`,
      pref.number('Under', 20, { min: 5, max: 60, step: 5, control: 'slider', unit: { scale: 1, suffix: '%' } })),
    price: gate('Price', true, `Stop once the next defect would cost more than this multiple of the going rate; ${tenant}.`,
      pref.number('Over, times the going rate', 4, { min: 1, max: 12, step: 0.5, control: 'slider', unit: { scale: 1, suffix: '×' } })),
    yield: gate('Next yield', false, `Stop once the next pass is expected to find fewer new defects than this; ${tenant}.`,
      pref.number('Under, new defects', 1, { min: 0.25, max: 5, step: 0.25, control: 'slider' })),
    found: gate('Found share', false, `Stop once this share or more of the defects the area is estimated to hold has been found; ${tenant}.`,
      pref.number('At least', 90, { min: 50, max: 99, step: 1, control: 'slider', unit: { scale: 1, suffix: '%' } })),
    need: pref.number('Gates that must trip at once', 1, {
      description: `A delve stops once this many of the gates switched on trip together; never more than are on. ${tenant}.`,
      min: 1, max: 5, step: 1, control: 'slider',
    }),
    min: pref.number('Passes before any gate counts', 3, { description: `No gate stops a delve before this many passes; ${tenant}.`, min: 1, max: 12, step: 1, control: 'slider' }),
    perDelve: pref.number('Passes every delve runs', 3, { description: `No gate stops a delve before it has run this many passes of its own; the most passes, a dollar cap and a spot fix pause still can. ${tenant}.`, min: 0, max: 12, step: 1, control: 'slider' }),
    max: pref.number('Most passes', 40, { description: `A delve stops at this many passes whatever its gates say; ${tenant}.`, min: 5, max: 80, step: 5, control: 'slider' }),
    seen: gate('Spot fix pause', true, `Pause a delve for a spot fix once one defect has been found this many times; ${tenant}.`,
      pref.number('After, times found', 5, { min: 2, max: 20, step: 1, control: 'slider' })),
  });
}

const HARNESS_LABELS: Readonly<Record<string, string>> = { claude: 'Claude', codex: 'Codex' };
const harnessOptions = HARNESSES.map((h) => ({ value: h, label: HARNESS_LABELS[h]! }));
const effortOptions = EFFORTS.map((e) => ({ value: e, label: e === '' ? 'Default' : e }));
const MACHINE = "this machine's, for every tenant, not this browser's (`skulkr agents`)";

/** A stage's row of the Agents tab: its fields on one line, its name leading. */
const ROW = { as: 'bar', lead: 'label' } as const;

/** One stage's harness, model, and effort, on one line. */
const stagePrefs = (label: string, what: string, row: AgentRow) => pref.group(label, {
  harness: pref.enum('Harness', row.harness, harnessOptions, { description: `${what} Which harness runs it; ${MACHINE}.` }),
  model: pref.string('Model', row.model ?? '', { description: `The model it runs, as its harness names it; empty for the harness's own default. ${MACHINE}.`, placeholder: 'default' }),
  effort: pref.enum('Effort', row.effort ?? '', effortOptions, { description: `How hard the model thinks; Default for the model's own. ${MACHINE}.` }),
}, { ...ROW, description: what });

/** The Agents tab: the agents table (`src/agentTable.mjs`), which harness runs each stage of the pipeline on which model
 *  and effort, in pipeline order, delve's as its sources. The machine's, for every tenant. */
function agentPrefs() {
  const delve = AGENT_DEFAULTS.delve.sources[0]!;
  const sourcesHold = (h: string) => ({ path: 'agents.delve.sources', in: SOURCE_CHOICES.filter((c) => c.split(',').includes(h)) });
  return pref.group('Agents', {
    delve: pref.group('Delve', {
      sources: pref.enum('Sources', SOURCE_CHOICES.find((c) => c === delve.harness) ?? 'codex', SOURCE_CHOICES.map((c) => ({ value: c, label: c.split(',').map((h) => HARNESS_LABELS[h]).join(', then ') })), {
        description: `Who reviews each pass of a delve, one review a source; an area cut with \`--sources\` keeps its own. ${MACHINE}.`,
      }),
      claudeModel: pref.string('Claude model', AGENT_DEFAULTS.review.model ?? '', { description: `The model Claude reviews a delve with. ${MACHINE}.`, placeholder: 'default', showIf: sourcesHold('claude') }),
      claudeEffort: pref.enum('Claude effort', AGENT_DEFAULTS.review.effort ?? '', effortOptions, { description: `How hard Claude thinks reviewing a delve. ${MACHINE}.`, showIf: sourcesHold('claude') }),
      codexModel: pref.string('Codex model', delve.model ?? '', { description: `The model Codex reviews a delve with, which the config's \`codex.prices\` must price. ${MACHINE}.`, placeholder: 'default', showIf: sourcesHold('codex') }),
      codexEffort: pref.enum('Codex effort', delve.effort ?? '', effortOptions, { description: `How hard Codex thinks reviewing a delve. ${MACHINE}.`, showIf: sourcesHold('codex') }),
    }, ROW),
    ...Object.fromEntries(AGENT_STAGES.map(([stage, label, what]) => [stage, stagePrefs(label, what, AGENT_DEFAULTS[stage])])) as Record<(typeof AGENT_STAGES)[number][0], ReturnType<typeof stagePrefs>>,
  });
}

/** Metrics as an enum's options, each labeled with its name, its first letter raised. */
const metricOptions = <M extends HeatMetric>(metrics: readonly M[]) =>
  metrics.map((m) => ({ value: m, label: HEAT_METRIC_SPECS[m].name[0]!.toUpperCase() + HEAT_METRIC_SPECS[m].name.slice(1) }));

export const DASH_PREFS = pref.group('Dashboard', {
  runs: pref.group('Runs', {
    delves: pref.number('Delves at once', 2, {
      description: "How many delves the delve drain keeps going, for the tenant shown; it is the tenant's, not this browser's (`skulkr scour lanes`).",
      min: 1, max: 8, step: 1, control: 'slider',
    }),
    delveRefill: pref.boolean('Start the next delve as one ends', true, {
      description: 'Off: the delve drain lets the delves it started finish and stops, leaving the rest above the cut.',
    }),
    fixRuns: pref.number('Fix runs at once', 1, {
      description: "How many fix runs the fix drain keeps fixing, for the tenant shown; a run waiting to land gives up its place.",
      min: 1, max: 8, step: 1, control: 'slider',
    }),
    fixRefill: pref.boolean('Start the next fix run as one ends', true, {
      description: 'Off: the fix drain lets the runs it started finish and stops, leaving the rest above the cut.',
    }),
  }),
  gates: gatePrefs(),
  agents: agentPrefs(),
  map: pref.group('Map colors', {
    invert: pref.boolean('Invert the ramp', false, {
      description: "Run the maps' heat ramp the other way, its legend with it, on both pages; the checkbox under a map switches it too.",
    }),
    gray: pref.number('How gray', 100, {
      description: 'How much color an area a map leaves out loses, by a search or the round shown: 100% is fully gray.',
      min: 0, max: 100, step: 5, control: 'slider', unit: { scale: 1, suffix: '%' },
    }),
    pointer: pref.color('Arrow and selection', '#5b4fe0', {
      description: "The color of the arrow from a hovered area name to the map, and of the glow on the area it points at.",
    }),
    loupe: pref.boolean('Loupe', false, {
      description: 'A magnifier over the map, following the pointer; F2 toggles it.',
    }),
    scheme: pref.ramp('Heat colors: defects left', 'thermal', SCHEME_RAMPS, {
      description: 'The ramp the maps shade estimated defects left along, and the rounds and calibration charts with it.',
    }),
    schemes: pref.group('Heat colors by metric', schemePrefs()),
  }),
  audits: pref.group('Audits page', {
    show: pref.boolean('Show the Audits page', false, {
      description: "Put the Audits page in the header's page switch; off, it is reached only by a link to it.",
    }),
    colorBy: pref.enum<HeatMetric>('Color by', 'left', metricOptions(HEAT_METRICS), {
      description: 'What the map shades its areas by; the legend under the map switches it too.',
    }),
    upcoming: pref.number('Number the queue', 6, {
      description: 'How many half rounds of the queue to number on the map.',
      min: 0, max: MAX_HALVES, step: 1, control: 'slider',
    }),
    grayOut: pref.boolean('Gray out areas the round shown skipped', false, {
      description: 'The round picked on the slider, or the last round at now; Map colors sets how gray.',
    }),
    recut: pref.boolean('Flash recut areas', true, {
      description: 'Outline in lime, fading, the areas a round made or split as the slider reaches it.',
    }),
    lanes: pref.group('Live run lanes', {
      mode: pref.enum('View', 'steps', ['steps', 'clock'], { description: "As a grid of steps, or on the run's clock." }),
      hideComplete: pref.boolean('Hide complete', false, { description: 'Hide a lane once its pass is done.' }),
    }),
  }),
  saturation: pref.group('Scour page', {
    colorBy: pref.enum<HeatMetric>('Color by', 'saturation', metricOptions(SCOUR_COLOR_METRICS), {
      description: "What the map shades its areas by; the legend under the map switches it too.",
    }),
    heightBy: pref.enum<HeightMetric>('Height by', 'saturationOpen', [{ value: 'flat', label: 'Flat' }, ...metricOptions(SATURATION_METRICS)], {
      description: 'What each area of the map stands as high as, or flat; the legend under the map switches it too.',
    }),
    maxRise: pref.number('Most height', 28, {
      description: 'How many pixels the highest area stands off the map; the rest stand in proportion to it.',
      min: 4, max: 80, step: 2, control: 'slider', unit: { scale: 1, suffix: ' px' },
    }),
    riseScales: pref.boolean('Scale height with the map', false, {
      description: `Off: the most height is the same however big the map is. On: it is for a map ${RISE_REFERENCE_PX} px tall, and grows and shrinks with the map's height.`,
    }),
    sizeBy: pref.enum<'files' | 'lines'>('Size by', 'files', [{ value: 'files', label: 'Source files' }, { value: 'lines', label: 'Lines' }], {
      description: 'Whether each area of the map takes room by its source files or its lines; the legend under the map switches it too.',
    }),
    upcoming: pref.number('Number the queue', 24, {
      description: "How many areas of the shown queue to number on the map.",
      min: 0, max: MAX_COUNTED, step: 1, control: 'slider',
    }),
    collapseResolved: pref.boolean('Fold resolved passes', true, {
      description: "Fold each run of an area's delve chart passes whose defects are all fixed or closed into one column a click unfolds; the checkbox under an area's chart switches it too.",
    }),
    clockDelve: pref.enum<'run' | 'step'>('Live delve clock', 'run', [{ value: 'run', label: 'Whole delve' }, { value: 'step', label: 'Pass' }], {
      description: "What a live delve's clock counts: the whole delve, or the pass under way; clicking any live delve's clock switches it for every delve.",
    }),
    clockFix: pref.enum<'run' | 'step'>('Live fix clock', 'run', [{ value: 'run', label: 'Whole run' }, { value: 'step', label: 'Batch' }], {
      description: "What a live fix or spot fix run's clock counts: the whole run, or the batch under way; clicking one switches it for every fix run.",
    }),
    clockLand: pref.enum<'run' | 'step'>('Live landing clock', 'run', [{ value: 'run', label: 'Whole run' }, { value: 'step', label: 'Step' }], {
      description: "What a live landing's clock counts: the whole run, or the landing step under way; clicking one switches it for every landing.",
    }),
  }),
});

/** Each stored pref's path moved to another, by the version the move came in. */
const MOVES: readonly Readonly<Record<string, string | null>>[] = [
  // 2026-12-01: the Map tab split into Map colors and the Audits page, the Lanes tab folded into the Audits page, and the
  // delve cap moved to the Runs tab, which reads it from the tenant.
  {
    'map.colorBy': 'audits.colorBy', 'map.upcoming': 'audits.upcoming', 'map.grayOut': 'audits.grayOut', 'map.recut': 'audits.recut',
    'lanes.mode': 'audits.lanes.mode', 'lanes.hideComplete': 'audits.lanes.hideComplete', 'saturation.delves': null,
  },
  // 2026-12-21: delve's sources left the Runs tab for the Agents tab, the machine's agents table.
  { 'runs.delveSources': null },
];

/** The store's migrations: each renames the paths its moves name, or drops those moved to null. */
export const DASH_MIGRATIONS: readonly PrefsMigration[] = MOVES.map((moves) => (records, auto) => {
  for (const [from, to] of Object.entries(moves)) {
    if (records.has(from)) {
      if (to) records.set(to, records.get(from));
      records.delete(from);
    }
    if (auto?.delete(from) && to) auto.add(to);
  }
});

export type DashPrefs = typeof DASH_PREFS;

/** The page's one store over `DASH_PREFS`; every component naming it shares it. */
const DASH_STORAGE = createTenantStorage(DASH_PREFS);

export const useDashPrefs = () => usePrefsStore(DASH_PREFS, { storage: DASH_STORAGE, prefix: PREFS_PREFIX, migrations: DASH_MIGRATIONS });

/** One dashboard setting as React state. */
export const useDashPref = <P extends PrefPath<DashPrefs>>(path: P) => usePref(useDashPrefs(), path);
