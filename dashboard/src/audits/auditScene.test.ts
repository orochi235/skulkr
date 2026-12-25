import { describe, expect, it } from 'vitest';
import { asNodeId } from '@weasel-js/core';
import { auditNodeSpecs, backToFront, createAuditScene, frameIdOf, syncAuditScene, type AuditPalette } from './auditScene';
import { AUDIT_PAINTER, backHatchSegmentsIn, outline, pipCountOf, pipsPerRowIn, type AuditCellData } from './auditPainter';
import { ICON, layoutMap } from './mapLayout';
import { phasesOf } from './phases';
import { breathIdOf } from './breathLayer';
import { rampAt } from './heat';
import fixture from './fixture.map.json';
import type { SkulkrMap } from './skulkrMap.types';

const map = fixture as unknown as SkulkrMap;
const PALETTE: AuditPalette = {
  panel: '#ffffff', band: '#eeeeee', ink: '#111111', inkInverse: '#ffffff', uncharted: '#dddddd', hatch: '#aaaaaa',
  depth: ['#eef4fa', '#c6dcef', '#8fb6d9', '#3f78a8', '#173f63'], settled: '#6fae84', live: '#e0457b', recut: '#a6e22e',
  font: { ui: 'Oswald', numeric: 'Oswald Tabular' },
  phase: { review: '#2e1a6b', reviewed: '#8a1a7c', match: '#d2373a', fix: '#f08a2c', patch: '#f4e7a1', conflict: '#d23b2a', done: '#777777' },
};

const cellOf = (scene: ReturnType<typeof createAuditScene>, id: string) => scene.get(asNodeId(id))!.data as AuditCellData;

