import { Fragment, type ReactNode } from 'react';
import { useDashPref } from '@dash/audits/dashPrefs';
import { minutesText } from '@dash/audits/runData';
import { elapsedReading, type Stamp } from '@dash/audits/liveTime';
import { KlocTint } from './KlocTint';
import { Icon } from '@weasel-js/ui/components/Icon';
import { icon } from '@dash/icons.gen';
import { AccountBadge } from './AccountBadge';
import { DefectCallout, useDefectCallout } from './DefectCallout';
import { DelveAbout, DelveChart } from './DelveChart';
import { liveDelveNumbersFor } from './delveNumbers';
import { AreaName } from './areaNames';
import { RunTag } from './RunTag';
import { FixShelf, TriageShelf, shelfCountsOf } from './FixShelf';
import { isWhole, statesOf, tileDefectOf, unsettledFoundOf } from './fixStatus';
import { PassPill } from './PassPill';
import { mostCommonOf } from './mostCommon';
import { STAT_TONE, leftStatOf, nextDefectStatOf, nextNewStatOf, nextYieldStatOf, passStatOf, shelfToneOf, type Stat } from './LedgerHero';
import { GroupShelves, groupStatsOf, groupedAwayIn, runGroupsIn } from './guidedGroup';
import { areasMark } from './areaMenu';
import { useAreaPress } from './areaSelection';
import { sharedPrefixOf } from './runGroups';
import type { ListedLedger, ScourHistoryRow, ScourJob, ScourLanding, ScourLive, SaturationLedger, Tally } from './saturation.types';
import { StageBadge } from './StageBadge';
import { PauseBadge } from './PauseBadge';
import { HeldLine } from './HeldLine';
import { Pulse, lastMovedOf, staleLast } from './Pulse';
import { RunCard, RunClock } from './RunCard';
import { AreaFilesHover } from '@dash/areaFiles/AreaFilesHover';
import s from './RunRow.module.css';
import { LANDING_STAGES } from './landingStages';
import { liveDelveStartOf } from './delveStart';
import { medianPassMinutesOf, passMinutesOf } from './passTime';
import { klocText, sizeOf, usd } from './format';
import { delvingOf } from './queueCut';

/** What each live job's log said last (`recent`), newest first, each led by the job's key: a run's log says nothing
 *  between batches or passes, so these show it working. Untimed, since a job's log lines carry no time. */
export const jobLinesOf = (jobs: readonly ScourJob[]): string[] =>
  jobs.flatMap((j) => [...(j.recent ?? [])].reverse().map((line) => `${j.key.padEnd(9)} ${line}`));

/** `ms` as this machine's wall clock, `HH:MM` on 24 hours. */
const clockOf = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** The last `n` of `log`'s lines (each led by its ISO time), newest first, each led by its local `HH:MM`. */
export const timedLines = (log: readonly string[], n = 3): string[] =>
  log.slice(-n).reverse().map((line) => {
    const at = Date.parse(line.slice(0, line.indexOf(' ')));
    return `${Number.isFinite(at) ? clockOf(at) : '     '}  ${line.replace(/^\S+ /, '')}`;
  });


/** Which span a live run's clock counts: the whole run, or the pass or batch under way. */
export type ClockSpan = 'run' | 'step';

/** The pref that keeps the clock's span for a run whose pill (`pillOf`) is `pill`: one each for delves, fix runs (spot
 *  fixes with them, both counting batches) and landings, so switching one kind leaves the others. */
/** Whether a pill is a fix run's while it fixes: a plain, spot or guided fix. */
const isFixingPill = (pill: string | null): boolean => pill === 'fix' || pill === 'spot' || pill === 'guided';

export const clockPrefFor = (pill: string | null) =>
  isFixingPill(pill) ? 'saturation.clockFix' as const : pill === 'land' ? 'saturation.clockLand' as const : 'saturation.clockDelve' as const;

/** When the pass, batch or landing step under way started: the newest job out's start, or with none out or while
 *  `landing`, the log's last line; else when the process took the ledger, which it is never before (a `--land` run
 *  reopens its fix run's jobs, started long before). */
export const stepSinceOf = (r: ScourLive, landing = false): string => {
  const started = landing ? undefined : r.jobs.map((j) => j.started).filter((t): t is string => !!t).sort().at(-1);
  const at = started ?? r.log.at(-1)?.slice(0, r.log.at(-1)!.indexOf(' ')) ?? r.since;
  return Date.parse(at) < Date.parse(r.since) ? r.since : at;
};

