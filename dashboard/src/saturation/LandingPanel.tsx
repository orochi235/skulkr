import type { ReactNode } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';
import { Popover, PopoverDialog } from '@weasel-js/ui/components/Popover';
import { duration } from '@weasel-js/quantity';
import { LiveQuantity } from '@weasel-js/ui/components/LiveQuantity';
import { elapsedReading, type Stamp } from '@dash/audits/liveTime';
import type { GuidedList, HandFixBatch, SaturationLedger, ScourLanding, WaitingBranch } from './saturation.types';
import { spotBranchOf, spotNowOf } from './HandFixes';
import { LiveRun, ridersOf } from './RunRow';
import { GuidedRuns } from './GuidedRuns';
import { Pick } from './PickRow';
import { AreaName } from './areaNames';
import { RunTag } from './RunTag';
import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import s from './LandingPanel.module.css';
import { LANDING_STAGES } from './landingStages';
import { StageBadge } from './StageBadge';
import { Pulse } from './Pulse';
import { isUnlanded, statesOf } from './fixStatus';

/** `landings`, furthest along first (by `LANDING_STAGES`), the newest first within a stage. */
export const landingsByStage = (landings: readonly ScourLanding[]): ScourLanding[] =>
  landings.toSorted((a, b) => LANDING_STAGES.indexOf(b.stage) - LANDING_STAGES.indexOf(a.stage) || b.since.localeCompare(a.since));

/** What a landing is doing now, in a line: each repair it waits on, its area and its log's newest line, else its newest
 *  landing line. */
export const nowOf = (l: ScourLanding): string =>
  l.repairs?.length ? l.repairs.map((r) => `${r.kind} repair of ${r.area}: ${r.now ?? r.phase}`).join(' · ') : l.line;

const ELAPSED = duration();

const clockOf = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });

/** A landing's pulse (`Pulse`), with how long it has been landing, then its newest lines with their times. */
function Activity({ landing: l, stamp }: { landing: ScourLanding; stamp: Stamp }) {
  if (!l.at) return null;
  const landing = elapsedReading(l.since, null, true, stamp);
  return (
    <>
      <Pulse at={l.at} stamp={stamp} end={landing && <>landing for <LiveQuantity reading={landing} display={ELAPSED} /></>} />
      {l.steps && l.steps.length > 0 && (
        <ol className={s.steps} aria-label={`${l.area}'s landing, its newest lines`}>
          {l.steps.map((x, k) => <li key={k}><time dateTime={x.at}>{clockOf(x.at)}</time><span title={x.text}>{x.text}</span></li>)}
        </ol>
      )}
    </>
  );
}

/** A landing batch's head: its stage and name, and, where `run` is its live fix run's ledger, a button that opens
 *  that run's card (`LiveRun`) as a callout, the top area drawing none for a landing. */
function BatchHead({ landing: l, run, landings, stamp, onPick, onPickDefect }: {
  landing: ScourLanding; run: SaturationLedger | undefined; landings: readonly ScourLanding[]; stamp: Stamp;
  onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
}) {
  const head = <><StageBadge stage={l.stage} repairs={l.repairs} /><span className={s.batchName}>{l.run !== null && <RunTag run={l.run} lead />}{l.batch}</span></>;
  if (!run) return <div className={s.batchHead} title={l.line}>{head}</div>;
  return (
    <DialogTrigger>
      <Button className={`${s.batchHead} ${s.opens}`} aria-label={`${l.area}'s landing: its jobs and log`}>{head}</Button>
      <Popover placement="right top" offset={8}>
        <PopoverDialog aria-label={`${l.area}'s landing`} className={s.callout}>
          <LiveRun ledger={run} riders={ridersOf(landings).get(l.area)} onPick={onPick} onPickDefect={onPickDefect} stamp={stamp} />
        </PopoverDialog>
      </Popover>
    </DialogTrigger>
  );
}

/** A spot fix round landing by hand, first in the panel: a head naming its branch that opens `card`, its round's card,
 *  as a callout; its line (`spotNowOf`); and a row for each defect it fixed, which picks that defect. */
function SpotLanding({ batch: b, card, stamp, onPickDefect }: {
  batch: HandFixBatch; card: ReactNode; stamp: Stamp | undefined; onPickDefect: (area: string, id: string) => void;
}) {
  return (
    <div className={s.batch}>
      <DialogTrigger>
        <Button className={`${s.batchHead} ${s.opens}`} aria-label={`spot fix round ${b.n}'s landing: its fixes and log`}>
          <span className={s.hand}>by hand</span><span className={s.batchName}><RunTag run={b.n} spot lead />{spotBranchOf(b)}</span>
        </Button>
        <Popover placement="right top" offset={8}>
          <PopoverDialog aria-label={`spot fix round ${b.n}'s landing`} className={s.callout}>{card}</PopoverDialog>
        </Popover>
      </DialogTrigger>
      {stamp && <p className={s.now}>{spotNowOf(b, stamp)}</p>}
      <ul className={s.list}>
        {(b.defects ?? []).map((d) => (
          <Pick key={`${d.area} ${d.id}`} area={d.area} onPick={() => onPickDefect(d.area, d.id)} className={s.row}>
            <span className={s.area} title={d.subject}><AreaName id={d.area} /> {d.id}</span>
            <span className={s.figure}>{d.sha.slice(0, 7)}</span>
          </Pick>
        ))}
      </ul>
    </div>
  );
}

