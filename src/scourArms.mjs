/**
 * `skulkr scour arms`: the subarea size experiment's read (docs/scour.md "Subareas"): each arm's areas and what their
 * delves found, and the prior, a fit of findings and cost per pass against area size over every recorded pass.
 */
import { existsSync, readdirSync } from 'node:fs';
import { ledgerOf } from './ledger.mjs';
import { armOf, scourAreasAt } from './scourAreas.mjs';
import { ledgerLinesOf } from './scourLines.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

/** An arm's name: its target, or `whole` for the control. */
const armName = (target) => (target === null ? 'whole' : String(target));

/**
 * The arm a ledger's passes measure, or undefined for none: the `target` a fresh ledger recorded; else, for a ledger
 * from before the arms, its area's arm from `armOf` while the area is still whole, since its passes then read the area
 * at the size its arm leaves it. A whole area's old ledger whose arm has since cut it measured no arm.
 */
export const armOfLedger = (ledger, arms, cut) => {
  if ('target' in ledger) return ledger.target;
  if (cut.has(ledger.area)) return undefined;
  return armOf(ledger.area, arms);
};

/** Least squares of log y on log x: `y ≈ a · x^b`, over points with both positive; null under two. */
export const powerFitOf = (points) => {
  const pts = points.filter(([x, y]) => x > 0 && y > 0).map(([x, y]) => [Math.log(x), Math.log(y)]);
  if (pts.length < 2) return null;
  const n = pts.length, mx = pts.reduce((s, [x]) => s + x, 0) / n, my = pts.reduce((s, [, y]) => s + y, 0) / n;
  const sxx = pts.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  if (sxx === 0) return null;
  const b = pts.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / sxx;
  return { a: Math.exp(my - b * mx), b, n };
};

const at = (fit, x) => (fit ? fit.a * x ** fit.b : null);

/** The median of `xs`, null when empty. */
const medianOf = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * The experiment over `ledgers` (each `{ area, lines, occasions, defects, target? }`), `arms`, and `cut`, the areas
 * cut into parts now. `byArm`: per arm, its areas, their lines, passes and dollars, distinct defects, and the new ones in
 * each area's first three passes. `prior`: findings and dollars per pass fitted on area lines over the first three
 * passes of `source` in every ledger (later passes mostly re-sight), and each arm's prediction at its target, the
 * control's at its areas' median size.
 */
export const armsReadOf = (ledgers, arms, cut, source = 'claude') => {
  const byArm = new Map(arms.map((t) => [armName(t), { arm: armName(t), target: t, areas: 0, kloc: 0, passes: 0, usd: 0, distinct: 0, earlyNew: 0, lines: [] }]));
  const points = [];
  for (const l of ledgers) {
    const early = l.occasions.filter((o) => o.source === source).slice(0, 3);
    for (const o of early) if (l.lines) points.push({ lines: l.lines, findings: o.findings ?? 0, usd: o.costUsd ?? 0 });
    const target = armOfLedger(l, arms, cut);
    if (target === undefined) continue;
    const row = byArm.get(armName(target));
    if (!row) continue;
    const firstThree = new Set(l.occasions.slice(0, 3).map((o) => o.n));
    row.areas += 1;
    row.kloc += (l.lines ?? 0) / 1000;
    row.lines.push(l.lines ?? 0);
    row.passes += l.occasions.length;
    row.usd += l.occasions.reduce((s, o) => s + (o.costUsd ?? 0), 0);
    // Own sightings only: a defect a part carries from its parent counts once one of the part's passes sees it.
    row.distinct += l.defects.filter((d) => !d.carried || d.sightings.length).length;
    row.earlyNew += l.defects.filter((d) => firstThree.has(d.firstOccasion)).length;
  }
  const findingsFit = powerFitOf(points.map((p) => [p.lines, p.findings]));
  const usdFit = powerFitOf(points.map((p) => [p.lines, p.usd]));
  const rows = [...byArm.values()].map(({ lines, ...r }) => {
    const size = r.target ?? medianOf(lines);
    const findings = size === null ? null : at(findingsFit, size), usd = size === null ? null : at(usdFit, size);
    return {
      ...r,
      distinctPerKloc: r.kloc ? r.distinct / r.kloc : null,
      usdPerDistinct: r.distinct ? r.usd / r.distinct : null,
      prior: { lines: size, findingsPerPass: findings, usdPerPass: usd, findingsPerUsd: findings !== null && usd ? findings / usd : null, findingsPerKlocPass: findings !== null && size ? (1000 * findings) / size : null },
    };
  });
  return { arms: rows, prior: { source, passes: points.length, findings: findingsFit, usd: usdFit } };
};

/** Every live ledger in `cfg`'s state, its `lines` filled in where it lacks them. */
const liveLedgersIn = (cfg, root) => {
  const dir = scourStateDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((id) => {
    const l = ledgerOf(cfg, id);
    if (!l || l.area !== id) return [];
    return [l.lines === undefined ? { ...l, lines: ledgerLinesOf(cfg, root, l, id) } : l];
  });
};

const f = (n, digits, width) => (n === null || n === undefined ? '–' : n.toFixed(digits)).padStart(width);

/** The read as terminal lines, numbers right-aligned. */
export const armsReadLines = ({ arms, prior }) => {
  const fit = (x, unit) => (x ? `${x.a.toPrecision(3)} · lines^${x.b.toFixed(2)} ${unit}` : 'too few passes');
  return [
    'arm    areas   kloc  passes   distinct  /kloc  $/defect  new in 3',
    ...arms.map((r) => [r.arm.padEnd(5), String(r.areas).padStart(6), f(r.kloc, 1, 6), String(r.passes).padStart(7), String(r.distinct).padStart(10), f(r.distinctPerKloc, 2, 6), f(r.usdPerDistinct, 2, 9), String(r.earlyNew).padStart(9)].join(' ')),
    '',
    `prior, over the first 3 ${prior.source} passes of every ledger (${prior.passes} passes):`,
    `  findings per pass ≈ ${fit(prior.findings, '')}`,
    `  dollars per pass  ≈ ${fit(prior.usd, '')}`,
    'arm     lines  findings/pass  $/pass  findings/$  findings/kloc/pass',
    ...arms.map((r) => [r.arm.padEnd(5), f(r.prior.lines, 0, 7), f(r.prior.findingsPerPass, 2, 14), f(r.prior.usdPerPass, 2, 7), f(r.prior.findingsPerUsd, 2, 11), f(r.prior.findingsPerKlocPass, 2, 19)].join(' ')),
  ];
};

/** `skulkr scour arms [--json]`. */
export const scourArmsCommand = (cfg, root, args, say) => {
  const arms = cfg.saturate?.subareas?.arms ?? [];
  if (!arms.length) throw new Error('no subarea arms are configured (saturate.subareas.arms)');
  const cut = new Set(scourAreasAt(cfg, root, cfg.git.main).flatMap((a) => (a.parent ? [a.parent] : [])));
  const read = armsReadOf(liveLedgersIn(cfg, root), arms, cut);
  if (args.json) say(JSON.stringify(read));
  else for (const line of armsReadLines(read)) say(line);
  return read;
};
