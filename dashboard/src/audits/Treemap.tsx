import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { HOME_VIEW, SceneCanvas, asNodeId, createDragPanContribution, registerCanvasFont, type SceneCanvasApi, type SelectionApi, type View } from '@weasel-js/core';
import { view as viewPreset } from '@weasel-js/core/presets';
import { useHud, useHudContribution, useLoupe } from '@weasel-js/hud/react';
import type { Hud } from '@weasel-js/hud';
import { isContextPress } from '@weasel-js/gestures';
import { useAnimator } from '@weasel-js/animator/react';
import { watchResize } from '@weasel-js/react';
import * as presets from '@weasel-js/editing/presets';
import { auditNodeSpecs, flashRecut, syncAuditScene, type AuditPalette, type AuditScene } from './auditScene';
import { layoutClearing, mapScaleOf } from './mapLayout';
import { MAX_ZOOM, boxInView, fittedZoomOf, isHome } from './mapView';
import { riseOffsetOf } from './auditPainter';
import { MapArrow, pointedBoxIn } from './MapArrow';
import { useSharedBreath } from './breath';
import { heatScaleOf, type HeatScale } from './areaData';
import { HeatLegend } from './HeatLegend';
import { MapScale } from './MapScale';
import { LockMark } from './Marks';
import { HEAT_METRICS, HEAT_METRIC_SPECS, metricScaleOf, type HeatMetric } from './heatMetrics';
import { metricStopsFor, type HeatScheme } from './heatSchemes';
import { useSchemeStops } from './projectRamp';
import { OFF_PIPELINE, PHASE_LABEL, SWEEP, phaseClass, type AuditPhase } from './phases';
import { Button } from '@weasel-js/ui/components/Button';
import { Checkbox } from '@weasel-js/ui/components/Checkbox';
import { Slider } from '@weasel-js/ui/components/Slider';
import { MAX_COUNTED, MAX_HALVES, RISE_REFERENCE_PX, useDashPref } from './dashPrefs';
import type { AuditArea } from './skulkrMap.types';
import s from './Treemap.module.css';

const FEATURES = [presets.pick];
/** The map's features while it zooms and pans (`map.zoom`): any drag pans. The select tool is left out, since it picks on
 *  the press a pan starts with, so `click` picks instead; and the hand tool, whose `H` nothing here needs. */
const ZOOM_FEATURES = [presets.outline, viewPreset];
const NO_HAND = { hand: false as const };
const DRAG_PANS = createDragPanContribution();
const ZOOM_RANGE = { min: 1, max: MAX_ZOOM };
const VIEWPORT = { zoom: ZOOM_RANGE, touchZoom: ZOOM_RANGE };
/** The largest scale swatch, in pixels, a zoomed map's legend shows: what its line holds without growing. */
const MAX_ZOOMED_SWATCH = 24;
/** How far, in pixels, a press may move and still be a click. */
const CLICK_SLOP = 4;
// The selection traces each cell's silhouette, so a raised one is outlined as the block it is drawn as; cells drawn over
// it cover it, the covered part still showing faintly through them. The map's painter reads only its nodes, so each
// scene layer is kept while nothing on it changes: the map holds still while the live cells breathe over it.
const LAYERS = {
  scene: { cache: true },
  selectionOverlay: { outline: { follow: 'shape' as const, width: 2, mask: { hidden: 0.35 } } },
};
/** The map's canvas draws the map and the HUD; the live cells' breathing copies get a canvas of their own over it,
 *  drawn once at full breath and faded by a CSS animation, so the compositor breathes them and no script runs a frame. */
const MAP_ONLY = { 'scene:breath': false };
const BREATH_ONLY = { 'scene:map': false };
const BREATH_LAYERS = { scene: { cache: true } };
const NO_FEATURES: typeof FEATURES = [];

