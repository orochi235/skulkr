import { useState } from 'react';
import { ItemList } from '@weasel-js/ui/components/ItemList';
import { Button } from '@weasel-js/ui/components/Button';
import { Checkbox } from '@weasel-js/ui/components/Checkbox';
import { areasMark } from './areaMenu';
import { AreaName } from './areaNames';
import type { BumpArea, BumpQueue, TierArea } from './BumpButtons';
import { estimate, klocText, sizeOf } from './format';
import { STAT_GLYPH } from './HeaderStats';
import { Figure, queueCells } from './QueueFrame';
import { QueueHead, type QueueColumn } from './QueueRows';
import { readQueueSort, sortedRows, type QueueSort } from './queueOrder';
import { useViewerChoice } from '@dash/audits/viewerPref';
import q from './ScourQueue.module.css';
import f from './QueueCut.module.css';
import { type ComputedIds, groupBumpsOf, ignoredOf, tierTargetsOf } from './groupPick';
import { UnmarkedNames } from './PriorityIcon';
import { useAreaPress } from './areaSelection';
import { PrioritySlider } from './PrioritySlider';
import { ignoredBy, priorityOf, type TierLevel } from './priority';
import type { FixQueueRow, ListedLedger } from './saturation.types';
import s from './LedgerDetail.module.css';
import b from './BumpButtons.module.css';
import g from './GroupDetail.module.css';

const COLUMNS: readonly QueueColumn[] = [
  { id: 'area', label: 'Area' }, { id: 'files', label: 'Files', num: true }, { id: 'kloc', label: 'Kloc', num: true },
  { id: 'open', label: 'Open', num: true, glyph: STAT_GLYPH.open, tone: 'found' },
  { id: 'closed', label: 'Closed', num: true, glyph: STAT_GLYPH.closed, tone: 'fixed' },
  { id: 'unseen', label: 'Unseen', num: true }, { id: 'priority', label: 'Priority', num: true },
];

const LABEL: Record<BumpQueue, string> = { delve: 'Scour', fix: 'Fix' };
const TITLE: Record<BumpQueue, (n: number) => string> = {
  delve: (n) => (n ? `Delve its ${n} queued areas next` : 'None of its areas is in the delve queue'),
  fix: (n) => (n ? `Fix its ${n} areas with open defects next` : 'None of its areas has open defects to fix'),
};

/** A member's figure in `column`, to sort by. */
const figureOf = (l: ListedLedger | undefined, tier: string | undefined, column: string): number | null | undefined => {
  if (column === 'files') return l?.files;
  if (column === 'kloc') return l && sizeOf(l);
  if (column === 'open') return l?.counts.open;
  if (column === 'closed') return l?.counts.closed;
  if (column === 'unseen') return l?.unseen;
  return column === 'priority' ? priorityOf(tier) : undefined;
};

/** The detail panel for a group picked by its title band on the map, or a History row's areas picked together: its
 *  areas, and Scour, Fix, a priority, and Ignore for all of them. */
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
  const [sort, setSort] = useViewerChoice<QueueSort>('saturation.sort.group', null, readQueueSort, JSON.stringify);
  const byId = new Map(ledgers.filter((l) => l.id === l.area).map((l) => [l.area, l]));
  const bumps = groupBumpsOf(members, ledgers, queue, fixQueue);
  const ignored = ignoredOf(members, tiers);
  const shownOff = asked !== null && asked !== (ignored === 'all') ? asked : ignored === 'all';
  const act = (which: BumpQueue | 'tier', ask: () => Promise<unknown>) => {
    setBusy(which);
    setError(null);
    ask().catch((e: Error) => { setAsked(null); setError(e.message); }).finally(() => setBusy(null));
  };
  // A priority and Ignore each leave the other as it was. Setting the group's own prefix cascades to the rules under it
  // (`setTier` in `src/tiers.mjs`).
  const setLevel = (level: TierLevel) => act('tier', async () => {
    for (const id of tierTargetsOf(name, members, computedIds)) await onTier!(id, level);
  });
  const ignore = (off: boolean) => {
    setAsked(off);
    setLevel(off ? 'off' : 'on');
  };
  const press = useAreaPress(onPick);
  // The slider shows the members' one priority, ignored or not, or none when they differ.
  const levels = new Set(members.map((id) => priorityOf(tiers[id])));
  const priority = levels.size === 1 ? [...levels][0]! : null;
  const sum = (key: 'open' | 'closed') => members.reduce((n, id) => n + (byId.get(id)?.counts[key] ?? 0), 0);
  const files = members.reduce((n, id) => n + (byId.get(id)?.files ?? 0), 0);
  const sizes = members.flatMap((id) => byId.get(id) ?? []).map(sizeOf);
  const lines = sizes.reduce<number>((n, size) => n + (size ?? 0), 0);
  return (
    <section className={s.detail} aria-label={`group ${name}`}>
      <header className={s.head} {...areasMark(members)}>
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
                <PrioritySlider value={priority} disabled={busy !== null || members.length === 0}
                  onChange={(p) => setLevel(String(p) as TierLevel)} />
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
          {members.length} {members.length === 1 ? 'area' : 'areas'} · {files} files · {klocText(lines)} kloc · {sum('open')} open · {sum('closed')} closed
          {ignored !== 'none' && ` · ${ignored === 'all' ? 'all' : members.filter((id) => ignoredBy(tiers[id])).length} ignored`}
        </p>
      </header>
      <div className={`${q.scroll} ${q.queue} ${q.digits1} ${g.figures}`}>
        <QueueHead columns={COLUMNS} sort={sort} onSort={setSort} />
        <ItemList
          className={f.list}
          selectionMode="single"
          containerProps={{ 'aria-label': `areas in ${name}` }}
          onAction={(id, _i, mods) => press(id, mods)}
          rows={sortedRows(members, sort, (id, c) => (c === 'area' ? id : figureOf(byId.get(id), tiers[id], c))).map((id) => {
            const l = byId.get(id);
            return {
              id, selected: false,
              label: (
                <span className={`${q.scope} ${q.queue} ${q.digits1} ${g.figures}`}>
                  {queueCells('', <span className={q.area}><UnmarkedNames><AreaName id={id} /></UnmarkedNames></span>, <>
                    <Figure>{l ? l.files : '–'}</Figure>
                    <Figure>{klocText(l && sizeOf(l))}</Figure>
                    <Figure tone="found">{l ? l.counts.open : '–'}</Figure>
                    <Figure tone="fixed">{l ? l.counts.closed : '–'}</Figure>
                    <Figure className={q.left}>{l ? estimate(l.unseen) : '–'}</Figure>
                    <Figure>{ignoredBy(tiers[id]) ? `off ${priorityOf(tiers[id])}` : priorityOf(tiers[id])}</Figure>
                  </>)}
                </span>
              ),
            };
          })}
        />
      </div>
    </section>
  );
}
