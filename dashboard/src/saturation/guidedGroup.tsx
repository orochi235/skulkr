import { usePointAt } from './pointAt';
import { FixShelf } from './FixShelf';
import { statesOf } from './fixStatus';
import type { Stat } from './LedgerHero';
import { runGroupsOf, sharedPrefixOf } from './runGroups';
import type { SaturationLedger } from './saturation.types';
import s from './RunRow.module.css';

/** The live ledgers of each fix run over several areas, by the id of the one whose card stands for it: those whose live
 *  process holds the same run (`running.run`), in the order given. A run of one area has none. */
export const runGroupsIn = (live: readonly SaturationLedger[]): ReadonlyMap<string, readonly SaturationLedger[]> =>
  new Map(runGroupsOf(live, (l) => l.running?.run).filter((g) => g.length > 1).map((g) => [g[0]!.id, g]));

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
      <FixShelf shelf={l.fix!} states={statesOf(l)} batchName={name} onPickDefect={(id) => onPickDefect(l.id, id)} traced={traced} onTrace={onTrace} />
    </div>
  );
}