/** The clock's word, what it counts, and tooltip for `span` on a run whose pill (`pillOf`) is a delve, a fix or a
 *  landing: `run` or `batch` for a fix, `run` or `step` for a landing, `triage` or `step` for a triage job, `delve` or `pass` for a delve. */
export const clockWordsOf = (span: ClockSpan, pill: string | null): readonly [string, string] => {
  const [whole, step] = isFixingPill(pill) ? ['run', 'batch'] : pill === 'land' ? ['run', 'step'] : pill === 'triage' ? ['triage', 'step'] : ['delve', 'pass'];
  return span === 'run'
    ? [whole, `Since the ${whole} took the area. Click for this ${step}.`]
    : [step, `Since the newest ${step} out started. Click for the whole ${whole}.`];
};

/** A live run's clock, for its header's end: the whole run's, or with `span` `step` the pass or batch under way's,
 *  counting on from `stamp`; clicking it calls `onSpan`. */
function LiveClock({ run: r, pill, stamp, span, onSpan }: { run: ScourLive; pill: string; stamp: Stamp; span: ClockSpan; onSpan: () => void }) {
  const [word, tip] = clockWordsOf(span, pill);
  return <RunClock word={word} tip={tip} reading={elapsedReading(span === 'run' ? r.since : stepSinceOf(r, pill === 'land'), null, true, stamp)} onClick={onSpan} />;
}

/** A live delve's figures in one row: the pass under way (its cap in a tooltip), found, the estimate of those left,
 *  what a next pass looks like, and the median pass time, every figure but found set light. A fix run's are its own (`fixStatsOf`), its commit
 *  count ahead of its batch, and a triage job's its own (`triageStatsOf`). Its clock is in its header (`LiveClock`). */
export const liveStatsOf = (l: SaturationLedger, from = 1): Stat[] => {
  const r = l.running!;
  if (r.does === 'fix') {
    const [batch, ...rest] = fixStatsOf(l, r.max);
    const commit = rest[0]?.[0] === 'commit' ? rest.splice(0, 1) : [];
    return [...commit, batch!, ...rest];
  }
  if (r.does === 'triage') return triageStatsOf(l);
  // Every figure light but found, which the readout leans on.
  const lit = ([label, value, tone, tip]: Stat): Stat => [label, value, [tone, STAT_TONE.light].filter(Boolean).join(' '), tip];
  return [
    lit(passStatOf(l, r.max)),
    ['found', String(unsettledFoundOf(l)), undefined, `Defects with a sighting no fix has settled; ${l.distinct} found in all.`],
    lit(leftStatOf(l)),
    lit(nextNewStatOf(l, STAT_TONE.estimate)),
    lit(nextYieldStatOf(l, STAT_TONE.estimate)),
    lit(nextDefectStatOf(l, STAT_TONE.estimate)),
    lit(passTimeStatOf(l, r.since)),
    lit(mostCommonStatOf(l, from)),
  ];
};

/** A live triage job's figures, what it was handed: it answers for them all at once, as it ends, so how each was
 *  resolved is its History row's to say. */
const triageStatsOf = (l: SaturationLedger): Stat[] => {
  const work = l.running?.triage;
  const ends = 'It answers for everything at once when it ends; History then shows how each was resolved.';
  return [
    ['questions', work ? String(work.awaiting) : '–', undefined, `Defects waiting for a decision, which it answers or forwards to you. ${ends}`],
    ['queued', work ? String(work.unread) : '–', STAT_TONE.light, `Defects already queued to fix, which it checks for a shared cause or a new question. ${ends}`],
  ];
};

/** How often this delve's passes have reported its most common defect, as `×5`, the defect in the tooltip. */
const mostCommonStatOf = (l: SaturationLedger, from: number): Stat => {
  const top = mostCommonOf(l, from);
  return ['repeats', top ? `×${top.seen}` : '–', undefined,
    top ? `${top.defect.id}, still open, reported by ${top.seen} of this delve's passes: ${top.defect.claim}` : 'The open defect this delve\'s passes have reported most often.'];
};

