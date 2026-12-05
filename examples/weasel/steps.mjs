/**
 * weasel's failed postbuild steps run on their own, for the check on `main`'s tip (the preflight's `steps`): the
 * preflight runs the checks and tests but not the gate's postbuild, so without this a postbuild failure `main` has too
 * reads as the batch's.
 */

/** The packages a `check:unnameable` failure lists (`  @weasel-js/diagram: FitNode`), by short name. */
export const unnameablePackagesIn = (text) =>
  [...new Set([...text.matchAll(/^(?:postbuild\| )?\s+@weasel-js\/([\w.-]+): \S/gm)].map((m) => m[1]))];

/**
 * The command running failed step `step` alone, or null where none is known. `check:unnameable` runs over the packages
 * the gate's log says failed, built first; with none named it would build every package, so it gives none.
 */
export const rerunStep = (step, text) => {
  if (step !== 'npm run check:unnameable') return null;
  const names = unnameablePackagesIn(text);
  if (!names.length) return null;
  const dirs = names.map((n) => `$(ls -d packages/${n} apps/${n} 2>/dev/null)`).join(' ');
  return `npm run -s check:unnameable -- --build ${dirs}`;
};
