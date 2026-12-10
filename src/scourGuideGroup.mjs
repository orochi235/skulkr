/**
 * Guided groups, `skulkr scour drive <area> <area>…` (docs/scour.md "Guided groups"): one fixer session, worktree and
 * branch over several areas, as one fix run whose record holds each area's batch, so ledgers, the registry and the
 * Scour page stay per area. Defect ids repeat across areas, so an area counts only the `Defect: <area> D3` trailer
 * form. `--land` from any area verifies the branch once and lands every area in one batch. A group opened before one
 * run held it kept a run per area; those still land here, each area's record and jobs in its member's own directory.
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { removeWorktree } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { areaOf, areasOfRun, withAreaEdited } from './fixRun.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { freezeCommitOf, ledgerOf, withLedgerHeld } from './ledger.mjs';
import { landed } from './scourCycles.mjs';
import { claimFixRunIn, fixBatchesFor, landFixRun } from './scourFix.mjs';
import { dropFromFixQueue } from './scourFixQueue.mjs';
import { stackBranchFor } from './scourFixBase.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { guidedLandedOf } from './scourGuideList.mjs';
import { GUIDED } from './scourGuideLog.mjs';
import { recordGuideBatch, writeGuideBatch } from './scourGuideBatch.mjs';
import { addGuideTree, holdFor, jobDirOf, lockOf, requireSession } from './scourGuideRun.mjs';
import { aliasesFor, formerIdsIn } from './scourIds.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { moveLedgerAfterFix } from './scourMove.mjs';
import { filesOf } from './scourTriage.mjs';
import { requireAreaFilesAt } from './scourAreas.mjs';

/** The most defects a group takes from one area, all in its one batch. */
export const GROUP_MAX = 32;

/** What opens each area's defects file: the trailer rule a group needs. */
const headOf = (areas) => [
  `# Guided group: ${areas.join(', ')}`,
  '',
  `These areas share one branch and worktree. Defect ids repeat across them, so name each fix with one \`Defect: <area> D3\` line per defect it fixes (\`Defect: ${areas[0]} D3\`). A bare \`Defect: D3\` counts for no area.`,
  '',
  '',
].join('\n');

/** The areas of open guided group run `open` not yet landed, in the group's order: `{ area, run, dir, guide }`, `run`
 *  and `dir` where the area's record and jobs live (`fixRun.mjs`), `guide` its batch's `GUIDED` record. */
export const membersOf = (open) => areasOfRun(open).flatMap((a) => {
  const guide = readJson(join(jobDirOf(a, a.area, open.record.guide?.n ?? 1), GUIDED));
  return guide && !guidedLandedOf({ landing: a.landing }, guide) ? [{ area: a.area, run: a.run, dir: a.dir, guide }] : [];
});

/** Each member's lease batches: its one batch. */
const leaseOf = (m) => [{ n: m.guide.n, ids: m.guide.ids }];

/** What a group's opening and taking up tell the session. */
const groupLines = (n, members) => {
  const [{ guide }] = members;
  const areas = members.map((m) => m.area);
  return [
    `guided group fix ${n} on ${areas.join(', ')}`,
    ...members.map((m) => `${m.area}: guided fix ${n}, ${m.guide.ids.join(' ')}; defects: ${join(jobDirOf(m, m.area, m.guide.n), 'scour.md')}`),
    `branch: ${guide.branch} at ${guide.base.slice(0, 10)}`,
    `worktree: ${guide.tree}`,
    `commit each fix there with one \`Defect: <area> <id>\` line per defect (a bare \`Defect: D3\` counts for no area); \`skulkr scour drive <area> say "…"\` for the Scour page`,
    `\`skulkr scour drive ${n} --land\` lands every area`,
  ];
};

/** Takes the group of open run `open` back up for the session: every area held, its worktree made again if gone. */
export const takeUpGroup = (cfg, root, open, say, env) => {
  const session = requireSession(env);
  const members = membersOf(open);
  for (const m of members) holdFor(cfg, m.area, session, m.run, leaseOf(m));
  const { guide } = members[0];
  if (!existsSync(guide.tree)) addGuideTree(cfg, root, open.n, guide.branch, guide.branch);
  for (const m of members) loggingSay(cfg, m.area, () => {}, { keep: true })(`guided fix ${open.n}: taken up by ${session.label}`);
  for (const line of groupLines(open.n, members)) say(line);
  return open;
};