/** A live delve's median pass time this delve (`passTime.ts`), its spend in the tooltip. */
const passTimeStatOf = (l: SaturationLedger, since: string): Stat => {
  const passes = passMinutesOf(l.passes, since);
  const median = medianPassMinutesOf(l.passes, since);
  return ['per pass', median === null ? '–' : minutesText(median), undefined,
    `The median time between this delve's passes landing (the first from its start), over ${passes.length} ${passes.length === 1 ? 'pass' : 'passes'}; ${usd(l.costUsd)} spent on the area.`];
};

/** `l` with its fix plan cut to what a live spot fix works on, the defects its lease's batches name, since the plan's
 *  other batches are no part of the run, and no last run to draw extra tiles from (`planIdsOf`); any other ledger as it is. */
export const withSpotShelf = (l: SaturationLedger): SaturationLedger => {
  const r = l.running;
  if (!r?.spot || !l.fix || !r.batches) return l;
  const ids = new Set(r.batches.flatMap((b) => b.ids));
  const batches = l.fix.batches.map((b) => ({ ...b, defects: b.defects.filter((d) => ids.has(d.id)) })).filter((b) => b.defects.length > 0);
  return { ...l, fix: { ...l.fix, batches, ask: [], lastRun: null } };
};

/** What a running fix run is doing: `fixing` while any batch is out, else `landing` once its log has reached the
 *  landing (`batch:`, `preflight:`, `gate:`, `record:`, `land:`, or `train:`, riding another run's) or a gate job is out, with `waiting for lock` while
 *  another run holds the merge lock; a run leading a landing (`running.landing`) is landing whatever its log says. */
export const fixPhaseOf = (l: Pick<SaturationLedger, 'running'>): 'fixing' | 'landing' | 'waiting for lock' => {
  const r = l.running;
  if (!r || r.jobs.some((j) => /^b\d+$/.test(j.key))) return 'fixing';
  if (r.landing) return r.landing === 'waiting' ? 'waiting for lock' : 'landing';
  const last = (r.log.at(-1) ?? '').replace(/^\S+ /, '');
  if (/^batch: waiting for the merge lock/.test(last)) return 'waiting for lock';
  return r.jobs.length > 0 || /^(batch|preflight|gate|record|land|train):/.test(last) ? 'landing' : 'fixing';
};

/** A running fix run's tally (what it is doing, `fixPhaseOf`, its pill says): the batch under way in this run (the one after those back, an index, never past the
 *  last), the commit under way in that batch while it fixes (an index from 1, never past the last), then a count for each status the fix shelf shows, in its key's order (`checking` reads as verifying), so a
 *  fix split over several runs counts whole. */
export const fixStatsOf = (l: SaturationLedger, max: number | null): Stat[] => {
  const shelf = l.fix;
  const run = shelf?.lastRun?.n;
  const mine = (id: string) => { const e = shelf?.statuses[id]; return e && e.run === run ? e : undefined; };
  const touched = shelf ? shelf.batches.filter((b) => b.defects.some((d) => mine(d.id))) : [];
  const back = touched.filter((b) => b.defects.every((d) => mine(d.id) && mine(d.id)!.status !== 'fixing')).length;
  // A run with `--size` or `--defects` numbers its batches its own way, which its jobs' keys (`b13`) carry.
  const out = Math.max(0, ...(l.running?.jobs ?? []).map((j) => Number(/^b(\d+)$/.exec(j.key)?.[1] ?? 0)));
  const phase = fixPhaseOf(l);
  const under = phase !== 'fixing' && max ? max : out || back + 1;
  const commits = phase === 'fixing' ? l.running?.jobs.find((j) => j.key === `b${out}`)?.commits : undefined;
  return [
    ['batch', max ? `${Math.min(under, max)}/${max}` : String(under), STAT_TONE.light],
    ...(commits ? [['commit', `${Math.min(commits.done + 1, commits.of)}/${commits.of}`, STAT_TONE.light] satisfies Stat] : []),
    ...(l.running?.spentUsd != null ? [['spent', usd(l.running.spentUsd), STAT_TONE.light, 'What its batches back so far cost: a batch\'s cost is known once it ends.'] satisfies Stat] : []),
    ...(shelf ? shelfCountsOf(shelf, statesOf(l)) : []).map(([status, n]): Stat => [status === 'checking' ? 'verifying' : status, String(n), shelfToneOf(status)]),
  ];
};

