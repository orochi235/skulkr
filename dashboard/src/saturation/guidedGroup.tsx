import { usePointAt } from './pointAt';
import { FixShelf } from './FixShelf';
import { defectStatesOf } from './fixStatus';
import type { Stat } from './LedgerHero';
import type { GuidedRun, SaturationLedger } from './saturation.types';
import s from './RunRow.module.css';

/** The live ledgers of each guided group (docs/scour.md "Guided groups"), by the id of the one whose card stands for it:
 *  those whose runs share a branch in `runs` (`scour ls --json`'s `guided.runs`), the lowest run first. A run of one
 *  area, or a group with one area live, has none. */
export const guidedGroupsIn = (live: readonly SaturationLedger[], runs: readonly GuidedRun[]): ReadonlyMap<string, readonly SaturationLedger[]> => {
  const branchOf = new Map(runs.filter((r) => r.branch && r.with?.length).map((r) => [r.run, r.branch!]));
  const byBranch = new Map<string, SaturationLedger[]>();
  for (const l of live) {
    const branch = l.running?.run != null ? branchOf.get(l.running.run) : undefined;
    if (branch) byBranch.set(branch, [...(byBranch.get(branch) ?? []), l]);
  }
  return new Map([...byBranch.values()].filter((g) => g.length > 1)
    .map((g) => [...g].sort((a, b) => a.running!.run! - b.running!.run!))
    .map((g) => [g[0]!.id, g]));
};

/** The ids of every group member but the one whose card stands for its group. */
export const groupedAwayIn = (groups: ReadonlyMap<string, readonly SaturationLedger[]>): ReadonlySet<string> =>
  new Set([...groups.values()].flatMap((g) => g.slice(1).map((l) => l.id)));

/** A group's figures: the lead's batch, commit and spend, and each status count summed over its areas. */
export const groupStatsOf = (each: readonly (readonly Stat[])[]): Stat[] => {
  const own = new Set(['batch', 'commit', 'spent']);
  const out = new Map<string, Stat>();
  for (const stats of each) {
    for (const st of stats) {
      const was = out.get(st[0]);
      if (!was) out.set(st[0], st);
      else if (!own.has(st[0])) out.set(st[0], [st[0], String(Number(was[1]) + Number(st[1])), was[2], was[3]]);
    }
  }
  return [...out.values()];
};

/** The dotted segments every one of `ids` opens with, as `a.b.`, leaving each at least its last segment; '' for fewer than two. */
export const sharedPrefixOf = (ids: readonly string[]): string => {
  if (ids.length < 2) return '';
  const split = ids.map((id) => id.split('.'));
  const most = Math.min(...split.map((p) => p.length)) - 1;
  let n = 0;
  while (n < most && split.every((p) => p[n] === split[0]![n])) n++;
  return n ? `${split[0]!.slice(0, n).join('.')}.` : '';
};

/** Each of a group's areas' fix shelves, side by side, each batch captioned with its area's name less the prefix they all
 *  share. */
export function GroupShelves({ members, onPickDefect, traced, onTrace }: {
  members: readonly SaturationLedger[]; onPickDefect: (area: string, id: string) => void; traced: string | null; onTrace: (id: string | null) => void;
}) {
  const shown = members.filter((l) => l.fix);
  const shared = sharedPrefixOf(shown.map((l) => l.id));
  return (
    <div className={s.shelves}>
      {shown.map((l) => <MemberShelf key={l.id} ledger={l} name={l.id.slice(shared.length)} onPickDefect={onPickDefect} traced={traced} onTrace={onTrace} />)}
    </div>
  );
}

/** One member's shelf, pointing the map at its area while hovered. */
function MemberShelf({ ledger: l, name, onPickDefect, traced, onTrace }: {
  ledger: SaturationLedger; name: string; onPickDefect: (area: string, id: string) => void; traced: string | null; onTrace: (id: string | null) => void;
}) {
  return (
    <div {...usePointAt(l.id)}>
      <FixShelf shelf={l.fix!} states={defectStatesOf(l)} batchName={name} onPickDefect={(id) => onPickDefect(l.id, id)} traced={traced} onTrace={onTrace} />
    </div>
  );
}
