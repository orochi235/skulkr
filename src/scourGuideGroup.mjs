/**
 * Guided groups, `skulkr scour drive <area> <area>…` (docs/scour.md "Guided groups"): one fixer session, worktree and
 * branch over several areas, each keeping its own guided fix run (record, defects file, area hold), so ledgers, the
 * registry and the Scour page stay per area. Defect ids repeat across areas, so a member counts only the `Defect: <area>
 * D3` trailer form. `--land` from any member verifies the branch once and lands every member in one batch.
 */
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { removeWorktree } from './batch.mjs';
import { loggingSay } from './delveLive.mjs';
import { readJson, writeJson } from './json.mjs';
import { heldAlive, leaseAt } from './lease.mjs';
import { freezeCommitOf, ledgerOf, withLedgerHeld } from './ledger.mjs';
import { landed } from './scourCycles.mjs';
import { claimFixRunIn, fixBatchesFor, landFixRun } from './scourFix.mjs';
import { dropFromFixQueue } from './scourFixQueue.mjs';
import { stackBranchFor } from './scourFixBase.mjs';
import { openGuidedRunOf } from './scourGuide.mjs';
import { PLANNED, leaseBatchesOf, recordGuideBatch, writeGuideBatch } from './scourGuideBatch.mjs';
import { addGuideTree, holdFor, jobDirOf, lockOf, requireSession } from './scourGuideRun.mjs';
import { aliasesFor, formerIdsIn } from './scourIds.mjs';
import { releaseFinished } from './scourRelease.mjs';
import { moveLedgerAfterFix } from './scourMove.mjs';
import { filesOf } from './scourTriage.mjs';
import { requireAreaFilesAt } from './scourAreas.mjs';

/** The most defects a group takes from one area, all in its one batch. */
export const GROUP_MAX = 32;

/** What opens each member's defects file: the trailer rule a group needs. */
const headOf = (areas) => [
  `# Guided group: ${areas.join(', ')}`,
  '',
  `These areas share one branch and worktree. Defect ids repeat across them, so name each fix with one \`Defect: <area> D3\` line per defect it fixes (\`Defect: ${areas[0]} D3\`). A bare \`Defect: D3\` counts for no area.`,
  '',
  '',
].join('\n');

/** The open runs of open guided run `open`'s group, `open` among them, in the group's order; those landed or dropped left out. */
export const membersOf = (cfg, open) => open.record.group.flatMap(({ run, area }) => {
  if (run === open.n) return [open];
  const m = openGuidedRunOf(cfg, area);
  return m?.n === run ? [m] : [];
});

/** What a group's opening and taking up tell the session. */
const groupLines = (members) => {
  const [{ guide }] = members;
  const areas = members.map((m) => m.record.area);
  return [
    `guided group fix ${members.map((m) => m.n).join(', ')} on ${areas.join(', ')}`,
    ...members.map((m) => `${m.record.area}: guided fix ${m.n}, ${m.guide.ids.join(' ')}; defects: ${join(jobDirOf(m, m.record.area, m.guide.n), 'scour.md')}`),
    `branch: ${guide.branch} at ${guide.base.slice(0, 10)}`,
    `worktree: ${guide.tree}`,
    `commit each fix there with one \`Defect: <area> <id>\` line per defect (a bare \`Defect: D3\` counts for no area); \`skulkr scour drive <area> say "…"\` for the Scour page`,
    `\`skulkr scour drive ${areas[0]} --land\` lands every area`,
  ];
};

/** Takes the group of open run `open` back up for the session: every member held, its worktree made again if gone. */
export const takeUpGroup = (cfg, root, open, say, env) => {
  const session = requireSession(env);
  const members = membersOf(cfg, open);
  for (const m of members) holdFor(cfg, m.record.area, session, m.n, leaseBatchesOf(m, m.guide));
  const { guide } = members[0];
  if (!existsSync(guide.tree)) addGuideTree(cfg, root, open.record.group[0].run, guide.branch, guide.branch);
  for (const m of members) loggingSay(cfg, m.record.area, () => {}, { keep: true })(`guided fix ${m.n}: taken up by ${session.label}`);
  for (const line of groupLines(members)) say(line);
  return open;
};

/** Opens a guided group over areas `ids`, or takes back up the one they already make; answers its first member. */
export const openGroup = (cfg, root, ids, args, say, env) => {
  if (args.defects !== undefined || args.batch !== undefined) throw new Error('--defects and --batch take one area; a group takes every planned defect of each');
  const twice = ids.filter((a, i) => ids.indexOf(a) !== i);
  if (twice.length) throw new Error(`named twice: ${[...new Set(twice)].join(', ')}`);
  const session = requireSession(env);
  const opens = ids.map((id) => openGuidedRunOf(cfg, id));
  const taken = opens[0]?.record.group;
  if (taken && taken.length === ids.length && ids.every((id, i) => taken.some((m) => m.area === id && m.run === opens[i]?.n))) return takeUpGroup(cfg, root, opens[0], say, env);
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
  const runs = planned.map(() => { const { n, runDir } = claimFixRunIn(cfg); return { n, dir: runDir }; });
  // Each member's run takes its open defects, as `scour fix` does, so their queued places are spent.
  dropFromFixQueue(cfg, ids);
  const group = planned.map((p, i) => ({ run: runs[i].n, area: p.id }));
  const N = runs[0].n;
  const base = freezeCommitOf(cfg, root, cfg.git.main);
  const branch = `scour${N}-group-b1`;
  const tree = addGuideTree(cfg, root, N, base, branch);
  const head = headOf(ids);
  const members = planned.map(({ id, ledger, batch }, i) => {
    const run = runs[i];
    writeJson(join(run.dir, PLANNED), [batch], 1);
    holdFor(cfg, id, session, run.n, leaseBatchesOf(run, null));
    const guide = writeGuideBatch(cfg, run, id, batch, { aliases: aliasesFor(formerIdsIn(cfg, root), id), branch, base, tree, root, first: `skulkr: guided by ${session.label}`, group, head });
    const record = { run: run.n, area: id, commit: base, on: cfg.git.main, ledgerCommit: ledger.commit, size: batch.ids.length, guided: true, guide: { n: 1 }, started: new Date().toISOString(), batches: [], group };
    writeJson(join(run.dir, 'record.json'), record, 1);
    loggingSay(cfg, id, () => {})(`guided fix ${run.n} on ${id} at ${base.slice(0, 10)}, in a group with ${ids.filter((x) => x !== id).join(', ')}: ${batch.ids.join(' ')}`);
    return { ...run, record, guide };
  });
  for (const line of groupLines(members)) say(line);
  return members[0];
};

