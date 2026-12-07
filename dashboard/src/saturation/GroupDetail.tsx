import { useState } from 'react';
import { Button } from '@weasel-js/ui/components/Button';
import { Checkbox } from '@weasel-js/ui/components/Checkbox';
import { AreaName } from './areaNames';
import type { BumpArea, BumpQueue, TierArea } from './BumpButtons';
import { estimate } from './format';
import { type ComputedIds, groupBumpsOf, ignoredOf, tierTargetsOf } from './groupPick';
import { PrioritySlider } from './PrioritySlider';
import { priorityOf, type TierLevel } from './priority';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import s from './LedgerDetail.module.css';
import b from './BumpButtons.module.css';
import g from './GroupDetail.module.css';

const LABEL: Record<BumpQueue, string> = { delve: 'Scour', fix: 'Fix' };
const TITLE: Record<BumpQueue, (n: number) => string> = {
  delve: (n) => (n ? `Delve its ${n} queued areas next` : 'None of its areas is in the delve queue'),
  fix: (n) => (n ? `Fix its ${n} areas with open defects next` : 'None of its areas has open defects to fix'),
};

/** The detail panel for a group picked by its title band on the map: its areas, and Scour, Fix, a priority, and Ignore
 *  for all of them. */
export function GroupDetail({ name, members, ledgers, queue, fixQueue, tiers, computedIds = {}, onBump, onTier, onPick }: {
  name: string;
  /** The areas it holds (`groupMembersOf`). */
  members: readonly string[];
  ledgers: readonly ListedLedger[]; queue: readonly string[]; fixQueue: readonly FixQueueRow[];
  tiers: Readonly<Record<string, string>>;
  computedIds?: ComputedIds;
  onBump: BumpArea | null; onTier: TierArea | null; onPick: (id: string) => void;
}) {
  const [busy, setBusy] = useState<BumpQueue | 'tier' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The ignoring asked for, shown until the listing catches up with it (or the ask fails).
  const [asked, setAsked] = useState<boolean | null>(null);
  const byId = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const bumps = groupBumpsOf(members, ledgers, queue, fixQueue);
  const ignored = ignoredOf(members, tiers);
  const shownOff = asked !== null && asked !== (ignored === 'all') ? asked : ignored === 'all';
  const act = (which: BumpQueue | 'tier', ask: () => Promise<unknown>) => {
    setBusy(which);
    setError(null);
    ask().catch((e: Error) => { setAsked(null); setError(e.message); }).finally(() => setBusy(null));
  };
  // A priority leaves an ignored member ignored; Ignore and taking it back reach every member. Setting the group's own
  // prefix cascades to the rules under it (`setTier` in `src/tiers.mjs`).
  const setLevel = (level: TierLevel, reachOff: boolean) => act('tier', async () => {
    for (const id of tierTargetsOf(name, members, computedIds)) if (reachOff || id === name || tiers[id] !== 'off') await onTier!(id, level);
  });
  const ignore = (off: boolean) => {
    setAsked(off);
    setLevel(off ? 'off' : '3', true);
  };
  // The slider shows the members' one priority, or none when they differ; the ignored ones aside.
  const levels = new Set(members.filter((id) => tiers[id] !== 'off').map((id) => priorityOf(tiers[id])));
  const priority = levels.size === 1 ? [...levels][0]! : null;
  const sum = (key: 'open' | 'fixed') => members.reduce((n, id) => n + (byId.get(id)?.counts[key] ?? 0), 0);
  return (
    <section className={s.detail} aria-label={`group ${name}`}>
      <header className={s.head}>
        <div className={s.titleRow}>
          <h2 className={s.title}>{name}</h2>
          <span className={s.end}>
            <span className={b.bumps}>
              {onBump && (['delve', 'fix'] as const).map((which) => (
                <Button key={which} size="sm" variant="ghost" className={b.button} loading={busy === which} disabled={busy !== null || bumps[which].length === 0}
                  title={TITLE[which](bumps[which].length)} onClick={() => act(which, () => onBump(bumps[which], which))}>
                  {LABEL[which]}
                </Button>
              ))}
              {onTier && (
                <PrioritySlider value={priority} disabled={busy !== null || members.length === 0 || ignored === 'all'}
                  onChange={(p) => setLevel(String(p) as TierLevel, false)} />
              )}
              {onTier && (
                <Checkbox isSelected={shownOff} indeterminate={asked === null && ignored === 'some'} disabled={busy !== null || members.length === 0} onChange={ignore}>
                  <span title="Tier off for every area in the group: no delve or fix queue takes them; a run named for one still does">Ignore</span>
                </Checkbox>
              )}
              {error && <span className={b.error} role="alert">{error}</span>}
            </span>
          </span>
        </div>
        <p className={s.facts}>
          {members.length} {members.length === 1 ? 'area' : 'areas'} · {sum('open')} open · {sum('fixed')} fixed
          {ignored !== 'none' && ` · ${ignored === 'all' ? 'all' : members.filter((id) => tiers[id] === 'off').length} ignored`}
        </p>
      </header>
      <div className={s.scroll}>
        <table className={g.table}>
          <thead><tr><th>area</th><th>open</th><th>fixed</th><th>unseen</th><th>priority</th></tr></thead>
          <tbody>
            {members.map((id) => {
              const l = byId.get(id);
              return (
                <tr key={id}>
                  <td className={s.id}><button type="button" className={g.pick} onClick={() => onPick(id)}><AreaName id={id} /></button></td>
                  <td className={g.num}>{l ? l.counts.open : '–'}</td>
                  <td className={g.num}>{l ? l.counts.fixed : '–'}</td>
                  <td className={g.num}>{l ? estimate(l.unseen) : '–'}</td>
                  <td className={g.num}>{tiers[id] === 'off' ? 'off' : priorityOf(tiers[id])}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
