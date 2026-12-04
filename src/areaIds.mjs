/** How a scour subarea's id is made from its partition area's, apart from the cutting in `scourAreas.mjs`, so a module
 *  that only reads ids (tiers) need not load the partition. */

/** The subarea id of part `n` (from 1) of the area `id`. */
export const subareaIdOf = (id, n) => `${id}_${n}`;

/** The partition area a scour area id belongs to: its parent for a subarea (`core.canvas_2`), else itself. No area id
 *  holds `_`, so the suffix always means a part. */
export const partitionAreaOf = (id) => id.replace(/_\d+$/, '');
