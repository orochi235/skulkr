import type { ReactNode } from 'react';
import type { ScourLanding, WaitingBranch } from './saturation.types';
import { RunTag } from './RunTag';
import s from './LandingPanel.module.css';

/** A landing's stages in the order it passes them; a badge shows its stage's place, and its color is that place's step
 *  along a spectral ramp. `repairing` hands back to `gate` until a cycle passes. */
export const LANDING_STAGES: readonly ScourLanding['stage'][] = ['open', 'waiting', 'combining', 'preflight', 'gate', 'repairing'];

/** `landings`, furthest along first (by `LANDING_STAGES`), the newest first within a stage. */
export const landingsByStage = (landings: readonly ScourLanding[]): ScourLanding[] =>
  landings.toSorted((a, b) => LANDING_STAGES.indexOf(b.stage) - LANDING_STAGES.indexOf(a.stage) || b.since.localeCompare(a.since));

/** A landing's stage as a badge: its place in `LANDING_STAGES`, then its name. */
function StageBadge({ stage }: { stage: ScourLanding['stage'] }) {
  return (
    <span className={`${s.stage} ${s[stage]}`}>
      <span className={s.stageIndex}>{LANDING_STAGES.indexOf(stage) + 1}</span>{stage}
    </span>
  );
}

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

/** The Scour page's landing panel: each landing batch live fix runs lead, its step and branches, then the fix branches
 *  waiting to land, oldest first; landings go furthest along first; a row picks its area. */
export function LandingPanel({ landings, waiting, onPick }: {
  landings: readonly ScourLanding[]; waiting: readonly WaitingBranch[]; onPick: (id: string) => void;
}) {
  return (
    <section className={s.pane} aria-label="Landing">
      <header className={s.head}><h2 className={s.title}>Landing</h2><span className={s.count}>{waiting.length.toLocaleString()} waiting</span></header>
      <div className={s.scroll}>
        {landings.length === 0 && <p className={s.empty}>No batch landing now.</p>}
        {landingsByStage(landings).map((l) => (
          <div key={l.pid} className={s.batch}>
            <div className={s.batchHead} title={l.line}>
              <StageBadge stage={l.stage} />
              <span className={s.batchName}>{l.run !== null && <RunTag run={l.run} lead />}{l.batch ?? 'its batch'}</span>
            </div>
            <ul className={s.list}>
              {l.lanes.map((x) => (
                <Pick key={x.branch} area={x.area} onPick={onPick} className={s.row}>
                  <span className={s.area}>{x.area ?? x.branch}</span>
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
                  <span className={s.area} title={w.branch}><RunTag run={w.run} lead />{w.area}</span>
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