export interface TreemapProps {
  readonly scene: AuditScene;
  readonly selection: SelectionApi;
  readonly areas: readonly AuditArea[];
  readonly palette: AuditPalette;
  /** Each area a live run holds, and its phase. */
  readonly phases: ReadonlyMap<string, AuditPhase>;
  /** What a live run already estimates its areas hold. */
  readonly estimates?: ReadonlyMap<string, number>;
  readonly onHover: (id: string | null) => void;
  /** A press with Cmd, Ctrl or Shift held on a cell or a pickable frame, kept from the canvas, which selects one alone. */
  readonly onPressMore?: (id: string) => void;
  /** A right-click on a cell or a pickable frame, or on neither (null); it reaches the canvas as no press. */
  readonly onMenu?: (e: ReactMouseEvent, id: string | null) => void;
  /** The area to glow: one something else on the page names and is hovered. */
  readonly lit?: string | null;
  /** How many areas a round takes, whose halves the queue numbers are counted in. */
  readonly areasPerRound?: number;
  /** Each icon's glyph, by the name an area's `icon` gives. */
  readonly glyphs?: Readonly<Record<string, string>>;
  /** The past round `areas` stand as of (`areasAsOf`), whose settling, changes and live runs are not known; null for now. */
  readonly asOf?: number | null;
  /** The areas to keep in color, the rest drawn gray; null keeps every area in color. */
  readonly inColor?: ReadonlySet<string> | null;
  /** The heat scale to shade on, held across past rounds; by default the one `areas` set. */
  readonly heat?: HeatScale;
  /** The areas the round shown recut, flashed as it is reached; null where it recut none. */
  readonly recut?: readonly string[] | null;
  /** What sits above the map: the round picker. */
  readonly header?: ReactNode;
  /** The theme's own ramp, for a metric whose scheme is `thermal`; by default `palette`'s. */
  readonly thermal?: AuditPalette['depth'];
  /** The pref holding what the map shades by, and the metrics its menu offers: each page keeps its own choice. */
  readonly colorByPref?: 'audits.colorBy' | 'saturation.colorBy';
  readonly metrics?: readonly HeatMetric[];
  /** Leave out the audit history's marks (pass pips, changes since a pass, settling, unmerged locks) and their keys,
   *  and the live run's keys, conflict and done among them. */
  readonly bare?: boolean;
  /** Number the head of whatever queue `areas` carry (by default all but a bare map), with the legend's slider. */
  readonly numbered?: boolean;
  /** Count the numbered places one area at a time (`saturation.upcoming`), not in half rounds (`audits.upcoming`). */
  readonly byOnes?: boolean;
  /** How high each area stands off the map, in pixels; null draws it flat. */
  readonly rises?: ReadonlyMap<string, number> | null;
  /** Whether `rises` are for a map `RISE_REFERENCE_PX` tall, scaled by the map's own height. */
  readonly risesScale?: boolean;
  /** A control the page adds to the legend, after the heat scale. */
  readonly legendExtra?: ReactNode;
  /** What `areas`' sizes count, for the legend's scale: files unless each carries its lines as `size`. */
  readonly sizeUnit?: 'files' | 'lines';
  /** Each live area's color where the page names one, over its phase's; such an area also glows in it. */
  readonly liveColors?: ReadonlyMap<string, string> | null;
  /** Let a frame's title band be clicked, selecting its node (`frameIdOf`) for the whole group. */
  readonly framesPickable?: boolean;
  /** A cell or frame (`frameIdOf`) to point a big arrow at, from where on the page (in the viewport) something naming
   *  it is hovered. */
  readonly pointAt?: { readonly id: string; readonly from: DOMRect } | null;
}

/** Every audit area as a cell of a treemap drawn on the scene graph: hover and click pick through the canvas's
 *  own hit testing and selection. */
const NO_GLYPHS: Readonly<Record<string, string>> = {};
/** How long a recut area's outline takes to fade, from the moment it shows. */
const RECUT_FADE_MS = 1800;
const HALF_STOPS = Array.from({ length: MAX_HALVES + 1 }, (_, i) => i);