/** How many defects lane `branch`'s fix run (`lane`, else the branch's `scour<N>-…`) fixed in `area`, by its live
 *  ledger's served states: those whose state stands on that run's fix, landed or not; null where neither names a run or
 *  its area is not live. */
export const laneFixedOf = (area: string | null, branch: string, live: readonly SaturationLedger[], lane?: number): number | null => {
  const run = lane ?? Number(/^scour(\d+)-/.exec(branch)?.[1]);
  const ledger = live.find((l) => l.id === area);
  if (!run || !ledger?.states) return null;
  return [...statesOf(ledger).values()].filter((st) => st.run === run && (isUnlanded(st) || st.reason === 'landed')).length;
};

/** The figures a landing lane shows: its run's fixes (`laneFixedOf`) and its commits, each where known. */
const laneFiguresOf = (fixed: number | null, commits: number | null): string =>
  [fixed === null ? '' : `${fixed.toLocaleString()} fixed`, commits === null ? '' : `${commits.toLocaleString()} commits`].filter(Boolean).join(' · ');

/** The Scour page's landing panel: a spot fix round landing by hand (`spot`), then each landing batch live fix runs lead, its step and branches, then the fix branches
 *  waiting to land, oldest first, then the guided runs still open (`GuidedRuns`); landings go furthest along first; a row picks its area, and a batch's head opens its
 *  run's card from `live`, the ledgers live scour processes hold. */
export function LandingPanel({ landings, waiting, guided = { runs: [], stale: [] }, live = [], spot, stamp, onPick, onPickDefect = () => {} }: {
  landings: readonly ScourLanding[]; waiting: readonly WaitingBranch[]; guided?: GuidedList; live?: readonly SaturationLedger[];
  spot?: { batch: HandFixBatch; card: ReactNode }; stamp?: Stamp;
  onPick: (id: string) => void; onPickDefect?: (area: string, id: string) => void;
}) {
  return (
    <section className={s.pane} aria-label="Landing">
      <header className={s.head}><Icon name={icon('ui:landing')} size={14} className={s.glyph} /><h2 className={s.title}>Landing</h2><span className={s.count}>{waiting.length.toLocaleString()} waiting</span></header>
      <div className={s.scroll}>
        {spot && <SpotLanding batch={spot.batch} card={spot.card} stamp={stamp} onPickDefect={onPickDefect} />}
        {landings.length === 0 && !spot && <p className={s.empty}>No batch landing now.</p>}
        {landingsByStage(landings).map((l) => (
          <div key={`${l.pid} ${l.area}`} className={s.batch}>
            <BatchHead landing={l} run={stamp ? live.find((x) => x.id === l.area) : undefined} landings={landings} stamp={stamp!} onPick={onPick} onPickDefect={onPickDefect} />
            <p className={s.now} title={l.line}>{nowOf(l)}</p>
            {stamp && <Activity landing={l} stamp={stamp} />}
            <ul className={s.list}>
              {l.lanes.map((x) => (
                <Pick key={`${x.branch} ${x.run ?? ''} ${x.area ?? ''}`} area={x.area} onPick={onPick} className={s.row}>
                  <span className={s.area}>{x.area ? <AreaName id={x.area} /> : x.branch}</span>
                  {x.out && <span className={x.out === 'left out' ? s.stuck : s.ready}>{x.out}</span>}
                  <span className={s.figure}>{laneFiguresOf(laneFixedOf(x.area, x.branch, live, x.run), x.commits)}</span>
                </Pick>
              ))}
            </ul>
          </div>
        ))}
        {waiting.length > 0 && (
          <>
            <h3 className={s.sub}>Waiting to land</h3>
            <ul className={s.list}>
              {waiting.map((w) => (
                <Pick key={`${w.area} ${w.branch}`} area={w.area} onPick={onPick} className={s.row}>
                  <span className={s.area} title={w.branch}><RunTag run={w.run} lead /><AreaName id={w.area} /></span>
                  <span className={w.ready ? s.ready : s.stuck} title={w.ready ? 'Fixed with --ready: lands with `skulkr scour fix <area> --land`' : 'Its run ended without landing it: the landing failed or was stopped'}>{w.ready ? 'ready' : 'not landed'}</span>
                  <span className={s.figure}>{w.fixed.toLocaleString()} fixed</span>
                </Pick>
              ))}
            </ul>
          </>
        )}
        <GuidedRuns guided={guided} onPick={onPick} />
      </div>
    </section>
  );
}
