/** `skulkr scour ingest` and `skulkr scour fold`: reports written elsewhere, and reports not yet folded, brought into a ledger. */
import { existsSync, readFileSync } from 'node:fs';
import { loggingSay } from './delveLive.mjs';
import { freezeCommitOf, ledgerOf, withLedgerHeld } from './ledger.mjs';
import { createSaturateContext } from './saturateJobs.mjs';
import { scourAreasAt } from './scourAreas.mjs';
import { foldPending, stageReport } from './scourFold.mjs';
import { pad, withFrozen } from './scourFrozen.mjs';
import { splitReportOf } from './scourIngestSplit.mjs';
import { startScourLedger } from './scourSplit.mjs';
import { scourRuleOf } from './scourPrice.mjs';
import { tierFor } from './tiers.mjs';

/**
 * Stages an externally written report in `id`'s ledger as one occasion. Where scour has cut `id` into parts, each
 * part takes it, with the findings in its own files (`splitReportOf`). An area whose tier is `off` takes none, unless `args.force`. Answers the ledger, or the parts' ledgers.
 */
export const ingestReport = async (cfg, runner, root, id, path, source, args, tell) => {
  if (!source) throw new Error('ingest wants --source <name>: who wrote the report');
  if (!existsSync(path)) throw new Error(`no report at ${path}`);
  const text = readFileSync(path, 'utf8');
  const off = (area) => !args?.force && tierFor(cfg)(area) === 'off';
  const areas = scourAreasAt(cfg, root, 'HEAD');
  const parts = areas.some((a) => a.id === id) ? [] : areas.filter((a) => a.parent === id);
  if (!parts.length) {
    if (off(id)) return skipOff(id, tell);
    return ingestText(cfg, root, id, text, source, args, tell);
  }
  const { reports, empty, leftOut } = splitReportOf(text, id, parts);
  tell(`ingest ${id}: cut into ${parts.map((p) => p.id).join(', ')}; each takes the report with the findings in its files`);
  for (const line of leftOut) tell(`ingest ${id}: left out, citing no part's file: ${line}`);
  const out = [];
  for (const p of parts) out.push(off(p.id) ? skipOff(p.id, tell) : await ingestText(cfg, root, p.id, reports.get(p.id), source, args, tell, empty.has(p.id)));
  return out.filter(Boolean);
};

/** Says `id` takes no report, its tier being `off` (README "Tiers"); answers null. */
const skipOff = (id, tell) => {
  tell(`ingest ${id}: skipped, its tier is off (--force takes the report anyway; \`skulkr tier ${id} 3\` takes them again)`);
  return null;
};

/**
 * Stages report `text` in `id`'s ledger as one occasion, unfolded: no worktree and no matcher, so filing a report costs
 * a file write (Mike, 2026-12-04: "just file the goddamn bug. if it doesn't match later, fine"). The area's next delve,
 * or `scour fold`, matches it. Answers the ledger.
 */
const ingestText = async (cfg, root, id, text, source, args, tell, empty = false) => withLedgerHeld(cfg, id, { fresh: false, about: { does: 'ingest' } }, async (held) => {
  const say = loggingSay(cfg, id, tell);
  const wanted = args.at === undefined ? undefined : freezeCommitOf(cfg, root, args.at);
  const ledger = held ?? await startScourLedger(cfg, root, id, wanted ?? freezeCommitOf(cfg, root), `a finding ingested into ${id}`);
  const key = `${pad(ledger.occasions.length + (ledger.unfolded?.length ?? 0) + 1)}-${source}`;
  const reviewed = wanted !== undefined && wanted !== ledger.commit ? wanted : undefined;
  const next = stageReport(cfg, ledger, { key, source, kind: 'ingest', text, findings: [], costUsd: 0, minutes: 0, reviewed, empty });
  say(`ingest ${id}: staged as ${key}${reviewed ? `, reviewed at ${reviewed.slice(0, 10)}` : ''}; its next delve or \`skulkr scour fold ${id}\` matches it`);
  return next;
});

/** Folds `id`'s unfolded reports into its ledger, as after a matcher failure. Answers the ledger. */
export const foldReports = async (cfg, runner, root, id, args, tell) => {
  if (!ledgerOf(cfg, id)) throw new Error(`${id} has no scour ledger`);
  return withFrozen(cfg, root, id, { fresh: false, about: { does: 'fold' }, say: tell }, async ({ ledger, frozen, base, commit, say }) => {
    if (!ledger.unfolded?.length) {
      say(`fold ${id}: nothing to fold`);
      return ledger;
    }
    const ctx = createSaturateContext({ cfg, runner, frozen, base, commit, area: id, say });
    return foldPending(ctx, ledger, () => scourRuleOf(cfg, root, args));
  });
};
