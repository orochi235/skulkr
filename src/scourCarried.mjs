/**
 * A defect a split or a carry moved into another ledger (docs/scour.md "Carry"): numbered afresh there, with its
 * donor's id, commit and sightings under `carried`, and, where it had been carried before, that link under
 * `carried.from`. How a carried defect closed is read through these links from where it was found, never copied.
 */

/** `d` as the ledger it moves into holds it, numbered `id`: no sightings of its own, `donor`'s under `carried`. */
export const carriedDefectOf = (d, donor, id) => {
  const { sightings = [], sources: _, firstOccasion: __, movedTo: ___, carried, ...rest } = d;
  return { ...rest, id, sightings: [], sources: {}, carried: { area: donor.area, commit: donor.commit, id: d.id, sightings, ...(carried?.area ? { from: carried } : {}) } };
};

/**
 * The passes a split's part or a carry's fresh receiver keeps from `donor` (estimates read them through
 * `withInherited`): its occasions, `after`, the pass its code last moved after, and `lines`, its size where known, which
 * scales their cost to the receiver's (`nextPriceOf`).
 */
export const carriedPassesOf = (donor, after) => ({
  area: donor.area, commit: donor.commit, ...(donor.reviewAt ? { reviewAt: donor.reviewAt } : {}), occasions: donor.occasions, after,
  ...(donor.lines ? { lines: donor.lines } : {}),
});

/** The places `d` was carried from, nearest first: each `{ area, commit, id }`; none for a defect found where it is. */
export const carriedLinksOf = (d) => {
  const out = [];
  for (let c = d?.carried; c?.area; c = c.from) out.push(c);
  return out;
};

/** A ledger's key as the registry's sightings name it: `<area>@<its commit's first 10>`. */
export const ledgerKeyOf = (area, commit) => `${area}@${String(commit).slice(0, 10)}`;
