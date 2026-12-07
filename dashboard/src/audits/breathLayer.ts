/**
 * A live cell's breath, drawn on a layer of its own over the map: a copy of the cell that breathes while the map's own
 * cell holds still under it. A breath step then changes only the copies, and the map's layer, unchanged between
 * refreshes, is kept by the canvas as pixels rather than drawn again every step.
 */
import { asNodeId, type NodeId, type RectPose } from '@weasel-js/core';
import type { AuditCellData } from './auditPainter';
import type { AuditNodeSpec, AuditScene } from './auditScene';

/** The id of the copy that breathes for the cell `id`. */
export const breathIdOf = (id: string): NodeId => asNodeId(`breath:${id}`);

/** The breathing copy of a live cell whose box on the map, at the top level, is `box`: unpickable, so a press lands on
 *  the cell under it. */
export const breathSpecFor = (id: string, box: RectPose, data: AuditCellData): AuditNodeSpec =>
  ({ id: breathIdOf(id), parent: null, layer: 'breath', pickable: false, pose: box, data });

/** Set the breath (`breath.ts`) on the copies `ids` name. */
export function breathe(scene: AuditScene, ids: readonly NodeId[], pulse: number): void {
  scene.untracked(() => {
    for (const id of ids) {
      const node = scene.get(id);
      if (node?.data.kind === 'audit-cell' && node.data.pulse !== pulse) scene.update(id, { data: { ...node.data, pulse } });
    }
  });
}