describe('the audit scene', () => {
  it('holds a frame per package, which never picks, and a cell per area', () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(map.areas, layoutMap(map.areas, 900, 400), PALETTE));
    expect(scene.get(frameIdOf('core'))?.pickable).toBe(false);
    expect(scene.nodesOnLayer('map').map((n) => n.id)).toEqual(expect.arrayContaining(map.areas.map((a) => a.id)));
    expect(cellOf(scene, 'core.ops')).toMatchObject({ live: PALETTE.live, dots: 1, fill: { color: PALETTE.depth[2] } });
    expect(cellOf(scene, 'ui.menu')).toMatchObject({ fill: { color: PALETTE.uncharted }, over: { kind: 'hatch' }, queue: 1 });
    expect(cellOf(scene, 'core.scene').ink).toBe(PALETTE.inkInverse);
    expect(scene.history.canUndo()).toBe(false);
  });

  it('names cells and whole frames as a zoomed map gives them room, and leaves the whole map as it was', () => {
    const layout = layoutMap(map.areas, 300, 130);
    const specsAt = (zoom?: number) => auditNodeSpecs(map.areas, layout, PALETTE, new Map(), null, Infinity, new Map(), {}, null, 1, undefined, null, false, null, null, false, undefined, zoom);
    const namedIn = (zoom?: number) => specsAt(zoom).filter((s) => s.data.kind === 'audit-cell' && s.data.label?.length).length;
    expect(specsAt(1)).toEqual(specsAt());
    expect(namedIn(8)).toBeGreaterThan(namedIn());
    for (const s of specsAt(8)) if (s.data.kind === 'audit-frame' && s.data.title) expect(s.data.title).toContain(' · ');
    const cell = specsAt(8).find((s) => s.data.kind === 'audit-cell' && s.data.label?.length)!;
    const [drawn] = AUDIT_PAINTER.paint({ data: cell.data } as never, cell.pose, undefined as never) as { kind: string; transform: Float32Array }[];
    expect(drawn).toMatchObject({ kind: 'group' });
    expect(drawn!.transform[0]).toBe(1 / 8);
  });

  it('lets a page pick a titled frame, by its title band alone', () => {
    const scene = createAuditScene();
    const layout = layoutMap(map.areas, 900, 400);
    syncAuditScene(scene, auditNodeSpecs(map.areas, layout, PALETTE, new Map(), null, Infinity, new Map(), {}, null, 1, undefined, null, true, null, null, true));
    const core = scene.get(frameIdOf('core'))!;
    expect(core.pickable).not.toBe(false);
    const band = AUDIT_PAINTER.silhouette!(core, core.pose);
    expect(band).toMatchObject({ kind: 'rect', height: 18 });
  });

  it("hatches a never-audited area in the heat of what its live run already estimates it holds", () => {
    const scene = createAuditScene();
    const layout = layoutMap(map.areas, 900, 400);
    syncAuditScene(scene, auditNodeSpecs(map.areas, layout, PALETTE));
    expect(cellOf(scene, 'ui.menu').over).toMatchObject({ kind: 'hatch', color: PALETTE.hatch });
    syncAuditScene(scene, auditNodeSpecs(map.areas, layout, PALETTE, new Map(), null, Infinity, new Map([['ui.menu', 0]])));
    const hatch = cellOf(scene, 'ui.menu').over as { color: string };
    expect(hatch.color).not.toBe(PALETTE.hatch);
    expect(PALETTE.depth.map((c) => c.toLowerCase())).toContain(hatch.color.toLowerCase());
    expect(cellOf(scene, 'ui.menu').fill).toEqual({ color: PALETTE.uncharted });
  });

  it('hatches an ignored area against the unaudited hatch, and no other', () => {
    const areas = map.areas.map((a) => (a.id === 'core.ops' ? { ...a, tier: 'off' as const } : a));
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE));
    expect(cellOf(scene, 'core.ops').ignored).toBe(PALETTE.hatch);
    expect(cellOf(scene, 'core.scene').ignored).toBeUndefined();
    expect(backHatchSegmentsIn({ x: 10, y: 20, width: 12, height: 6 } as never)).toEqual([
      [10, 23, 13, 26], [13, 20, 19, 26], [19, 20, 22, 23],
    ]);
  });

  it("marks a live area's cell in its phase's color", () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(map.areas, layoutMap(map.areas, 900, 400), PALETTE, phasesOf(map.runs)));
    expect(cellOf(scene, 'core.ops').live).toBe(PALETTE.phase.fix);
    expect(cellOf(scene, 'core.debug').live).toBe(PALETTE.phase.reviewed);
    expect(cellOf(scene, 'geom').live).toBeUndefined();
  });

  it("puts a live cell's copy on the breath layer, at full breath", () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(map.areas, layoutMap(map.areas, 900, 400), PALETTE, phasesOf(map.runs)));
    const copy = scene.get(breathIdOf('core.ops'))!;
    expect(copy).toMatchObject({ layer: 'breath', parent: null, pickable: false });
    expect(scene.nodesOnLayer('breath').map((n) => n.id)).toEqual(expect.arrayContaining([breathIdOf('core.debug')]));
    expect(scene.get(breathIdOf('geom'))).toBeUndefined();
    expect((copy.data as AuditCellData).pulse).toBe(1);
  });

  it("draws a raised cell in front of a live one again over its breath, so the glow stays hidden behind it", () => {
    const cells = [
      { id: 'core.ops', x: 0, y: 0, width: 40, height: 40, parent: null },
      { id: 'geom', x: 0, y: 40, width: 40, height: 40, parent: null },
      { id: 'ui.menu', x: 200, y: 200, width: 40, height: 40, parent: null },
    ];
    const rises = new Map([['core.ops', 20], ['geom', 20], ['ui.menu', 20]]);
    const specs = auditNodeSpecs(map.areas, { frames: [], cells }, PALETTE, phasesOf(map.runs), null, Infinity, new Map(), {}, null, 1, undefined, null, false, rises);
    const breath = specs.filter((s) => s.layer === 'breath');
    expect(breath.map((s) => s.id)).toEqual([breathIdOf('core.ops'), breathIdOf('core.ops~geom')]);
    expect(breath[1]!.data).toMatchObject({ rise: 20 });
    expect((breath[1]!.data as AuditCellData).live).toBeUndefined();
  });

  it("breathes and glows a live area in the color its page names, over its phase's", () => {
    const scene = createAuditScene();
    const layout = layoutMap(map.areas, 900, 400);
    syncAuditScene(scene, auditNodeSpecs(map.areas, layout, PALETTE, phasesOf(map.runs), null, Infinity, new Map(), {}, null, 1, undefined, null, true, null, new Map([['core.ops', '#00aa55']])));
    expect(cellOf(scene, 'core.ops')).toMatchObject({ live: '#00aa55', glow: '#00aa55' });
    expect(cellOf(scene, 'core.debug').glow).toBeUndefined();
  });

  it('keeps each node through a refresh, so the selection on it survives', () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(map.areas, layoutMap(map.areas, 900, 400), PALETTE));
    scene.setSelection([asNodeId('geom')]);
    const before = scene.incarnation(asNodeId('geom'));
    const fewer = map.areas.filter((a) => a.id !== 'ui.menu');
    syncAuditScene(scene, auditNodeSpecs(fewer, layoutMap(fewer, 600, 300), PALETTE));
    expect(scene.incarnation(asNodeId('geom'))).toBe(before);
    expect(scene.getSelection()).toEqual(['geom']);
    expect(scene.get(asNodeId('ui.menu'))).toBeUndefined();
  });
});