export function Treemap({ scene, selection, areas, palette, phases, estimates, onHover, onPressMore, onMenu, lit = null, areasPerRound = 16, glyphs = NO_GLYPHS, asOf = null, inColor = null, heat: heatGiven, recut = null, header, thermal, colorByPref = 'audits.colorBy', metrics = HEAT_METRICS, bare = false, numbered = !bare, byOnes = false, rises: risesGiven = null, risesScale = false, legendExtra = null, sizeUnit = 'files', liveColors = null, framesPickable = false, pointAt = null }: TreemapProps) {
  // How much of the queue's head to number on the map, each in its area's corner: half rounds of it, or areas one by one.
  const [halves, setHalves] = useDashPref('audits.upcoming');
  const [counted, setCounted] = useDashPref('saturation.upcoming');
  const [gray] = useDashPref('map.gray');
  const upcoming: Upcoming = byOnes
    ? { value: counted, set: setCounted, max: MAX_COUNTED, label: 'Upcoming areas to number on the map', text: `${counted} areas` }
    : { value: halves, set: setHalves, max: MAX_HALVES, stops: HALF_STOPS, label: 'Upcoming areas to number on the map, in half rounds', text: `${halves * (areasPerRound / 2)} areas, ${halves / 2} rounds` };
  const places = !numbered ? 0 : byOnes ? counted : halves * (areasPerRound / 2);
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<SceneCanvasApi>(null);
  const hud = useHud();
  const hudEntry = useHudContribution(hud);
  const [zooming, setZooming] = useDashPref('map.zoom');
  const [zoomed, setZoomed] = useState<View>(HOME_VIEW);
  // Turned off, the map shows whole again, and turned back on, it starts there.
  useEffect(() => { if (!zooming) setZoomed(HOME_VIEW); }, [zooming]);
  const view = zooming ? zoomed : HOME_VIEW;
  const ambient = useMemo(() => (zooming ? [hudEntry, DRAG_PANS] : [hudEntry]), [hudEntry, zooming]);
  const [loupe, setLoupe] = useDashPref('map.loupe');
  const [pointer] = useDashPref('map.pointer');
  const closeLoupe = useCallback(() => setLoupe(false), [setLoupe]);
  // useLoupe reads the canvas once, on mount, so the lens mounts only after the canvas has.
  const [canvasReady, setCanvasReady] = useState(false);
  useEffect(() => setCanvasReady(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'F2' && e.key !== 'F3') || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      e.preventDefault();
      if (e.key === 'F2') setLoupe(!loupe);
      else setZooming(!zooming);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [loupe, setLoupe, zooming, setZooming]);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const measure = () => setSize((was) => {
      const width = Math.floor(host.clientWidth), height = Math.floor(host.clientHeight);
      return was.width === width && was.height === height ? was : { width, height };
    });
    measure();
    return watchResize(host, measure);
  }, []);

  // A click that leaves the one picked area picked was a click on it, and unpicks it; the canvas only ever replaces.
  const pickedAtPress = useRef<string | null>(null);
  const hovered = useRef<string | null>(null);
  const noteHover = useCallback((id: string | null) => { hovered.current = id; onHover(id); }, [onHover]);
  const pressedMore = useRef(false);
  const pressedAt = useRef({ x: 0, y: 0 });
  const notePress = (e: ReactPointerEvent) => {
    pressedAt.current = { x: e.clientX, y: e.clientY };
    if (onMenu && isContextPress(e)) {
      pressedMore.current = true;
      e.stopPropagation();
      return;
    }
    pressedMore.current = onPressMore !== undefined && e.button === 0 && (e.metaKey || e.ctrlKey || e.shiftKey);
    if (pressedMore.current) {
      e.stopPropagation();
      if (hovered.current !== null) onPressMore!(hovered.current);
      return;
    }
    pickedAtPress.current = selection.get().length === 1 ? selection.get()[0]! : null;
  };
  const click = (e: ReactMouseEvent) => {
    // A drag that panned the map ends in a click too.
    if (pressedMore.current || Math.hypot(e.clientX - pressedAt.current.x, e.clientY - pressedAt.current.y) > CLICK_SLOP) return;
    const was = pickedAtPress.current;
    if (zooming) {
      const at = hovered.current;
      if (at === null || at === was) selection.clear();
      else selection.set([asNodeId(at)]);
      return;
    }
    const now = selection.get();
    if (was !== null && now.length === 1 && now[0] === was) selection.clear();
  };
  const heatOwn = useMemo(() => heatScaleOf(areas), [areas]);
  const leftHeat = heatGiven ?? heatOwn;
  // Shaded by another metric, the map takes that metric's values, its scale, and the ramp its pref names.
  const [chosen, setColorBy] = useDashPref(colorByPref);
  // A choice saved before this page's menu narrowed shows as its first metric.
  const colorBy = metrics.includes(chosen) ? chosen : metrics[0]!;
  const [scheme] = useDashPref(colorBy === 'left' ? 'map.scheme' : `map.schemes.${colorBy}`) as [HeatScheme, unknown];
  const schemeStops = useSchemeStops(scheme);
  const values = useMemo(() => (colorBy === 'left' ? null : HEAT_METRIC_SPECS[colorBy].valuesIn(areas)), [colorBy, areas]);
  const heat = useMemo(() => (values ? metricScaleOf(colorBy, values) : leftHeat), [values, colorBy, leftHeat]);
  const [invert, setInvert] = useDashPref('map.invert');
  const shades = useMemo(() => ({
    ...palette, depth: metricStopsFor(colorBy === 'left' ? null : schemeStops, colorBy === 'left' ? palette.depth : thermal ?? palette.depth, invert),
  }), [colorBy, palette, schemeStops, thermal, invert]);
  const metric = HEAT_METRIC_SPECS[colorBy];
  const rises = useMemo(() => (risesGiven && risesScale
    ? new Map([...risesGiven].map(([id, r]) => [id, (r * size.height) / RISE_REFERENCE_PX])) : risesGiven), [risesGiven, risesScale, size.height]);
  // Room for the tallest cell's lid, which leans out past the right edge.
  const leanRight = useMemo(() => (rises ? Math.ceil(riseOffsetOf(Math.max(0, ...rises.values())).dx) : 0), [rises]);
  // The map's text is set in the theme's faces, which the canvas draws from the document's fonts once each loads. Labels
  // are fitted by measuring them, so a face that loads after the first layout lays them out again (`fontsLoaded`).
  const [fontsLoaded, setFontsLoaded] = useState(0);
  useEffect(() => {
    const families = [palette.font.ui, palette.font.numeric];
    const releases = families.map((family) => registerCanvasFont(family));
    let live = true;
    const loads = families.map((family) => document.fonts?.load(`12px "${family}"`, '0123456789 abc').catch(() => []) ?? Promise.resolve([]));
    void Promise.all(loads).then(() => { if (live) setFontsLoaded((n) => n + 1); });
    return () => {
      live = false;
      releases.forEach((release) => release());
    };
  }, [palette.font.ui, palette.font.numeric]);
  const layout = useMemo(() => layoutClearing(areas, size.width, size.height, leanRight, (id) => -riseOffsetOf(rises?.get(id) ?? 0).dy), [areas, size, leanRight, rises]);
  const bounds = useMemo(() => ({ x: 0, y: 0, width: size.width, height: size.height }), [size]);
  const scale = useMemo(() => {
    const drawn = mapScaleOf(layout.cells, areas, view.scale.x);
    // Zoomed past where one file fills a swatch of a legend line's height, it would grow the legend and squeeze the map.
    return drawn && view.scale.x > 1 && drawn.side > MAX_ZOOMED_SWATCH ? null : drawn;
  }, [layout, areas, view.scale.x]);
  const fittedZoom = fittedZoomOf(view);
  const pointedBox = useMemo(() => {
    const box = pointedBoxIn(layout, rises, pointAt?.id ?? null);
    return box && boxInView(box, view, size);
  }, [layout, rises, pointAt, view, size]);
  useLayoutEffect(() => {
    // The area an arrow points at glows in the arrow's color, not the live one.
    syncAuditScene(scene, auditNodeSpecs(areas, layout, shades, phases, lit, places, estimates, glyphs, inColor, gray / 100, heat, values, bare, rises, liveColors, framesPickable, pointAt?.id === lit ? pointer : undefined, fittedZoom));
  }, [scene, areas, layout, shades, phases, lit, places, estimates, glyphs, inColor, gray, heat, values, bare, rises, liveColors, framesPickable, pointAt, pointer, fontsLoaded, fittedZoom]);

  // Keyed by the ids themselves, so a map refresh that leaves the same cells live does not restart the breath.
  const anyLive = areas.some((a) => a.status === 'tonight');
  const animator = useAnimator();
  const breathRef = useRef<HTMLDivElement>(null);
  useSharedBreath(breathRef);

  const [flashes] = useDashPref('audits.recut');
  useEffect(() => {
    if (!flashes || !recut?.length) return;
    const ids = recut.map(asNodeId);
    const fade = animator.tween({
      from: 1, to: 0, ms: RECUT_FADE_MS, easing: 'easeInCubic',
      onTick: (v: number) => flashRecut(scene, ids, palette.recut, v),
    });
    return () => {
      fade.cancel();
      flashRecut(scene, ids, palette.recut, 0);
    };
  }, [animator, scene, recut, flashes, palette.recut]);

  return (
    <div className={s.chart}>
      {header}
      <div
        ref={hostRef} className={s.host} role="img" aria-label="Treemap of every audit area, sized by source files"
        onPointerDownCapture={notePress} onClick={click}
        {...(onMenu ? { onContextMenu: (e: ReactMouseEvent) => onMenu(e, hovered.current) } : {})}
      >
        <SceneCanvas
          ref={canvasRef}
          className={s.canvas}
          scene={scene}
          features={zooming ? ZOOM_FEATURES : FEATURES}
          {...(zooming ? { viewport: VIEWPORT, tools: NO_HAND } : {})}
          view={view}
          onViewChange={setZoomed}
          viewBounds={bounds}
          selection={selection}
          layers={LAYERS}
          backgroundFill={{ color: palette.panel }}
          animator={animator}
          onHover={noteHover}
          layerVisibility={MAP_ONLY}
          ambient={ambient}
        />
        {/* The loupe paints on the canvas it aims from, under the breath, so the breath stops while it is open. */}
        {anyLive && !loupe && (
          <div ref={breathRef} className={s.breath} aria-hidden>
            <SceneCanvas className={s.canvas} scene={scene} features={NO_FEATURES} view={view} onViewChange={setZoomed} layers={BREATH_LAYERS} layerVisibility={BREATH_ONLY} />
          </div>
        )}
        {pointedBox && pointAt && <MapArrow box={pointedBox} from={pointAt.from} host={hostRef} color={pointer} />}
        {zooming && !isHome(view) && (
          <div className={s.whole} onPointerDownCapture={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
            <Button size="sm" onClick={() => setZoomed(HOME_VIEW)} title="Show the whole map again">
              {Math.round(view.scale.x * 100)}% · whole map
            </Button>
          </div>
        )}
        {canvasReady && <MapLoupe canvasRef={canvasRef} hud={hud} visible={loupe} onClose={closeLoupe} />}
      </div>
      <div className={s.legend}>
        <select className={s.colorBy} aria-label="Color the map by" value={colorBy} onChange={(e) => setColorBy(e.currentTarget.value as HeatMetric)}>
          {metrics.map((m) => <option key={m} value={m}>{HEAT_METRIC_SPECS[m].name}</option>)}
        </select>
        <HeatLegend heat={heat} stops={colorBy === 'left' && !invert ? null : shades.depth} />
        <Checkbox className={s.invert} isSelected={invert} onChange={setInvert}>invert ramp</Checkbox>
        {legendExtra}
        <MapScale scale={scale} unit={sizeUnit} />
        {!bare && <span>· passes: ● five, ○ one</span>}
        {/* Kept in place, faded and out of reach, for a past round, so the legend and the map above it never move. */}
        <span className={asOf === null ? s.nowKeys : `${s.nowKeys} ${s.nowOff}`} inert={asOf !== null} aria-hidden={asOf !== null || undefined}>
          <NowLegend upcoming={upcoming} places={places} none={metric.none} bare={bare} numbered={numbered} />
        </span>
      </div>
    </div>
  );
}