/** Splits the session's cost among `recorded` (`recordGuideBatch`'s, one per member) by their defects: each member's
 *  transcript search finds the same shared worktree's fixer, so each read the whole. */
const splitCost = (members, recorded) => {
  const costs = recorded.map((r) => r.record.batches.at(-1).costUsd).filter((c) => c != null);
  if (!costs.length) return;
  const total = Math.max(...costs);
  const all = recorded.reduce((k, r) => k + r.verdicts.length, 0);
  recorded.forEach((r, i) => {
    r.record.batches.at(-1).costUsd = all ? (total * r.verdicts.length) / all : 0;
    writeJson(join(members[i].dir, 'record.json'), r.record, 1);
  });
};

/** `scour drive <member> --land` on a group: records each member's batch from the shared branch, then lands them all
 *  through `open`'s landing, verified once at the branch's tip, the others' branches landing in the same batch. */
export const landGroup = async (cfg, runner, root, open, args, say, env) => {
  const session = requireSession(env);
  const members = membersOf(cfg, open);
  for (const m of members) holdFor(cfg, m.record.area, session, m.n, leaseBatchesOf(m, m.guide));
  const recorded = members.map((m) => recordGuideBatch(m, { cfg, agent: args.agent, env }));
  splitCost(members, recorded);
  const { guide } = open;
  if (recorded[0].commits.length === 0) throw new Error(`${guide.branch} has no commits; \`skulkr scour halt ${open.record.area}\` drops the group`);
  members.forEach((m, i) => {
    const v = recorded[i].verdicts;
    loggingSay(cfg, m.record.area, say, { keep: true })(`guided fix ${m.n}: ${v.filter((x) => x.verdict === 'fixed').length} of ${v.length} fixed on ${guide.branch}; landing with the group`);
  });
  const others = members.filter((m) => m.n !== open.n);
  const ownIndex = members.findIndex((m) => m.n === open.n);
  const files = [...new Set(recorded.flatMap((r) => r.record.batches.at(-1).defects.flatMap((d) => d.files ?? [])))];
  writeJson(join(open.dir, 'record.json'), { ...recorded[ownIndex].record, groupFiles: files }, 1);
  removeWorktree(root, guide.tree);
  for (const m of members) rmSync(lockOf(cfg, m.record.area), { force: true });
  const recordOf = (m) => readJson(join(m.dir, 'record.json'));
  const hooks = {
    lanes: others.map((m) => ({ area: m.record.area, branch: guide.branch })),
    // The verify ran once, on `open`'s batch; the others share its tip, so its verdict is theirs.
    verified: (record) => {
      const verify = record.batches.filter((b) => b.guided).at(-1)?.verify;
      if (!verify?.ok) return;
      for (const m of others) {
        const r = recordOf(m);
        writeJson(join(m.dir, 'record.json'), { ...r, batches: r.batches.map((b) => (b.guided && b.n === m.guide.n ? { ...b, verify } : b)) }, 1);
      }
    },
    landed: () => {
      for (const m of others) {
        releaseFinished(cfg, 'fix', m.record.area);
        moveLedgerAfterFix(cfg, root, m.record.area, m.n, say);
      }
    },
    // Each member ends as the landing did: landed, or open to land again.
    ended: (record) => {
      for (const m of others) {
        const r = recordOf(m);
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
  const land = () => landFixRun(cfg, runner, root, open.record.area, open, args, say, { again: Boolean(open.record.finished), group: hooks });
  // Each other member's ledger held as `open`'s is, so the Scour page shows it landing and nothing starts on it meanwhile.
  const held = others.reduceRight((work, m) => () => withLedgerHeld(cfg, m.record.area, { about: { does: 'fix', max: 1, jobs: `fix-${m.n}`, landing: true, guided: true } }, work), land);
  return held();
};

/** `scour halt <member>` on a group: drops every member, the shared branch kept and their defects open again. */
export const dropGroup = (cfg, root, open, say) => {
  const members = membersOf(cfg, open);
  for (const m of members) {
    const held = leaseAt(lockOf(cfg, m.record.area));
    if (held?.landing && heldAlive(held)) throw new Error(`${m.record.area}'s guided group is landing; there is nothing left to drop`);
  }
  if (existsSync(open.guide.tree)) removeWorktree(root, open.guide.tree);
  const areas = members.map((m) => m.record.area);
  for (const m of members) {
    const held = leaseAt(lockOf(cfg, m.record.area));
    writeJson(join(m.dir, 'record.json'), { ...m.record, dropped: true, finished: new Date().toISOString() }, 1);
    if (held?.guided) rmSync(lockOf(cfg, m.record.area), { force: true });
    loggingSay(cfg, m.record.area, say, { keep: true })(`guided fix ${m.n}: dropped with its group (${areas.join(', ')}); ${open.guide.branch} kept`);
  }
  return open;
};
