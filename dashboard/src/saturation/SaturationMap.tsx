import { sizeOf } from './format';
import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { asNodeId } from '@weasel-js/core';
import { useSelection } from '@weasel-js/editing';
import { createAuditScene } from '@dash/audits/auditScene';
import { useDashPref, type HeightMetric } from '@dash/audits/dashPrefs';
import { HEAT_METRIC_SPECS, SATURATION_METRICS, SCOUR_COLOR_METRICS } from '@dash/audits/heatMetrics';
import { Treemap } from '@dash/audits/Treemap';
import { useAuditPalette } from '@dash/audits/useAuditPalette';
import type { AuditArea, FixMark, QueueFlag } from '@dash/audits/skulkrMap.types';
import type { AuditPhase } from '@dash/audits/phases';
import palette from '@dash/audits/palette.module.css';
import { markedBumpsOf } from './bumpOverlay';
import type { FixQueueRow, HandFixes, ListedLedger, QueueBumps } from './saturation.types';
import { cellOf, queuePlacesOf, trackerOf } from './subareaMap';
import { groupMembersOf, groupNameOf } from './groupPick';
import type { MapMenu } from './useAreaMenu';
import { useAreaPress, useSelectedAreas } from './areaSelection';
import { doesOf, useDoesColors } from './does';
import { usePointedAt } from './pointAt';
import { pillOf } from './RunRow';
import s from './SaturationMap.module.css';

const NO_ALIASES: ReadonlyMap<string, string> = new Map();
const NO_LINES: Readonly<Record<string, number>> = {};
const NO_MARKS: ReadonlyMap<string, FixMark> = new Map();
const NO_FLAGS: ReadonlyMap<string, readonly QueueFlag[]> = new Map();
const NO_PILLS: ReadonlyMap<string, string> = new Map();
const NO_PHASES: ReadonlyMap<string, AuditPhase> = new Map();

/** Each area's queue status marks as the queues draw them: `bumped` where either queue's head holds it by hand
 *  (`bumps`), `tripped` where a stop gate tripped at its last pass. */
export const queueFlagsOf = (ledgers: readonly ListedLedger[], bumps: QueueBumps): ReadonlyMap<string, readonly QueueFlag[]> => {
  const bumped = new Set([...markedBumpsOf(bumps, 'delve'), ...markedBumpsOf(bumps, 'fix')]);
  const tripped = new Set(ledgers.filter((l) => l.id === l.area && (l.tripped?.length ?? 0) > 0).map((l) => l.area));
  const out = new Map<string, QueueFlag[]>();
  for (const id of new Set([...bumped, ...tripped])) out.set(id, [...(bumped.has(id) ? ['bumped' as const] : []), ...(tripped.has(id) ? ['tripped' as const] : [])]);
  return out;
};

/** A fix-queue row's mark on the map: a wrench, or a spot fix's radio button, outlined waiting and filled while it runs. */
export const fixMarkOf = (row: Pick<FixQueueRow, 'running' | 'spot'>): FixMark =>
  row.spot ? (row.running ? 'spot-fixing' : 'spot-queued') : row.running ? 'fixing' : 'queued';

/** Hours since fix run `run` ended at `now`: 0 while it runs, null with no run. */
export const fixHoursOf = (run: { readonly finished: string | null } | null | undefined, now: number): number | null => {
  if (!run) return null;
  if (!run.finished) return 0;
  return Math.max(0, (now - Date.parse(run.finished)) / 3_600_000);
};

/** Each area's saturation figures from its own ledger (not one set aside): its defects open and fixed as its hero counts
 *  them (open: not yet fixed or closed by a landed fix run or the registry), its hours since a fix run, and its unseen estimate. */