/** Opens a guided group over areas `ids` as one fix run, or takes back up the one they already make; answers it. */
export const openGroup = (cfg, root, ids, args, say, env) => {
  if (args.defects !== undefined || args.batch !== undefined) throw new Error('--defects and --batch take one area; a group takes every planned defect of each');
  const twice = ids.filter((a, i) => ids.indexOf(a) !== i);
  if (twice.length) throw new Error(`named twice: ${[...new Set(twice)].join(', ')}`);
  const session = requireSession(env);
  const opens = ids.map((id) => openGuidedRunOf(cfg, id));
  if (opens[0] && opens.every((o) => o?.n === opens[0].n) && areasOfRun(opens[0]).length === ids.length) return takeUpGroup(cfg, root, opens[0], say, env);
  const busy = ids.find((_, i) => opens[i]);
  if (busy) throw new Error(`${busy} has guided fix ${opens[ids.indexOf(busy)].n} open; land it or \`skulkr scour halt ${busy}\` first`);
  const planned = ids.map((id) => {
    const ledger = ledgerOf(cfg, id);
    if (!ledger) throw new Error(`${id} has no scour ledger`);
    requireAreaFilesAt(cfg, root, id);
    // A shared branch cannot stack on each area's own unlanded fixes.
    const stacked = stackBranchFor(cfg, root, id);
    if (stacked) throw new Error(`${id} has an unlanded fix branch, ${stacked}; land it (\`skulkr scour fix ${id} --land\`) before grouping ${id}`);
    const { plan, batches } = fixBatchesFor(cfg, root, id, ledger, {});
    const defects = batches.flatMap((b) => b.defects).slice(0, GROUP_MAX).map((d) => ({ ...d, files: filesOf(d, ledger.files) }));
    if (!defects.length) throw new Error(`${id}: nothing to fix${plan.ask.length ? `; ${plan.ask.map((d) => d.id).join(', ')} to ask` : ''}`);
    return { id, ledger, batch: { n: 1, ids: defects.map((d) => d.id), defects } };
  });
  for (const id of ids) {
    const held = leaseAt(lockOf(cfg, id));
    if (held?.pid !== session.pid && heldAlive(held)) throw new Error(`another skulkr scour is working on ${id} (pid ${held.pid})`);
  }
  const { n, runDir } = claimFixRunIn(cfg);
  const run = { n, dir: runDir };
  // The run takes each area's open defects, as `scour fix` does, so their queued places are spent.
  dropFromFixQueue(cfg, ids);
  const base = freezeCommitOf(cfg, root, cfg.git.main);
  const branch = `scour${n}-group-b1`;
  const tree = addGuideTree(cfg, root, n, base, branch);
  const head = headOf(ids);
  const areas = planned.map(({ id, ledger, batch }) => ({ area: id, ledgerCommit: ledger.commit, size: batch.ids.length, batches: [] }));
  const record = { run: n, areas, commit: base, on: cfg.git.main, guided: true, guide: { n: 1 }, started: new Date().toISOString() };
  writeJson(join(runDir, 'record.json'), record, 1);
  const members = planned.map(({ id, batch }) => {
    holdFor(cfg, id, session, n, [{ n: batch.n, ids: batch.ids }]);
    const guide = writeGuideBatch(cfg, run, id, batch, { aliases: aliasesFor(formerIdsIn(cfg, root), id), branch, base, tree, root, first: `skulkr: guided by ${session.label}`, group: ids, head });
    loggingSay(cfg, id, () => {})(`guided fix ${n} on ${id} at ${base.slice(0, 10)}, in a group with ${ids.filter((x) => x !== id).join(', ')}: ${batch.ids.join(' ')}`);
    return { area: id, run: n, dir: runDir, guide };
  });
  for (const line of groupLines(n, members)) say(line);
  return { ...run, record, areas: areas.map((a) => ({ ...a, landing: null, run: n, dir: runDir })), guide: members[0].guide };
};

/** Splits the session's cost among `members` by their defects: each member's transcript search finds the same shared
 *  worktree's fixer, so each read the whole. `recorded` is each member's `recordGuideBatch`. */
const splitCost = (members, recorded) => {
  const costs = recorded.map((r, i) => areaOf(r.record, members[i].area).batches.at(-1).costUsd).filter((c) => c != null);
  if (!costs.length) return;
  const total = Math.max(...costs);
  const all = recorded.reduce((k, r) => k + r.verdicts.length, 0);
  members.forEach((m, i) => {
    const costUsd = all ? (total * recorded[i].verdicts.length) / all : 0;
    const path = join(m.dir, 'record.json');
    writeJson(path, withAreaEdited(readJson(path), m.area, (a) => ({ ...a, batches: a.batches.map((b) => (b.n === m.guide.n ? { ...b, costUsd } : b)) })), 1);
  });
};

/** `scour drive <area> --land` on a group: records each area's batch from the shared branch, then lands them all
 *  through the run's landing, verified once at the branch's tip, the other areas' lanes landing in the same batch. */