describe('syncAuditScene', () => {
  it('keeps a cell, and its selection, when a frame above it moves under a new frame', () => {
    const scene = createAuditScene();
    const specs = auditNodeSpecs(map.areas, layoutMap(map.areas, 900, 400), PALETTE);
    syncAuditScene(scene, specs);
    const cell = specs.find((sp) => sp.pickable && sp.parent !== null)!;
    const frame = specs.find((sp) => sp.id === cell.parent)!;
    scene.setSelection([cell.id]);
    const before = scene.incarnation(cell.id);
    const between = { ...frame, id: asNodeId(`${frame.id}~new`) };
    const next = specs.flatMap((sp) => (sp.id === frame.id ? [between, { ...frame, parent: between.id }] : [sp]));
    syncAuditScene(scene, next);
    expect(scene.get(frame.id)?.parent).toBe(between.id);
    expect(scene.incarnation(cell.id)).toBe(before);
    expect(scene.getSelection()).toEqual([cell.id]);
  });
});

describe('rampAt', () => {
  it('mixes between the two oklch stops a place falls between, the short way round the hue', () => {
    const stops = ['oklch(0.2 0.1 300)', 'oklch(0.6 0.2 20)', 'oklch(0.9 0.1 100)'];
    expect(rampAt(stops, 0)).toBe('oklch(0.2000 0.1000 300.00)');
    expect(rampAt(stops, 0.25)).toBe('oklch(0.4000 0.1500 340.00)');
    expect(rampAt(stops, 1)).toBe('oklch(0.9000 0.1000 100.00)');
    expect(rampAt(['#000000', '#ffffff'], 0.7)).toBe('#ffffff');
  });

  it('cuts the corner of a cell whose files changed since its pass, keeping its heat color, and hatches only the unaudited', () => {
    const due = map.areas.find((a) => a.status === 'due')!;
    const areas = map.areas.map((a) => (a.id === due.id ? { ...a, staleLines: 1000 } : a));
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE));
    expect(cellOf(scene, due.id).worn).toBe(true);
    expect(cellOf(scene, due.id).over).toBeUndefined();
    const unaudited = map.areas.find((a) => a.status === 'unaudited')!;
    expect(cellOf(scene, unaudited.id).over).toMatchObject({ kind: 'hatch' });
  });
});