export const saturationByArea = (ledgers: readonly ListedLedger[], now: number = Date.now()) => new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l, l.counts] as const).map(([l, counts]) => [l.area, {
  open: counts.open,
  fixed: counts.closed,
  fixedPerKloc: l.lines ? (1000 * counts.closed) / l.lines : null,
  kloc: sizeOf(l) ? sizeOf(l)! / 1000 : null,
  fixHours: fixHoursOf(l.fixLastRun, now),
  unseen: l.unseen,
  distinct: l.distinct,
  occasions: l.occasions,
  nextNew: l.nextNew,
  total: l.total,
  costUsd: l.costUsd,
  unseenPerKloc: l.unseenPerKloc,
  defectsPerKloc: l.defectsPerKloc,
  usdPerKloc: l.usdPerKloc,
  nextUsd: l.nextUsd,
  limitUsd: l.limit.usd,
  goingUsd: l.limit.goingUsd,
  stopped: l.stopped,
}]));

/** Each area a live scour process holds, and what it does, as its pill in Scouring now names it (`pillOf`). */
export const scourPillsOf = (ledgers: readonly ListedLedger[]): ReadonlyMap<string, string> => new Map(
  ledgers.filter((l) => l.id === l.area && l.running).map((l) => [l.area, pillOf(l)]),
);

/** The areas a live spot fix round works on, each as a `spot` pill: those its commits name so far, and the areas held on
 *  the fix queue for a spot fix, whose blocking defects a round takes. None while no round is live. */
export const spotRoundPillsOf = (hand: HandFixes | null | undefined, fixQueue: readonly Pick<FixQueueRow, 'area' | 'spot'>[]): ReadonlyMap<string, string> => {
  const live = hand?.batches.filter((b) => b.phase !== 'landed') ?? [];
  if (live.length === 0) return new Map();
  const areas = [...live.flatMap((b) => (b.defects ?? []).map((d) => d.area)), ...fixQueue.filter((r) => r.spot).map((r) => r.area)];
  return new Map(areas.map((a) => [a, 'spot']));
};

/** The map's areas as the Scour page shows them: each with the figures of the ledger that tracks it (a part folded
 *  into its whole parent, per `shownAs`, shows the parent's), its place in `queue` (the rounds' place and pin dropped: a tier's pin moves only rounds), and
 *  marked live (`tonight`) where a live scour holds it (a key of `live`), and `fix` where its ledger is in the fix queue, as `fixMarks` marks it, with the queues' `flags` beside it. */
export const mapAreasFor = (areas: readonly AuditArea[], ledgers: readonly ListedLedger[], queue: readonly string[], live: ReadonlyMap<string, unknown>, shownAs: ReadonlyMap<string, string> = NO_ALIASES, fixMarks: ReadonlyMap<string, FixMark> = NO_MARKS, flags: ReadonlyMap<string, readonly QueueFlag[]> = NO_FLAGS): AuditArea[] => {
  const by = saturationByArea(ledgers);
  const place = queuePlacesOf(queue, shownAs, areas.map((a) => a.id));
  return areas.map((a) => {
    const tracker = trackerOf(a.id, shownAs);
    const shown = { ...a, queue: place.get(a.id) ?? null, pinned: false, ...(fixMarks.has(tracker) ? { fix: fixMarks.get(tracker)! } : {}), ...(flags.has(tracker) ? { flags: flags.get(tracker)! } : {}), ...(by.has(tracker) ? { saturation: by.get(tracker)! } : {}) };
    return live.has(tracker) ? { ...shown, status: 'tonight' as const } : shown;
  });
};

/** `byArea` by shown cell: each part folded into a whole parent, per `shownAs`, taking its parent's. */
export const byCellOf = <T,>(byArea: ReadonlyMap<string, T>, ids: readonly string[], shownAs: ReadonlyMap<string, string>): ReadonlyMap<string, T> =>
  new Map(ids.flatMap((id) => { const tracker = trackerOf(id, shownAs); return byArea.has(tracker) ? [[id, byArea.get(tracker)!] as const] : []; }));

/** `areas` sized by `by`: as they are by files, or by their `lines` (an area with no count left out of room it can't
 *  claim, at one line); by files while no line counts came. */
