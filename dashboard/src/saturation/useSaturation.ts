import { keepUnchanged } from './rowCache';
import { useEffect, useRef, useState } from 'react';
import type { ComputedIds } from './groupPick';
import { after } from '@weasel-js/registry';
import type { FixQueueRow, ListedLedger, QueueBumps, ScourHistoryRow, ScourLanding, ScourSubarea, SplitQueueRow, ScourQuestion, TriageAsk, TriageQueueRow, WaitingBranch, GuidedList, HandFixes, EjectedDefect, DefectTotals } from './saturation.types';
import { stampOf, type Stamp } from '@dash/audits/liveTime';

export type SaturationState =
  | { readonly status: 'loading' }
  /** `queue`: the areas `scour run` would delve, in its order, led by the `planned` count of them a live `scour run` has still to delve (none from an older service); `delveCut`, the areas above the delve queue's cut, and `delveDrain`, its live drain's pid (none and null from an older service); `fixQueue`, the fix queue's rows; `fixDrain`, the live fix drain's pid (null when none runs, or from an older service); `splitQueue` and `splitDrain`, the parents waiting to split and that queue's live drain (none and null from an older service); `triageQueue` and `triageDrain`, the areas waiting for triage and that queue's live drain (none and null from an older service); `triageAsk`, what triage asks a person (none from an older service); `questions`, every defect waiting on a person, and `questionsServed`, whether the service sent them (none and false from an older one); `triageUsd`, what every triage job has cost (0 from an older service); `history`, the runs scour has done, newest first; `subareas`, scour's subareas (none from a service older than them); `areaLines`, each scour area's lines (empty from an older service); `areaCode`, each one's lines of code (empty from an older service); `codeLines`, the project's lines of code, blanks and comments left out (null from an older service); `areaTargets`, each one's arm's target lines, null for a control (empty with no arms, or from an older service); `tiers`, each area not `normal` by its tier; `landings` and `waiting`, the landing batches live and the fix branches waiting to land (none from an older service); `guided`, the guided runs still open and the area locks whose holder died (none from an older service); `bumps`, the areas `scour bump` put at the head of each queue (none from an older service); `handFixes`, the batches fixed by hand (null where the tenant keeps none, or from an older service); `computedIds`, each renamed area's or part's computed id and partition area (empty from an older service); `account`, the Claude account the service starts jobs under (null for the default account, or from an older service); `commitUrl`, the web page prefix a commit's sha completes (null off GitHub, or from an older service). `totals`, the defects closed, each once (null from an older service). `error`: why the last ask failed, the list the one before
   *  it read still shown. `stamp`: the service's time when it listed them and when they reached the page, which a live
   *  scour's time counts from. */
  | { readonly status: 'ready'; readonly ledgers: readonly ListedLedger[]; readonly totals?: DefectTotals | null; readonly queue: readonly string[]; readonly planned: number; readonly delveCut: readonly string[]; readonly delveDrain?: number | null; readonly fixQueue: readonly FixQueueRow[]; readonly fixDrain?: number | null; readonly splitQueue: readonly SplitQueueRow[]; readonly splitDrain: number | null; readonly triageQueue: readonly TriageQueueRow[]; readonly triageDrain: number | null; readonly triageAsk: readonly TriageAsk[]; readonly questions: readonly ScourQuestion[]; readonly questionsServed: boolean; readonly triageUsd: number; readonly history: readonly ScourHistoryRow[]; readonly subareas: readonly ScourSubarea[]; readonly areaLines: Readonly<Record<string, number>>; readonly areaCode?: Readonly<Record<string, number>>; readonly codeLines?: number | null; readonly areaTargets: Readonly<Record<string, number | null>>; readonly tiers: Readonly<Record<string, string>>; readonly landings: readonly ScourLanding[]; readonly waiting: readonly WaitingBranch[]; readonly guided: GuidedList; readonly bumps: QueueBumps; readonly handFixes?: HandFixes | null; readonly ejected: readonly EjectedDefect[]; readonly computedIds: ComputedIds; readonly formerIds?: Readonly<Record<string, string>>; readonly account?: string | null; readonly commitUrl?: string | null; readonly stamp: Stamp; readonly error?: string }
  | { readonly status: 'failed'; readonly error: string };

/** How often the ledgers are asked for again, so a saturation running meanwhile shows its occasions. */
/** The listing's `bumps`, each queue's bumped areas; none for a queue it leaves out. */
const bumpsIn = (raw: unknown): QueueBumps => {
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const b = (raw && typeof raw === 'object' ? raw : {}) as { delve?: unknown; fix?: unknown; kept?: { delve?: unknown; fix?: unknown } };
  return { delve: ids(b.delve), fix: ids(b.fix), kept: { delve: ids(b.kept?.delve), fix: ids(b.kept?.fix) } };
};

export const SATURATION_POLL_MS = 30_000;

/** How often while a scour process holds a ledger, so its jobs' lines keep up. */
export const SATURATION_LIVE_POLL_MS = 5_000;

/** Every saturation ledger of a tenant, read from `url` (null for none) and asked for again every `everyMs`, and at
 *  once whenever `asked` changes. */