describe('area icons', () => {
  const GLYPHS = { dot: '<circle cx="10" cy="10" r="4" fill="currentColor" stroke="none"/>' };
  const areas = map.areas.map((a) => (a.id === 'geom' ? { ...a, icon: 'dot' } : a.id === 'ui.menu' ? { ...a, icon: 'unknown' } : a));
  const paintOf = (data: AuditCellData, pose: { x: number; y: number; width: number; height: number }) =>
    AUDIT_PAINTER.paint({ data } as Parameters<typeof AUDIT_PAINTER.paint>[0], pose);
  const isIcon = (c: { kind: string; transform?: unknown }) => c.kind === 'group' && c.transform !== undefined;

  it("gives a cell its icon's shapes, and none to an area with no icon or one the map has no glyph for", () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE, new Map(), null, Infinity, new Map(), GLYPHS));
    expect(cellOf(scene, 'geom').icon).toHaveLength(1);
    expect(cellOf(scene, 'ui.menu').icon).toBeUndefined();
    expect(cellOf(scene, 'core.scene').icon).toBeUndefined();
  });

  it("draws it centered at one size in the cell's ink, muted, under the badges and the label", () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE, new Map(), null, Infinity, new Map(), GLYPHS));
    const data = cellOf(scene, 'geom');
    for (const pose of [{ x: 100, y: 50, width: 120, height: 80 }, { x: 0, y: 0, width: 300, height: 200 }]) {
      const cmds = paintOf(data, pose);
      const at = cmds.findIndex(isIcon);
      const icon = cmds[at] as { alpha: number; transform: ArrayLike<number>; children: { fill: { paint: { color: string } } }[] };
      const [k, , , , , , tx, ty] = Array.from(icon.transform);
      expect(k! * 20).toBe(ICON.size);
      expect([tx, ty]).toEqual([pose.x + (pose.width - ICON.size) / 2, pose.y + (pose.height - ICON.size) / 2]);
      expect(icon.alpha).toBeLessThan(0.5);
      expect(icon.children[0]!.fill.paint.color).toBe(data.ink);
      // Only the cell's fill, hatch, and edge come before it.
      expect(at).toBe(data.over ? 3 : 2);
    }
  });

  it('leaves it out of a cell too small to hold it', () => {
    const scene = createAuditScene();
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE, new Map(), null, Infinity, new Map(), GLYPHS));
    expect(paintOf(cellOf(scene, 'geom'), { x: 0, y: 0, width: ICON.size + 2 * ICON.margin - 1, height: 200 }).some(isIcon)).toBe(false);
  });
});

describe('pips', () => {
  it('wrap to a row below once a row holds what the cell is wide enough for', () => {
    expect(pipsPerRowIn(40)).toBe(5);
    expect(pipsPerRowIn(34)).toBe(5);
    expect(pipsPerRowIn(33)).toBe(4);
    expect(pipsPerRowIn(16)).toBe(2);
    expect(pipsPerRowIn(6)).toBe(1);
    expect(pipCountOf(4)).toBe(4);
    expect(pipCountOf(9)).toBe(5);
    expect(pipCountOf(10)).toBe(2);
  });

  it('give a pinned area a pin in its queue number\'s corner, at its size, left of the number', () => {
    const scene = createAuditScene();
    const areas = map.areas.map((a) => (a.id === 'geom' ? { ...a, pinned: true } : a));
    syncAuditScene(scene, auditNodeSpecs(areas, layoutMap(areas, 900, 400), PALETTE));
    const pinned = cellOf(scene, 'geom');
    expect(pinned.pinned).toBe(true);
    expect(cellOf(scene, 'core.ops').pinned).toBeUndefined();
    const pose = { x: 0, y: 0, width: 120, height: 80 };
    const paint = (data: AuditCellData) => AUDIT_PAINTER.paint({ data } as Parameters<typeof AUDIT_PAINTER.paint>[0], pose);
    // The corner's marks are drawn in the clipped group of texts that ends the cell: a number alone, or a pin before it.
    const corner = (data: AuditCellData) => {
      const last = paint(data).at(-1)!;
      return last.kind === 'group' ? last.children : [];
    };
    const queued = { ...pinned, queue: 7, label: [] };
    expect(corner(queued).length - corner({ ...queued, pinned: false }).length).toBe(2);
    const [number, head] = corner(queued);
    expect(number).toMatchObject({ kind: 'text' });
    expect(head).toMatchObject({ kind: 'path' });
    // A padlock joins them, left of the pin: a body and a shackle.
    expect(corner({ ...queued, locked: true }).length - corner(queued).length).toBe(2);
  });
});