export const sizedBy = (areas: readonly AuditArea[], lines: Readonly<Record<string, number>>, by: 'files' | 'lines'): readonly AuditArea[] =>
  by === 'files' || Object.keys(lines).length === 0 ? areas : areas.map((a) => ({ ...a, size: Math.max(1, lines[a.id] ?? 0) }));

/** How high each area stands on `metric`, in proportion to its value, the highest `most` pixels; null for flat. Where
 *  the metric counts defects, no defect stands for more than `perDefect` pixels, so a map of few defects stays low. */
export const risesFor = (areas: readonly AuditArea[], metric: HeightMetric, most = 28, perDefect = Infinity): ReadonlyMap<string, number> | null => {
  if (metric === 'flat') return null;
  const values = [...HEAT_METRIC_SPECS[metric].valuesIn(areas)].filter((e): e is [string, number] => e[1] !== null && e[1] > 0);
  const top = Math.max(0, ...values.map(([, v]) => v));
  if (top === 0) return null;
  const perUnit = Math.min(most / top, HEAT_METRIC_SPECS[metric].countsDefects ? perDefect : Infinity);
  return new Map(values.map(([id, v]) => [id, v * perUnit]));
};

/** The audit map's treemap, shaded by what each area's saturation ledger says and numbered by `queue`, the order
 *  `scour run` would delve them in (not the rounds' queue); picking an area picks its ledger, and a group's title band
 *  the group (`groupPickOf`). */