/** A usage limit's reset as `Mon 4:01 PM`, local. */
const resetText = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** A job's step in words: parked, for one a usage limit stopped; a fix batch's `fixing`, `verifying` (on the fleet where it went there) or `repairing N`; any
 *  other step by its own name. */
export const stepWordsOf = (job: ScourJob): string => {
  const step = job.step;
  if (job.limitedUntil) return `parked until the usage limit resets, ${resetText(job.limitedUntil)}`;
  if (!step) return 'starting';
  if (step === 'fix') return 'fixing';
  if (step.startsWith('verify')) return job.fleet ? 'verifying on fleet' : 'verifying';
  const repair = /^repair-(\d+)$/.exec(step);
  return repair ? `repairing ${repair[1]}` : step;
};

/** A tally as `tests 24/24, 1 failed`; empty without one. */
export const tallyText = (word: string, t: Tally | undefined): string =>
  t ? `${word} ${t.done.toLocaleString('en-US')}/${t.total.toLocaleString('en-US')}${t.failed ? `, ${t.failed} failed` : ''}` : '';

function JobLine({ job }: { job: ScourJob }) {
  const tallies = [tallyText('tests', job.tests), tallyText('checks', job.checks)].filter(Boolean).join(' · ');
  return (
    <li className={s.job}>
      <span className={s.step}>{job.key} {stepWordsOf(job)}</span>
      <span className={s.progress}>{job.progress && !job.limitedUntil ? `${job.progress.done.toLocaleString('en-US')}/${job.progress.of.toLocaleString('en-US')}` : ''}</span>
      <span className={s.line}>{tallies ? <span className={s.tallies}>{tallies}</span> : null}{job.line ?? ''}</span>
    </li>
  );
}

/** A live run's pill: what it does, `split` for a carry too, as History files both, `spot` for a spot fix, `guided` for a guided fix run, and `land` for a fix run once it reaches its landing (`fixPhaseOf`). */
export const pillOf = (l: Pick<SaturationLedger, 'running'>): string => {
  const does = l.running?.does ?? 'held';
  if (does === 'fix' && fixPhaseOf(l) !== 'fixing') return 'land';
  if (does === 'carry') return 'split';
  if (does !== 'fix') return does;
  return l.running?.spot ? 'spot' : l.running?.guided ? 'guided' : does;
};

/** One live scour process's ledger: what it does, for how long (counting on from `stamp`), its jobs out, its last log
 *  lines, and its figures and chart, a hovered tile's defect called out over it and a clicked one picked in the ledger's
 *  own pane; a landing fix run (`pillOf`'s `land`) shows no job pills, figures or chart, its job lines and the Landing
 *  panel standing in for them, and opens only as the Landing panel's callout. A triage job's chart is the defects it was
 *  handed (`TriageShelf`): the area's passes are a delve's. */