describe('outline', () => {
  const p = { x: 0, y: 0, width: 100, height: 60 };
  it('is the inset rectangle on a cell with no cut corner', () => {
    expect(outline(p, 5, 0)).toEqual({ kind: 'rect', x: 5, y: 5, width: 90, height: 50 });
  });

  it('cuts its bottom-left corner parallel to the worn corner, moved in as far as the outline is', () => {
    const path = outline(p, 5, 12);
    expect(path.kind).not.toBe('rect');
    // The diagonal sits `by` in from the cut: x + (bottom - y) = cut + by·√2 on every point of it.
    const c = 12 - 5 * (2 - Math.SQRT2);
    for (const [x, y] of [[5 + c, 55], [5, 55 - c]] as const) expect(x + (60 - y)).toBeCloseTo(12 + 5 * Math.SQRT2);
  });

  it('keeps square corners where the outline sits inside the cut', () => {
    expect(outline(p, 30, 12).kind).toBe('rect');
  });
});

describe('a raised map', () => {
  it('stands each area its rise high at the top level, the flat ones drawn before the raised', () => {
    const scene = createAuditScene();
    const layout = layoutMap(map.areas, 900, 400);
    syncAuditScene(scene, auditNodeSpecs(map.areas, layout, PALETTE, new Map(), null, Infinity, new Map(), {}, null, 1, undefined, null, false,
      new Map([['core.ops', 12]])));
    expect(cellOf(scene, 'core.ops').rise).toBe(12);
    expect(cellOf(scene, 'core.debug').rise).toBeUndefined();
    const cells = scene.roots.filter((id) => map.areas.some((a) => a.id === id));
    expect(cells).toHaveLength(map.areas.length);
    expect(cells.at(-1)).toBe('core.ops');
  });

  it('draws a raised cell after every cell its walls and lid rise into, wherever their centers lie', () => {
    // `above` is flat and mostly to the left, over `box`'s left wall; `right` is raised, beside `box`; `front` is raised,
    // below `box`, which rises into it.
    const box = { id: 'box', x: 100, y: 100, width: 40, height: 40 };
    const above = { id: 'above', x: 0, y: 60, width: 110, height: 40 };
    const right = { id: 'right', x: 140, y: 100, width: 40, height: 40 };
    const front = { id: 'front', x: 60, y: 140, width: 60, height: 40 };
    const rises = new Map([['box', 20], ['right', 20], ['front', 20]]);
    expect(backToFront([box, front, above, right], rises).map((c) => c.id)).toEqual(['above', 'right', 'box', 'front']);
  });

  it("breathes a live flat cell's whole fill toward its live color, with no outline", () => {
    const cell = { kind: 'audit-cell', fill: { color: 'oklch(0.8 0.1 80)' }, edge: '#fff', ink: '#000', dots: 0, font: 'a', numericFont: 'a', live: 'oklch(0.5 0.2 280)' } as const;
    const pose = { x: 0, y: 0, width: 30, height: 10 };
    const fillAt = (pulse: number) => (AUDIT_PAINTER.paint({ data: { ...cell, pulse } } as never, pose) as unknown as { fill?: { paint: { color: string } } }[])[0]!.fill!.paint.color;
    expect(fillAt(0)).toBe('oklch(0.8000 0.1000 80.00)');
    expect(fillAt(1)).not.toBe(fillAt(0));
    const strokes = (AUDIT_PAINTER.paint({ data: { ...cell, pulse: 1 } } as never, pose) as unknown as { stroke?: { paint: { color: string } } }[]).filter((c) => c.stroke?.paint.color === cell.live);
    expect(strokes).toEqual([]);
  });

  it("draws a raised cell's walls and its lid above its footprint, and picks by the whole block", () => {
    const cell = { kind: 'audit-cell', fill: { color: 'oklch(0.8 0.1 80)' }, edge: '#fff', ink: '#000', dots: 0, pulse: 1, font: 'a', numericFont: 'a', rise: 8 } as AuditCellData;
    const pose = { x: 0, y: 20, width: 30, height: 10 };
    const [box] = AUDIT_PAINTER.paint({ data: cell } as never, pose) as unknown as [{ alpha: number; children: { transform?: Float32Array }[] }];
    expect(box.alpha).toBe(0.8);
    expect(Array.from(box.children.at(-1)!.transform!)).toEqual([1, 0, 0, 0, 1, 0, 4, -6, 1]);
    expect(AUDIT_PAINTER.bounds!({ data: cell } as never, pose)).toEqual({ x: -2, y: 12, width: 38, height: 20 });
  });
});
