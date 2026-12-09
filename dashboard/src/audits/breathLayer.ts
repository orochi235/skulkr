/**
 * A live cell's breath, drawn on a layer of its own over the map: a copy of the cell at full breath, which the treemap
 * draws on a canvas of its own and fades with a CSS animation while the map's own cell holds still under it.
 */
import { asNodeId, type NodeId, type RectPose } from '@weasel-js/core';
import type { AuditCellData } from './auditPainter';
import type { AuditNodeSpec } from './auditScene';

/** The id of the copy that breathes for the cell `id`. */
export const breathIdOf = (id: string): NodeId => asNodeId(`breath:${id}`);

/** The breathing copy of a live cell whose box on the map, at the top level, is `box`: unpickable, so a press lands on
 *  the cell under it. */
export const breathSpecFor = (id: string, box: RectPose, data: AuditCellData): AuditNodeSpec =>
  ({ id: breathIdOf(id), parent: null, layer: 'breath', pickable: false, pose: box, data });