export const landGroup = async (cfg, runner, root, open, args, say, env) => {
  const session = requireSession(env);
  const members = membersOf(open);
  for (const m of members) holdFor(cfg, m.area, session, m.run, leaseOf(m));
  // Members sharing the run's record take their turns at it, each recording onto what the last one wrote.
  const recorded = members.map((m) => recordGuideBatch({ dir: m.dir, record: readJson(join(m.dir, 'record.json')), guide: m.guide }, { cfg, agent: args.agent, env }));
  splitCost(members, recorded);
  const { guide } = open;
  // The lead lands through its own record: the run's, or with an old group's lowest member gone, the first left.
  const lead = members.find((m) => m.dir === open.dir) ?? members[0];
  if (recorded[0].commits.length === 0) throw new Error(`${guide.branch} has no commits; \`skulkr scour halt ${open.n}\` drops the group`);
  members.forEach((m, i) => {
    const v = recorded[i].verdicts;
    loggingSay(cfg, m.area, say, { keep: true })(`guided fix ${open.n}: ${v.filter((x) => x.verdict === 'fixed').length} of ${v.length} fixed on ${guide.branch}; landing with the group`);
  });
  const others = members.filter((m) => m !== lead);
  // An old group's members keep records of their own, whose files the lead's verify must also check.
  const apart = others.filter((m) => m.dir !== lead.dir);
  if (apart.length) {
    const files = [...new Set(members.flatMap((m) => m.guide.defects.flatMap((d) => d.files ?? [])))];
    writeJson(join(lead.dir, 'record.json'), { ...readJson(join(lead.dir, 'record.json')), groupFiles: files }, 1);
  }
  removeWorktree(root, guide.tree);
  for (const m of members) rmSync(lockOf(cfg, m.area), { force: true });
  /** Edits member `m`'s area: in `record`, the run's own one the landing keeps, or in an old group member's own file. */
  const editArea = (m, record, edit) => {
    if (m.dir === lead.dir) Object.assign(areaOf(record, m.area), edit(areaOf(record, m.area)));
    else writeJson(join(m.dir, 'record.json'), edit(readJson(join(m.dir, 'record.json'))), 1);
  };
  const hooks = {
    lanes: others.map((m) => ({ area: m.area, branch: guide.branch })),
    // The verify ran once, on the lead's batch; the others share its tip, so its verdict is theirs.
    verified: (record) => {
      const verify = areaOf(record, lead.area).batches.filter((b) => b.guided).at(-1)?.verify;
      if (!verify?.ok) return;
      for (const m of others) editArea(m, record, (a) => ({ ...a, batches: a.batches.map((b) => (b.guided && b.n === m.guide.n ? { ...b, verify } : b)) }));
    },
    landed: () => {
      for (const m of others) {
        releaseFinished(cfg, 'fix', m.area);
        moveLedgerAfterFix(cfg, root, m.area, m.run, say);
      }
    },
    // An old group's members each end as the landing did: landed, or open to land again.
    ended: (record) => {
      for (const m of apart) {
        const r = readJson(join(m.dir, 'record.json'));
        // `noteCarriedLandings` already marks a carried run `landed with fix-<N>`; a landing that did not land is the member's too.
        let landing = record.landing ?? r.landing;
        if (landed(record.landing)) landing = landed(r.landing) ? r.landing : `landed with fix-${open.n}: ${record.landing}`;
        writeJson(join(m.dir, 'record.json'), {
          ...r, ...(landing ? { landing } : {}), ...(record.landedAt ? { landedAt: record.landedAt } : {}),
          ...(record.verifyRefused ? { verifyRefused: record.verifyRefused } : {}), ...(record.relanded ? { relanded: record.relanded } : {}), finished: record.finished,
        }, 1);
      }
    },
  };
  const land = () => landFixRun(cfg, runner, root, lead.area, { n: lead.run, dir: lead.dir }, args, say, { again: Boolean(open.record.finished), group: hooks });
  // Each other area's ledger held as the lead's is, so the Scour page shows it landing and nothing starts on it meanwhile.
  const held = others.reduceRight((work, m) => () => withLedgerHeld(cfg, m.area, { about: { does: 'fix', max: 1, jobs: `fix-${m.run}`, landing: true, guided: true } }, work), land);
  return held();
};

/** `scour halt <area>` on a group: drops every area, the shared branch kept and their defects open again. */
export const dropGroup = (cfg, root, open, say) => {
  const members = membersOf(open);
  for (const m of members) {
    const held = leaseAt(lockOf(cfg, m.area));
    if (held?.landing && heldAlive(held)) throw new Error(`${m.area}'s guided group is landing; there is nothing left to drop`);
  }
  if (existsSync(open.guide.tree)) removeWorktree(root, open.guide.tree);
  const areas = members.map((m) => m.area);
  const finished = new Date().toISOString();
  for (const dir of new Set(members.map((m) => m.dir))) writeJson(join(dir, 'record.json'), { ...readJson(join(dir, 'record.json')), dropped: true, finished }, 1);
  for (const m of members) {
    const held = leaseAt(lockOf(cfg, m.area));
    if (held?.guided) rmSync(lockOf(cfg, m.area), { force: true });
    loggingSay(cfg, m.area, say, { keep: true })(`guided fix ${open.n}: dropped with its group (${areas.join(', ')}); ${open.guide.branch} kept`);
  }
  return open;
};