export function useSaturation(url: string | null, everyMs: number = SATURATION_POLL_MS, asked = 0): SaturationState {
  const [state, setState] = useState<{ url: string | null; value: SaturationState }>({ url, value: { status: 'loading' } });
  // The last answer read into the state: one the same to the byte changes nothing, and every row re-rendered for it
  // kept a tab busy without a break while runs were live (2026-12-07).
  const lastBody = useRef<{ url: string; text: string } | null>(null);
  const ledgerTexts = useRef(new Map<string, { text: string; item: ListedLedger }>());
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    let stop = () => {};
    let last: Stamp | null = null;
    const ask = async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
        const text = await res.text();
        if (lastBody.current?.url === url && lastBody.current.text === text) return;
        const body = JSON.parse(text) as { ledgers?: unknown; totals?: unknown; queue?: unknown; planned?: unknown; delveCut?: unknown; delveDrain?: unknown; fixQueue?: unknown; history?: unknown; subareas?: unknown; areaLines?: unknown; areaCode?: unknown; codeLines?: unknown; areaTargets?: unknown; tiers?: unknown; landings?: unknown; waiting?: unknown; guided?: unknown; bumps?: unknown; handFixes?: unknown; ejected?: unknown; fixDrain?: unknown; splitQueue?: unknown; splitDrain?: unknown; triageQueue?: unknown; triageDrain?: unknown; triageAsk?: unknown; questions?: unknown; triageUsd?: unknown; computedIds?: unknown; formerIds?: unknown; account?: unknown; commitUrl?: unknown; asOf?: unknown } | null;
        if (!Array.isArray(body?.ledgers) || !Array.isArray(body.queue)) throw new Error('the server answered something other than ledgers and a queue');
        // A service older than `asOf` is read as of now, on this page's clock.
        const stamp = (last = stampOf(typeof body.asOf === 'string' ? body.asOf : new Date().toISOString(), last));
        const t = body.totals as Partial<DefectTotals> | undefined;
        const totals = typeof t?.closed === 'number' ? { closed: t.closed, ...(t.buckets && typeof t.buckets === 'object' ? { buckets: t.buckets } : {}) } : null;
        const planned = Array.isArray(body.planned) ? body.planned.length : 0;
        const fixQueue = Array.isArray(body.fixQueue) ? body.fixQueue as FixQueueRow[] : [];
        const bumps = bumpsIn(body.bumps);
        const history = Array.isArray(body.history) ? body.history as ScourHistoryRow[] : [];
        const subareas = Array.isArray(body.subareas) ? body.subareas as ScourSubarea[] : [];
        const areaLines = body.areaLines && typeof body.areaLines === 'object' ? body.areaLines as Record<string, number> : {};
        const areaTargets = body.areaTargets && typeof body.areaTargets === 'object' ? body.areaTargets as Record<string, number | null> : {};
        const tiers = body.tiers && typeof body.tiers === 'object' ? body.tiers as Record<string, string> : {};
        const landings = Array.isArray(body.landings) ? body.landings as ScourLanding[] : [];
        const waiting = Array.isArray(body.waiting) ? body.waiting as WaitingBranch[] : [];
        const g = body.guided as Partial<GuidedList> | undefined;
        const guided = { runs: Array.isArray(g?.runs) ? g.runs : [], stale: Array.isArray(g?.stale) ? g.stale : [] };
        const handFixes = body.handFixes && typeof body.handFixes === 'object' && Array.isArray((body.handFixes as HandFixes).batches) ? body.handFixes as HandFixes : null;
        const ejected = Array.isArray(body.ejected) ? body.ejected as EjectedDefect[] : [];
        const fixDrain = typeof body.fixDrain === 'number' ? body.fixDrain : null;
        const account = typeof body.account === 'string' ? body.account : null;
        const commitUrl = typeof body.commitUrl === 'string' ? body.commitUrl : null;
        const delveCut = Array.isArray(body.delveCut) ? body.delveCut as string[] : [];
        const delveDrain = typeof body.delveDrain === 'number' ? body.delveDrain : null;
        const splitQueue = Array.isArray(body.splitQueue) ? body.splitQueue as SplitQueueRow[] : [];
        const splitDrain = typeof body.splitDrain === 'number' ? body.splitDrain : null;
        const triageQueue = Array.isArray(body.triageQueue) ? body.triageQueue as TriageQueueRow[] : [];
        const triageDrain = typeof body.triageDrain === 'number' ? body.triageDrain : null;
        const triageAsk = Array.isArray(body.triageAsk) ? body.triageAsk as TriageAsk[] : [];
        const questions = Array.isArray(body.questions) ? body.questions as ScourQuestion[] : null;
        const computedIds = body.computedIds && typeof body.computedIds === 'object' ? body.computedIds as ComputedIds : {};
        const formerIds = body.formerIds && typeof body.formerIds === 'object' ? body.formerIds as Record<string, string> : {};
        if (live) lastBody.current = { url, text };
        if (live) setState({ url, value: { status: 'ready', ledgers: keepUnchanged(ledgerTexts.current, body.ledgers as ListedLedger[], (l) => `${l.id} ${l.area}`), totals, queue: body.queue as string[], planned, delveCut, delveDrain, fixQueue, fixDrain, splitQueue, splitDrain, triageQueue, triageDrain, triageAsk, questions: questions ?? [], questionsServed: questions !== null, triageUsd: typeof body.triageUsd === 'number' ? body.triageUsd : 0, history, subareas, areaLines, areaCode: body.areaCode && typeof body.areaCode === 'object' ? body.areaCode as Record<string, number> : {}, codeLines: typeof body.codeLines === 'number' ? body.codeLines : null, areaTargets, tiers, landings, waiting, guided, bumps, handFixes, ejected, computedIds, formerIds, account, commitUrl, stamp } });
      } catch (e) {
        const error = (e as Error).message;
        lastBody.current = null;
        if (live) setState((was) => ({ url, value: was.url === url && was.value.status === 'ready' ? { ...was.value, error } : { status: 'failed', error } }));
      }
    };
    const loop = () => {
      void ask().finally(() => {
        if (live) stop = after(everyMs, loop);
      });
    };
    loop();
    return () => {
      live = false;
      stop();
    };
  }, [url, everyMs, asked]);
  return state.url === url ? state.value : { status: 'loading' };
}
