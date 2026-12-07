/** The marks in an audit cell's bottom-right corner: its queue number, the wrench, the queues' flags, the pin, and the
 *  padlock. */
import { textCommandFromRuns, type DrawCommand, type RectPose } from '@weasel-js/core';
import { circlePath, pathFromD } from '@weasel-js/geom';
import { glyphCommands, glyphPathsOf } from './glyph';
import type { FixMark, QueueFlag } from './skulkrMap.types';
import { FIX_GLYPHS, FLAG_GLYPHS, LOCK_WIDTH, PIN_WIDTH, padlockShapeAt, pinShapeAt } from './markShapes';

export interface CornerMarks {
  readonly queue?: number;
  readonly fix?: FixMark;
  readonly flags?: readonly QueueFlag[];
  readonly pinned?: boolean;
  readonly locked?: boolean;
}

type Mark =
  | { readonly kind: 'number'; readonly n: number }
  | { readonly kind: 'fix'; readonly fix: FixMark }
  | { readonly kind: 'flag'; readonly flag: QueueFlag }
  | { readonly kind: 'pin' }
  | { readonly kind: 'lock' };

/** Where one mark sits: its left edge and top, and its width. */
export interface PlacedMark { readonly kind: Mark['kind']; readonly x: number; readonly top: number; readonly width: number }

/** The width `n` digits take at `size`, roughly: enough to set a number against the right edge. */
const digitsWidth = (n: number, size: number) => String(n).length * size * 0.5;

/** The size a queue number is set at in a cell `p`: 13px, or as large as fits a cell too small for that, down to 6. */
function queueSizeIn(queue: number, p: { width: number; height: number }): number {
  let size = 13;
  while (size > 6 && (digitsWidth(queue, size) > p.width - 2 || size > p.height - 2)) size -= 1;
  return size;
}

/** The marks `d` wears, right to left. */
const marksOf = (d: CornerMarks): Mark[] => [
  ...(d.queue !== undefined ? [{ kind: 'number' as const, n: d.queue }] : []),
  ...(d.fix ? [{ kind: 'fix' as const, fix: d.fix }] : []),
  ...(d.flags ?? []).map((flag) => ({ kind: 'flag' as const, flag })),
  ...(d.pinned ? [{ kind: 'pin' as const }] : []),
  ...(d.locked ? [{ kind: 'lock' as const }] : []),
];

const widthOf = (m: Mark, size: number): number =>
  m.kind === 'number' ? digitsWidth(m.n, size) : m.kind === 'pin' ? size * PIN_WIDTH : m.kind === 'lock' ? size * LOCK_WIDTH : size;

/** Gap between stacked marks. */
const STACK_GAP = 1;

/**
 * Where `d`'s marks sit in a cell `p`, and at what size: in one row against the bottom-right corner, right to left, or,
 * in a cell too thin for that row and tall enough to stack them, one per row, upward from the corner.
 */
export function cornerLayoutIn(d: CornerMarks, p: RectPose): { readonly size: number; readonly marks: readonly PlacedMark[] } {
  const marks = marksOf(d);
  if (marks.length === 0) return { size: 0, marks: [] };
  const size = queueSizeIn(d.queue ?? 0, p);
  const widths = marks.map((m) => widthOf(m, size));
  const rowWidth = widths.reduce((a, b) => a + b, 0);
  const stackHeight = marks.length * size + (marks.length - 1) * STACK_GAP;
  const stack = marks.length > 1 && rowWidth > p.width - 2 && stackHeight <= p.height - 2;
  const span = stack ? Math.max(...widths) : rowWidth;
  const inset = Math.min(4, (p.width - span) / 2);
  const right = p.x + p.width - inset;
  const bottomTop = p.y + p.height - size - Math.min(4, (p.height - (stack ? stackHeight : size)) / 2);
  let x = right;
  return {
    size,
    marks: marks.map((m, i) => {
      if (stack) return { kind: m.kind, x: right - widths[i]!, top: bottomTop - i * (size + STACK_GAP), width: widths[i]! };
      x -= widths[i]!;
      return { kind: m.kind, x, top: bottomTop, width: widths[i]! };
    }),
  };
}

/** `d`'s corner marks in a cell `p`, inked `ink`, its number set in `font`. */
export function cornerMarkCommandsIn(d: CornerMarks, p: RectPose, ink: string, font: string): DrawCommand[] {
  const { size, marks } = cornerLayoutIn(d, p);
  const all = marksOf(d);
  return marks.flatMap((at, i): DrawCommand[] => {
    const m = all[i]!;
    switch (m.kind) {
      case 'number':
        return [textCommandFromRuns(at.x, at.top, [{ text: String(m.n), fill: { paint: { color: ink } } }], { fontFamily: font, fontSize: size, fontWeight: 700 })];
      case 'fix': return [glyphCommands(glyphPathsOf(FIX_GLYPHS[m.fix]), { x: at.x, y: at.top, size }, ink, 1)];
      case 'flag': return [glyphCommands(glyphPathsOf(FLAG_GLYPHS[m.flag]), { x: at.x, y: at.top, size }, ink, 1)];
      case 'pin': {
        const { head, needle } = pinShapeAt(at.x + at.width * 0.4, at.top, size);
        return [
          { kind: 'path', path: circlePath(head.cx, head.cy, head.r, 16), fill: { paint: { color: ink } } },
          { kind: 'path', path: pathFromD(`M ${needle.x} ${needle.from} V ${needle.to}`), stroke: { paint: { color: ink }, width: needle.width } },
        ];
      }
      case 'lock': {
        const { body, shackle } = padlockShapeAt(at.x + at.width * 0.45, at.top, size);
        return [
          { kind: 'path', path: { kind: 'rect', ...body }, fill: { paint: { color: ink } } },
          { kind: 'path', path: pathFromD(shackle.d), stroke: { paint: { color: ink }, width: shackle.width } },
        ];
      }
    }
  });
}
