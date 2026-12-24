import { Fragment } from 'react';
import type { GuidedList, GuidedRun, LockHolder } from './saturation.types';
import { AreaName } from './areaNames';
import { Pick } from './PickRow';
import { RunTag } from './RunTag';
import s from './LandingPanel.module.css';

/** Each state's chip class: a live run reads well, one that needs a session to pick it up reads as stuck. */
const TONE: Record<GuidedRun['state'], 'ready' | 'stuck' | 'quiet'> = {
  fixing: 'ready', landing: 'ready', 'not landed': 'stuck', 'left out': 'stuck', orphaned: 'stuck', 'landed, unrecorded': 'quiet',
};

const holderName = (h: LockHolder | null) => (!h ? 'no holder' : h.session ? `session ${h.session.slice(0, 8)}` : `pid ${h.pid}`);

/** The Landing panel's guided runs (`skulkr scour drive ls`): every guided run `main` does not hold, its state and
 *  holder, a dead holder flagged; then the area locks whose holder died. A row picks its area. */
export function GuidedRuns({ guided, onPick }: { guided: GuidedList; onPick: (id: string) => void }) {
  if (!guided.runs.length && !guided.stale.length) return null;
  return (
    <>
      {guided.runs.length > 0 && <h3 className={s.sub}>Guided runs</h3>}
      {guided.runs.length > 0 && <ul className={s.list}>
        {guided.runs.map((r) => (
          <Pick key={r.run} area={r.area} onPick={onPick} className={s.row}>
            <span className={s.area} title={r.branch ?? undefined}>
              <RunTag run={r.run} lead /><AreaName id={r.area} />{r.with?.length ? <span className={s.quiet}> with {r.with.map((a, i) => <Fragment key={a}>{i > 0 && ', '}<AreaName id={a} /></Fragment>)}</span> : null}
            </span>
            <span className={s[TONE[r.state]]} title={r.landing ?? undefined}>{r.state}</span>
            <span className={r.holder && !r.alive ? s.stuck : s.figure} title={r.holder?.configDir ?? undefined}>
              {holderName(r.holder)}{r.holder && !r.alive ? ', dead' : ''}
            </span>
          </Pick>
        ))}
      </ul>}
      {guided.stale.length > 0 && (
        <>
          <h3 className={s.sub}>Stale locks</h3>
          <ul className={s.list}>
            {guided.stale.map((l) => (
              <Pick key={l.area} area={l.area} onPick={onPick} className={s.row}>
                <span className={s.area}>{l.run !== null && <RunTag run={l.run} lead />}<AreaName id={l.area} /></span>
                <span className={s.quiet}>{l.does ?? 'scour'}</span>
                <span className={s.stuck}>{holderName(l.holder)}, dead</span>
              </Pick>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