const LOUPE_EVENTS_NONE = { onColorChange: () => {} };

/** The magnifier over the map's canvas, re-rendering the map's own layers at eight times. */
function MapLoupe({ canvasRef, hud, visible, onClose }: {
  canvasRef: { current: SceneCanvasApi | null }; hud: Hud; visible: boolean; onClose: () => void;
}) {
  const settings = useMemo(() => ({ visible, mode: 'vector' as const, factor: 8 }), [visible]);
  const events = useMemo(() => ({ ...LOUPE_EVENTS_NONE, onClose }), [onClose]);
  useLoupe(canvasRef, hud, null, settings, events);
  return null;
}

/** The legend's keys for what is known only of now: changes since a pass, settling, live runs, the queue numbers. */
/** The legend's slider over how much of the queue to number: the setting it moves, its range and stops, and its words. */
type Upcoming = { value: number; set: (value: number) => void; max: number; stops?: readonly number[]; label: string; text: string };

function NowLegend({ upcoming, places, none, bare, numbered }: {
  upcoming: Upcoming; places: number; bare: boolean; numbered: boolean;
  /** What a hatched cell means under the metric the map is shaded by: never audited, or no value of it. */
  none: string;
}) {
  return (
    <>
      {!bare && (
        <>
          <span><i className={`${s.key} ${s.worn}`} />changed since its pass</span>
          <span><i className={`${s.key} ${s.settled}`} />settled</span>
          <span>
            <LockMark className={s.lock} size={10} />
            held by an unmerged round
          </span>
        </>
      )}
      {!bare && (
        <span className={s.phases}>
          in a live run:
          <span className={s.phaseRamp}>
            <i className={s.phaseBar} />
            {/* Every step keeps its place under the ramp; the one between review and match goes uncaptioned. */}
            <span className={s.phaseNames}>{SWEEP.map((p) => <span key={p}>{p === 'reviewed' ? '' : PHASE_LABEL[p]}</span>)}</span>
          </span>
          {OFF_PIPELINE.map((p) => <span key={p} className={phaseClass(p)}><i className={`${s.key} ${s.live}`} />{PHASE_LABEL[p]}</span>)}
        </span>
      )}
      <span><i className={`${s.key} ${s.uncharted}`} />{none}</span>
      <span><i className={`${s.key} ${s.ignored}`} />ignored</span>
      {numbered && <span className={s.upcoming}>
        numbered upcoming:
        <Slider
          className={s.upcomingSlider} aria-label={upcoming.label}
          min={0} max={upcoming.max} step={1} {...(upcoming.stops ? { stops: upcoming.stops, showStops: true, snap: 'strict' as const } : {})} thumbShape="dot"
          trackHeight="var(--wzl-slider-track-h)" thumbSize="var(--wzl-slider-thumb-size)"
          thumbs={[{ value: upcoming.value, valueText: upcoming.text }]}
          onInput={([t]) => upcoming.set(t!.value)} onChange={([t]) => upcoming.set(t!.value)}
          readoutPlacement="none"
        />
        <span className={s.upcomingCount}>{places}</span>
      </span>}
    </>
  );
}
