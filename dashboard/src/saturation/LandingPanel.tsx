import type { ReactNode } from 'react';
import { Button, DialogTrigger } from 'react-aria-components';
import { Popover, PopoverDialog } from '@weasel-js/ui/components/Popover';
import type { Stamp } from '@dash/audits/liveTime';
import type { HandFixBatch, SaturationLedger, ScourLanding, WaitingBranch } from './saturation.types';
import { spotBranchOf, spotNowOf } from './HandFixes';
import { LiveRun, ridersOf } from './RunRow';
import { AreaName } from './areaNames';
import { RunTag } from './RunTag';
import s from './LandingPanel.module.css';
import { LANDING_STAGES } from './landingStages';
import { StageBadge } from './StageBadge';

/** `landings`, furthest along first (by `LANDING_STAGES`), the newest first within a stage. */
export const landingsByStage = (landings: readonly ScourLanding[]): ScourLanding[] =>
  landings.toSorted((a, b) => LANDING_STAGES.indexOf(b.stage) - LANDING_STAGES.indexOf(a.stage) || b.since.localeCompare(a.since));

/** What a landing is doing now, in a line: each repair it waits on, its area and its log's newest line, else its newest
 *  landing line. */
export const nowOf = (l: ScourLanding): string =>
  l.repairs?.length ? l.repairs.map((r) => `${r.kind} repair of ${r.area}: ${r.now ?? r.phase}`).join(' · ') : l.line;

/** A row that picks `area` when clicked or keyed. */
function Pick({ area, onPick, className, children }: { area: string | null; onPick: (id: string) => void; className: string; children: ReactNode }) {
  if (!area) return <li className={className}>{children}</li>;
  return (
    <li className={`${className} ${s.pickable}`}>
      <div role="button" tabIndex={0} className={s.fill} onClick={() => onPick(area)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(area); } }}>{children}</div>
    </li>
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

/** The Scour page's landing panel: a spot fix round landing by hand (`spot`), then each landing batch live fix runs lead, its step and branches, then the fix branches
 *  waiting to land, oldest first; landings go furthest along first; a row picks its area, and a batch's head opens its
 *  run's card from `live`, the ledgers live scour processes hold. */
export function LandingPanel({ landings, waiting, live = [], spot, stamp, onPick, onPickDefect = () => {} }: {
  landings: readonly ScourLanding[]; waiting: readonly WaitingBranch[]; live?: readonly SaturationLedger[];
  spot?: { batch: HandFixBatch; card: ReactNode }; stamp?: Stamp;
  onPick: (id: string) => void; onPickDefect?: (area: string, id: string) => void;
}) {
  return (
    <section className={s.pane} aria-label="Landing">
      <header className={s.head}><h2 className={s.title}>Landing</h2><span className={s.count}>{waiting.length.toLocaleString()} waiting</span></header>
      <div className={s.scroll}>
        {spot && <SpotLanding batch={spot.batch} card={spot.card} stamp={stamp} onPickDefect={onPickDefect} />}
        {landings.length === 0 && !spot && <p className={s.empty}>No batch landing now.</p>}
        {landingsByStage(landings).map((l) => (
          <div key={l.pid} className={s.batch}>
            <BatchHead landing={l} run={stamp ? live.find((x) => x.id === l.area) : undefined} landings={landings} stamp={stamp!} onPick={onPick} onPickDefect={onPickDefect} />
            <p className={s.now} title={l.line}>{nowOf(l)}</p>
            <ul className={s.list}>
              {l.lanes.map((x) => (
                <Pick key={x.branch} area={x.area} onPick={onPick} className={s.row}>
                  <span className={s.area}>{x.area ? <AreaName id={x.area} /> : x.branch}</span>
                  <span className={s.figure}>{x.commits === null ? '' : `${x.commits.toLocaleString()} commits`}</span>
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
                <Pick key={w.branch} area={w.area} onPick={onPick} className={s.row}>
                  <span className={s.area} title={w.branch}><RunTag run={w.run} lead /><AreaName id={w.area} /></span>
                  <span className={w.ready ? s.ready : s.stuck} title={w.ready ? 'Fixed with --ready: lands with `skulkr scour fix <area> --land`' : 'Its run ended without landing it: the landing failed or was stopped'}>{w.ready ? 'ready' : 'not landed'}</span>
                  <span className={s.figure}>{w.fixed.toLocaleString()} fixed</span>
                </Pick>
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}