export function SaturationMap({ areas, shownAs = NO_ALIASES, lines = NO_LINES, icons, ledgers, queue, fixMarks = NO_MARKS, flags = NO_FLAGS, spotRound = NO_PILLS, picked, onPick, onMenu }: {
  areas: readonly AuditArea[]; shownAs?: ReadonlyMap<string, string>; lines?: Readonly<Record<string, number>>; icons?: Readonly<Record<string, string>>; ledgers: readonly ListedLedger[]; queue: readonly string[];
  /** The ledgers in the fix queue, each cell tracking one marked with a wrench, filled while its fix run is live. */
  fixMarks?: ReadonlyMap<string, FixMark>;
  /** The queues' status marks by area (`queueFlagsOf`), drawn beside the wrench. */
  flags?: ReadonlyMap<string, readonly QueueFlag[]>;
  /** The areas a live spot fix round works on (`spotRoundPillsOf`), breathing in spot's color where no scour holds them. */
  spotRound?: ReadonlyMap<string, string>;
  picked: string | null; onPick: (id: string | null) => void;
  /** A right-click on a cell, a group's title band, or neither. */
  onMenu?: MapMenu;
}) {
  const [scene] = useState(createAuditScene);
  const selection = useSelection({ scene, mode: 'single' });
  const { probes, palette: colors } = useAuditPalette();
  const { probes: doesProbes, colors: doesColors } = useDoesColors();
  const pills = useMemo(() => new Map([...spotRound, ...scourPillsOf(ledgers)]), [ledgers, spotRound]);
  // The treemap breathes the areas a live run holds; here a live scour or spot fix round holds them, each in its pill's color.
  const shaded = useMemo(() => mapAreasFor(areas, ledgers, queue, pills, shownAs, fixMarks, flags), [areas, ledgers, queue, pills, shownAs, fixMarks, flags]);
  const liveColors = useMemo(() => new Map([...byCellOf(pills, areas.map((a) => a.id), shownAs)].map(([id, pill]) => [id, doesColors[doesOf(pill)]])), [pills, areas, shownAs, doesColors]);
  const [heightBy, setHeightBy] = useDashPref('saturation.heightBy');
  const [sizeBy, setSizeBy] = useDashPref('saturation.sizeBy');
  const sized = useMemo(() => sizedBy(shaded, lines, sizeBy), [shaded, lines, sizeBy]);
  const [maxRise] = useDashPref('saturation.maxRise');
  const [maxRisePerDefect] = useDashPref('saturation.maxRisePerDefect');
  const [riseScales] = useDashPref('saturation.riseScales');
  const rises = useMemo(() => risesFor(shaded, heightBy, maxRise, maxRisePerDefect), [heightBy, shaded, maxRise, maxRisePerDefect]);
  // A name hovered elsewhere on the page: its cell (a part of a split area stands for it), else a frame by that name.
  const pointedAt = usePointedAt();
  const pointAt = useMemo(() => (pointedAt ? { ...pointedAt, id: cellOf(pointedAt.id, shaded.map((a) => a.id), shownAs) ?? pointedAt.id } : null), [pointedAt, shaded, shownAs]);
  const selectedAreas = useSelectedAreas(picked);
  const press = useAreaPress(onPick);
  const selected = selection.current;
  // The page's pick and the map's selection follow each other. A change the map's own clicks make picks (or unpicks)
  // the ledger tracking the cell; one this component makes to follow the pick is noted first, so it never picks back. The
  // map's own clicks select one cell or none: a Cmd-click goes to the page's selection (`pressMore`), not the canvas's.
  const lastSelected = useRef(selected.join('\n'));
  useEffect(() => {
    const key = selected.join('\n');
    if (key === lastSelected.current) return;
    lastSelected.current = key;
    if (selected.length > 1) return;
    const tracker = selected[0] ? trackerOf(selected[0], shownAs) : null;
    if (tracker !== picked) onPick(tracker);
  }, [selected, picked, onPick, shownAs]);
  useEffect(() => {
    const current = selection.get();
    if (picked && current.length === 1 && trackerOf(current[0]!, shownAs) === picked) return;
    const cells = shaded.map((a) => a.id);
    const targets = picked && groupNameOf(picked) !== null && scene.get(asNodeId(picked)) ? [picked]
      : [...new Set(selectedAreas.flatMap((id) => cellOf(id, cells, shownAs) ?? []))];
    if (targets.join('\n') === current.join('\n')) return;
    lastSelected.current = targets.join('\n');
    if (targets.length) selection.set(targets.map((id) => asNodeId(id)));
    else selection.clear();
  }, [picked, selectedAreas, selection, shaded, shownAs, scene]);
  /** The areas a cell or a group's title band stands for. */
  const areasOf = (id: string): readonly string[] => {
    const name = groupNameOf(id);
    return name === null ? [trackerOf(id, shownAs)] : groupMembersOf(name, shaded, shownAs);
  };
  /** A Cmd-click on a cell, or on a group's title band for every area in it. */
  const pressMore = (id: string) => press(areasOf(id), { metaKey: true, ctrlKey: false });
  return (
    <div className={`${palette.palette} ${s.map}`}>
      {probes}
      {doesProbes}
      <Treemap
        scene={scene} selection={selection} areas={sized} palette={colors} phases={NO_PHASES} liveColors={liveColors} onHover={() => {}} onPressMore={pressMore} {...(onMenu ? { onMenu: (e: MouseEvent, id: string | null) => onMenu(e, id === null ? null : { names: areasOf(id), pick: groupNameOf(id) === null ? trackerOf(id, shownAs) : id }) } : {})} pointAt={pointAt} lit={pointAt?.id ?? null}
        colorByPref="saturation.colorBy" metrics={SCOUR_COLOR_METRICS} bare numbered byOnes framesPickable rises={rises} risesScale={riseScales} {...(icons ? { glyphs: icons } : {})}
        sizeUnit={sizeBy === 'lines' && Object.keys(lines).length > 0 ? 'lines' : 'files'}
        legendExtra={(<>
          <select className={s.legendSelect} aria-label="Size the map by" value={sizeBy} onChange={(e) => setSizeBy(e.currentTarget.value as 'files' | 'lines')}>
            <option value="files">size: files</option>
            <option value="lines">size: lines of code</option>
          </select>
          <select className={s.legendSelect} aria-label="Raise the map by" value={heightBy} onChange={(e) => setHeightBy(e.currentTarget.value as HeightMetric)}>
            <option value="flat">flat</option>
            {SATURATION_METRICS.map((m) => <option key={m} value={m}>height: {HEAT_METRIC_SPECS[m].name}</option>)}
          </select>
        </>)}
      />
    </div>
  );
}
