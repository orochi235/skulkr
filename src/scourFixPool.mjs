/**
 * Pooled fix runs, `skulkr scour fix <area> <area>…` (docs/scour.md "Pooled fix runs"): one fixer, worktree and branch
 * over several small areas, as one fix run whose record holds each area's batch, so ledgers, the registry and the Scour
 * page stay per area. The areas are the ones a guided drive would pool (`scourGuidePick.mjs`), and ids repeat across
 * them, so the fixer names each defect `<area> D3`: in its verdict lines (`[<area> D3]`) and its trailers, one
 * `Defect: <area> D3` line per defect, as a guided group's session does. A fix run over one area is unchanged.
 */
import { scourVerdictsOf } from './fixVerdicts.mjs';
import { groupSharesOf } from './guidedCost.mjs';
import { JOB_IN } from './config.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { moveLedgerAfterFix } from './scourMove.mjs';

/** The id a pooled fixer is handed for area `area`'s defect `id`. */
export const pooledIdOf = (area, id) => `${area} ${id}`;

/** What opens a pooled batch's defects file: its areas and the naming rule ids repeating across them needs. */
export const poolHeadOf = (areas) => [
  `# Pooled fix: ${areas.join(', ')}`,
  '',
  `These areas' defects share one batch. Defect ids repeat across them, so each is headed \`[<area> D3]\`: lead its verdict line with that, \`[${areas[0]} D3]\`, and name each fix with one \`Defect: <area> D3\` line per defect it fixes (\`Defect: ${areas[0]} D3\`). A bare \`D3\` counts for no area.`,
  '',
  '',
].join('\n');

/** A pooled batch's defects file: `poolHeadOf`, then each area's findings (`findings`, `scourFindingsMarkdown`) with
 *  every id it heads or cites qualified by its area. `parts` is `[{ area, defects }]`. */
export const poolFindingsMarkdown = (parts, findings) => poolHeadOf(parts.map((p) => p.area)) + parts.map(({ area, defects }) => [
  `# ${area}`,
  '',
  findings(defects).replace(/\[([DF]\d+)\]/g, (_, id) => `[${pooledIdOf(area, id)}]`),
].join('\n')).join('\n');

/** What a pooled fixer's brief says its findings are. */
export const poolSource = (id, commit, at, areas, n) => [
  `No round's reviewers ran here. These ${n} defects come from the saturation ledgers of ${areas.length} areas, ${areas.join(', ')}:`,
  `many blind reviews of each, folded into distinct defects. They are in \`${JOB_IN}/${id}/scour.md\`, each headed by its`,
  `area and id in brackets. You are at ${commit.slice(0, 10)}, ${at}, and the code may have changed since the ledgers:`,
  'check each still applies first (`not a defect (no longer applies)` when it is gone).',
  'Lead each verdict line with its area and id in brackets, `[<area> D7]`, and give `scour` as where it came from. They count in N.',
  'After any verdict but `fixed`, say why in a sentence or two on the same line: it is kept as the reason.',
  'End each commit message with one trailer line per defect it fixes, `Defect: <area> D7`; a commit fixing none, such',
  'as a lint fix, takes no trailer. A bare `Defect: D7` counts for no area.',
].join('\n');

/** Area `area`'s lines of a pooled fixer's `report`, each `[<area> D3]` made `[D3]`, so the one-area reader takes them. */
export const areaReportOf = (report, area) => {
  const head = `[${area} `;
  return String(report ?? '').split('\n').filter((l) => l.includes(head)).map((l) => l.split(head).join('[')).join('\n');
};

/** `map`'s (`trailerFixesOf`'s or `revertedDefectsOf`'s, keyed `<area> D3`) entries for area `area`, keyed `D3`. */
export const ownOf = (keyed, area) => {
  const head = `${area} `;
  if (keyed instanceof Map) return new Map([...keyed].filter(([k]) => k.startsWith(head)).map(([k, v]) => [k.slice(head.length), v]));
  return new Set([...keyed].filter((k) => k.startsWith(head)).map((k) => k.slice(head.length)));
};

/** Each part's verdicts from a pooled fixer's `report`: `scourVerdictsOf` over its area's lines, then `read(verdicts,
 *  area)`, the caller's trailer and revert reading for that area. */
export const poolVerdictsOf = (report, parts, read) => parts.map(({ area, defects }) =>
  read(scourVerdictsOf(areaReportOf(report, area), defects.map((d) => d.id)), area));

/** Each part's share of a pooled batch's `costUsd`, by the defects it closed (`groupSharesOf`), as a guided group's. */
export const poolSharesOf = (costUsd, verdicts) => groupSharesOf(costUsd, verdicts);

/** Whether `record` is a pooled fix run's: unguided, over more than one area. */
export const isPooled = (record) => Boolean(record?.pooled) && !record.guided && (record.areas?.length ?? 0) > 1;

/** The landing hooks `fixBatches` gives a pooled run's lead (`landFixRun`'s `group`): the other areas' lanes on the
 *  shared `branch`, and each released and its ledger moved once the landing lands. */
export const poolHooksOf = (cfg, root, record, lead, branch, say) => {
  const others = record.areas.map((a) => a.area).filter((a) => a !== lead);
  return {
    lanes: others.map((area) => ({ area, branch })),
    verified: () => {},
    landed: () => {
      for (const area of others) {
        releaseFinished(cfg, 'fix', area);
        moveLedgerAfterFix(cfg, root, area, record.run, say);
      }
    },
    ended: () => {},
  };
};