export function LiveRun({ ledger: l, delve, start = null, riders: landingRiders = [], group, onPick, onPickDefect, stamp }: {
  ledger: SaturationLedger; delve?: number;
  /** A fix run's live ledgers over several areas, this one first (`runGroupsIn`): the card stands for them all. */
  group?: readonly SaturationLedger[];
  /** A live delve's first pass (`liveDelveStartOf`), where its chart starts; null for any other run. */
  start?: number | null; riders?: readonly Rider[]; onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void; stamp: Stamp;
}) {
  const r = l.running!;
  const pill = pillOf(l);
  const run = withSpotShelf(l);
  const [span, setSpan] = useDashPref(clockPrefFor(pill));
  const [fold] = useDashPref('saturation.collapseResolved');
  const { hostEvents, traced, setTraced, at } = useDefectCallout<HTMLElement>();
  const press = useAreaPress(onPick);
  const pickDefect = (id: string) => onPickDefect(l.id, id);
  const states = statesOf(l);
  const hovered = group ? tileDefectOf(group, traced) : traced ? { ledger: l, id: traced } : null;
  const riders = [...landingRiders, ...(group ?? []).slice(1).map((m): Rider => ({ area: m.id, run: m.running?.run ?? null, commits: null }))];
  // A group's members after the first drop the prefix they all share; a landing's riders keep their whole names.
  const shared = group ? sharedPrefixOf(group.map((m) => m.id)) : '';
  const members = new Set(group?.map((m) => m.id));
  return (
    <RunCard
      host={{ ...hostEvents, ...areasMark(group ? group.map((m) => m.id) : [l.id]) }} pill={pill} title={<AreaName id={l.id} lit={shared} titled />} onTitle={(e) => press(l.id, e)}
      marks={pill !== 'land' ? <PauseBadge run={r} /> : r.landing && <StageBadge stage={r.landing} repairs={r.landingRepairs} />}
      facts={<><AreaSize ledger={l} /><FixedEver ledgers={group ?? [l]} />{r.run != null && <RunTag run={r.run} lead />}{delve != null && <RunTag run={delve} delve lead />}pid {r.pid}</>}
      step={<><AccountBadge account={r.account} />{pill !== 'land' && r.jobs.map((j) => <PassPill key={j.key} jobKey={j.key} />)}</>}
      clock={<LiveClock run={r} pill={pill} stamp={stamp} span={span} onSpan={() => setSpan(span === 'run' ? 'step' : 'run')} />}
      about={r.does !== 'triage' && <DelveAbout ledger={l} />}
      below={riders.length > 0 && (
        <span className={s.riders}>
          <span className={s.joined}>with</span>
          {riders.map((x) => {
            // A group member shares this card's run; only a rider from another run names its own.
            const own = x.run != null && x.run !== r.run;
            return (
              <span key={x.area} className={s.rider} {...(members.has(x.area) ? {} : areasMark([x.area]))}>
                <span className={s.area} role="button" tabIndex={0} onClick={(e) => press(x.area, e)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && press(x.area, e)}><AreaName id={x.area} shown={members.has(x.area) ? x.area.slice(shared.length) : x.area} /></span>
                {(own || x.commits != null) && <span className={s.facts}>{own && <RunTag run={x.run!} lead />}{x.commits != null && `${x.commits} ${x.commits === 1 ? 'commit' : 'commits'}`}</span>}
              </span>
            );
          })}
        </span>
      )}
      stats={pill !== 'land' ? { label: 'This scour', stats: group ? groupStatsOf(group.map((m) => liveStatsOf(withSpotShelf(m)))) : liveStatsOf(run, start ?? 1) } : null}
      chart={group
        ? <GroupShelves members={group} onPickDefect={onPickDefect} traced={traced} onTrace={setTraced} />
        : r.does === 'fix'
        ? run.fix && <FixShelf shelf={run.fix} states={states} onPickDefect={pickDefect} traced={traced} onTrace={setTraced} />
        : r.does === 'triage' ? r.triage?.ids && <TriageShelf ids={r.triage.ids} shelf={run.fix ?? null} states={states} onPickDefect={pickDefect} traced={traced} onTrace={setTraced} />
        : <DelveChart ledger={l} max={r.max} live={delvingOf(r)} onPickDefect={pickDefect} traced={traced} onTrace={setTraced} fold={fold}
          from={start ?? 1} />}
      jobs={<><HeldLine run={r} />{r.jobs.length > 0 && <ul className={s.jobs}>{r.jobs.map((j) => <JobLine key={j.key} job={j} />)}</ul>}</>}
      pulse={<Pulse at={lastMovedOf(r)} stamp={stamp} />}
      log={[...jobLinesOf(r.jobs), ...timedLines(r.log)]}
    >
      {hovered && <DefectCallout ledger={hovered.ledger} states={statesOf(hovered.ledger)} id={hovered.id} at={at} />}
    </RunCard>
  );
}

/** A branch that rides another run's landing: its area, its fix run (from `scour<N>-…`), and its commits once merged. */
export interface Rider { readonly area: string; readonly run: number | null; readonly commits: number | null }

/** Each landing's riders by the area leading it: the lanes that are another area's branch. */
export const ridersOf = (landings: readonly ScourLanding[]): ReadonlyMap<string, readonly Rider[]> =>
  new Map(landings.map((g) => [g.area, g.lanes.filter((x) => x.area && x.area !== g.area)
    .map((x) => ({ area: x.area!, run: Number(/^scour(\d+)-/.exec(x.branch)?.[1]) || null, commits: x.commits }))]));

/** The order live runs' cards go in: landings first, the furthest along (`LANDING_STAGES`) first, then spot fixes,
 *  fixes, delves, and anything else after. */
const PILL_RANK: Readonly<Record<string, number>> = { land: 0, spot: 1, fix: 2, delve: 3 };
const rankOf = (l: SaturationLedger) =>
  (PILL_RANK[pillOf(l)] ?? 4) * 10 + (l.running?.landing ? LANDING_STAGES.length - LANDING_STAGES.indexOf(l.running.landing) : 0);

/** The ledgers a live scour process holds, by `rankOf`, those that tie in the order given. */
export const liveInOrder = (ledgers: readonly ListedLedger[]): SaturationLedger[] =>
  ledgers.filter((l): l is ListedLedger & SaturationLedger => Boolean(l.running) && isWhole(l)).sort((a, b) => rankOf(a) - rankOf(b));

/** The live runs the top area draws a card for (`liveInOrder`'s), leaving out a run riding another's landing
 *  (`landings`), listed on its leader's card, and a landing run, which the Landing panel holds. */
export const cardedIn = (ledgers: readonly ListedLedger[], landings: readonly ScourLanding[]): SaturationLedger[] => {
  const riding = new Set([...ridersOf(landings).values()].flat().map((x) => x.area));
  return liveInOrder(ledgers).filter((l) => !riding.has(l.id) && pillOf(l) !== 'land');
};

/** Each ledger a live scour process holds, as a `LiveRun`, one card per fix run over several areas (`runGroupsIn`), but
 *  for one riding another's landing (`landings`), listed on its leader's card, and a landing run, which the Landing panel
 *  holds: `onPick` picks its area, `onPickDefect` one of its defects. Those not updated in 30 minutes go last (`staleLast`),
 *  a run that has logged nothing timed from its start. */
export function RunRow({ ledgers, history = [], landings = [], stamp, onPick, onPickDefect, lead, leadAt = null }: {
  ledgers: readonly ListedLedger[]; history?: readonly ScourHistoryRow[]; landings?: readonly ScourLanding[]; stamp: Stamp; onPick: (id: string) => void; onPickDefect: (area: string, id: string) => void;
  /** A card drawn ahead of the runs', the hand-fix batches', and when it last moved. */
  lead?: ReactNode; leadAt?: string | null;
}) {
  const riders = ridersOf(landings);
  const carded = cardedIn(ledgers, landings);
  const groups = runGroupsIn(carded);
  const away = groupedAwayIn(groups);
  const live = carded.filter((l) => !away.has(l.id));
  if (!live.length && !lead) return null;
  const cards = staleLast([...(lead ? [null] : []), ...live], (l) => (l === null ? leadAt : lastMovedOf(l.running!) ?? l.running!.since), stamp.asOf);
  const delves = liveDelveNumbersFor(history, live.filter((l) => delvingOf(l.running)).map((l) => ({ area: l.area, since: l.running!.since })));
  return (
    <section className={s.now} aria-label="Scouring now">
      {cards.map((l) => (l === null ? <Fragment key="lead">{lead}</Fragment> : <LiveRun key={l.id} ledger={l} delve={delves.get(l.area)} start={liveDelveStartOf(l, history)} riders={riders.get(l.id)} group={groups.get(l.id)} onPick={onPick} onPickDefect={onPickDefect} stamp={stamp} />))}
    </section>
  );
}

/** How many defects a live run's areas have ever had fixed (`fixedEver`), in its header as a check and the count in an
 *  outlined pill; nothing from an older service. */
function FixedEver({ ledgers }: { ledgers: readonly SaturationLedger[] }) {
  const counts = ledgers.flatMap((l) => l.fixedEver ?? []);
  if (!counts.length) return null;
  const n = counts.reduce((a, b) => a + b, 0);
  return (
    <>
      <span className={s.fixedEver} title={`${n.toLocaleString('en-US')} ${n === 1 ? 'defect' : 'defects'} fixed here over its lifetime`}><Icon name={icon('ui:check')} size={10} aria-label="fixed in its lifetime" className={s.fixedEverCheck} />{n.toLocaleString('en-US')}</span>
      {' · '}
    </>
  );
}

/** An area's size, as a live run's header gives it before its run number and pid: its kloc in its tier's color (the
 *  text's own under 1k), then its file count and the page icon the Audits page counts files with. */
function AreaSize({ ledger: l }: { ledger: SaturationLedger }) {
  return (
    <>
      <KlocTint lines={sizeOf(l)} className={s.kloc}>{klocText(sizeOf(l))} kloc</KlocTint>
      <AreaFilesHover id={l.area} className={s.files} label={`${l.files} files`}>{l.files}<Icon name={icon('ui:page')} size={11} className={s.page} /></AreaFilesHover>
      {' · '}
    </>
  );
}
