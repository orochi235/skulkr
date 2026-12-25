import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CommitUrl } from './CommitLink';
import { ResizeHandle } from '@weasel-js/ui/components/ResizeHandle';
import { useElementSize } from '@weasel-js/routing/react';
import { usePickHistory } from '@dash/pickHistory';
import { Shell } from '@dash/Shell';
import { AppTitle } from '@dash/AppTitle';
import { AreaFilesUrl } from '@dash/areaFiles/areaFilesContext';
import { SNAPSHOT, areaFilesUrlsFor, bumpUrlFor, lanesUrlFor, runUrlFor, ledgerUrlFor, whyUrlFor, tierUrlFor, mapUrl, saturationUrl, scourEventsUrlFor, tenantsUrl } from '@dash/dataSource';
import { hashFor } from '@dash/hash';
import { useScourPush } from './useScourPush';
import { useSkulkrMap } from '@dash/audits/useSkulkrMap';
import { PageSwitch } from '@dash/pageView';
import { TenantTitle } from '@dash/tenants/TenantTitle';
import { useRepoSettings } from '@dash/tenants/useRepoSettings';
import { useTenantChoice, useTenants } from '@dash/tenants/useTenants';
import { bindLanes } from '@dash/audits/laneStorage';
import { titleFor } from '@dash/title';
import { readSize, useViewerPref } from '@dash/audits/viewerPref';
import { useAreaMenu } from './useAreaMenu';
import { BumpButtons, type BumpArea, type TierArea } from './BumpButtons';
import { PrioritySlider } from './PrioritySlider';
import { CUTOFF_KEY, cutoffOf, cutoffText, type TierLevel } from './priority';
import { LedgerDetail, type DefectPick } from './LedgerDetail';
import { LandingPanel } from './LandingPanel';
import { HandFixes, SpotCard, spotAreasOf, spotLandingOf, spotMovedOf } from './HandFixes';
import { LedgerList } from './LedgerList';
import { ZoomButton } from '@dash/audits/PrefsButton';
import { SaturationMap, fixMarkOf, queueFlagsOf, spotRoundPillsOf } from './SaturationMap';
import { useAskedTiers } from './askedTiers';
import { withScourIds, withSubareas, withListedTiers } from './subareaMap';
import type { ScourSubarea } from './saturation.types';
import { goingTextOf } from './LedgerHero';
import { AccountBadge } from './AccountBadge';
import { cardedIn, liveInOrder, RunRow } from './RunRow';
import { SpendTally } from './SpendTally';
import { HeaderStats, headerStatsOf, headerTotalsOf } from './HeaderStats';
import type { FixQueueRow, QueueKind, SaturationLedger, SplitQueueRow, TriageQueueRow } from './saturation.types';
import { queueIdsFor, readQueueMode, ScourQueue, type QueueMode } from './ScourQueue';
import { HistoryPanel } from './HistoryList';
import { SATURATION_LIVE_POLL_MS, SATURATION_POLL_MS, useSaturation } from './useSaturation';
import { useSaturationArea } from './useSaturationArea';
import { useWholeLedgers } from './useWholeLedgers';
import { UnscouredArea, unscouredInfoOf } from './UnscouredArea';
import { QueuePlaces } from './QueuePlaces';
import { delvingOf, queuePlacesOf } from './queueCut';
import s from './SaturationPage.module.css';
import { AreaName } from './areaNames';
import { useLatest } from '@weasel-js/react';
import { AreaSelectionProvider, areasIn, pickOfSelection, toggled } from './areaSelection';
import { AreaTiersProvider } from './areaTiers';
import { PointAtProvider } from './pointAt';
import { GroupDetail } from './GroupDetail';
import { sizeOf } from './format';
import { SplitPick } from './SplitDetail';
import { KlocTag } from './KlocTag';
import { SaturationTag } from './SaturationTag';
import { splitRowOf } from './historyRows';
import { useAskedBump, withAskedBump } from './bumpOverlay';
import { ALL_AREAS_PICK, allMembersOf, areaSetOf, carriedPickOf, renamedPickOf, groupMembersOf, groupNameOf, unscouredOf } from './groupPick';
import { useSelectAllKey } from '@dash/audits/useSelectAllKey';

const LIST = { min: 280, max: 900, initial: 460 } as const;
const MAP = { min: 120, max: 2000, initial: 360 } as const;
/** What the map leaves the detail under it, at the least: room for its header. Matches `.right`'s rows. */
const DETAIL_MIN = 96;
const QUEUE = { min: 80, max: 600, initial: 160 } as const;
const LANDING = { min: 60, max: 600, initial: 140 } as const;
const HISTORY = { min: 60, max: 600, initial: 160 } as const;
const NOW = { min: 80, max: 1600, initial: 340 } as const;

const NO_QUEUE: readonly string[] = [];
const NO_FIX_QUEUE: readonly FixQueueRow[] = [];
const NO_SPLITS: readonly SplitQueueRow[] = [];
const NO_TRIAGE: readonly TriageQueueRow[] = [];
const NO_SUBAREAS: readonly ScourSubarea[] = [];
const NO_TIERS: Readonly<Record<string, string>> = {};
/** What the map sizes areas by when sized by lines: their lines of code, or every line from an older service. */
const mapLinesOf = ({ areaCode, areaLines }: { areaCode?: Readonly<Record<string, number>>; areaLines: Readonly<Record<string, number>> }) =>
  (areaCode && Object.keys(areaCode).length > 0 ? areaCode : areaLines);
const NO_WHOLE: readonly SaturationLedger[] = [];

/** Each saturation ledger of a tenant beside the picked one's distinct defects. */
export function SaturationPage({ base = import.meta.env.BASE_URL, dev = true }: { base?: string; dev?: boolean } = {}) {
  const tenants = useTenants({ url: tenantsUrl(base), dev });
  const names = tenants.status === 'ready' ? tenants.names : [];
  const [tenant, choose] = useTenantChoice(names);
  useRepoSettings(tenants, tenant);
  const [everyMs, setEveryMs] = useState(SATURATION_POLL_MS);
  // A bump asks for the queues again at once, so its button reads the new order.
  const [asked, setAsked] = useState(0);
  const state = useSaturation(tenant === null ? null : saturationUrl(base, tenant), everyMs, asked);
  // A job started or ended, or a queue changed: the server built the listing again, so ask for it now.
  const askAgain = useCallback(() => setAsked((n) => n + 1), []);
  useScourPush(tenant === null ? null : scourEventsUrlFor(base, tenant), askAgain);
  // The Prefs dialog's lanes are the tenant shown's.
  useEffect(() => {
    void bindLanes(tenant === null ? null : lanesUrlFor(base, tenant));
  }, [base, tenant]);
  // A bump answers once it is written, before the listing is built again; until the listing shows it, the page does.
  const [askedBump, setAskedBump] = useAskedBump(state.status === 'ready' ? state.bumps : null);
  const bumpArea = useMemo((): BumpArea | null => {
    const urlOf = tenant === null ? null : bumpUrlFor(base, tenant);
    return urlOf && (async (ids, queue, keep = [], below = false) => {
      const res = await fetch(urlOf(ids, queue, keep, below), { method: 'POST' });
      if (!res.ok) throw new Error((await res.text()).slice(0, 200) || `${res.status}`);
      setAskedBump({ queue, ids, keep, below, at: Date.now() });
      setAsked((n) => n + 1);
    });
  }, [base, tenant]);
  // Only a drag among the rows below a queue's cut orders it this way; the cut's own rows are set by `runAreas`.
  const orderBelow = useCallback((ids: readonly string[], queue: 'delve' | 'fix', keep?: readonly string[]) => bumpArea!(ids, queue, keep, true), [bumpArea]);
  const [reveal, setReveal] = useState(0);
  // A queue shown and scrolled to the picked area's row: after a bump, or a click on its place beside the detail's title.
  const showInQueue = useCallback((queue: 'delve' | 'fix') => {
    setQueueMode(queue);
    keepQueueMode(queue);
    setReveal((n) => n + 1);
  }, []);
  const bumpAndShow = useMemo((): BumpArea | null => bumpArea && ((ids, queue) => {
    showInQueue(queue);
    return bumpArea(ids, queue).then(() => setReveal((n) => n + 1));
  }), [bumpArea, showInQueue]);
  const runAreas = useMemo(() => {
    const urlOf = tenant === null ? null : runUrlFor(base, tenant);
    return urlOf && (async (ids: readonly string[], queue: QueueKind) => {
      const res = await fetch(urlOf(ids, queue), { method: 'POST' });
      if (!res.ok) throw new Error((await res.text()).slice(0, 200) || `${res.status}`);
      setAsked((n) => n + 1);
    });
  }, [base, tenant]);
  // The listing's levels with the page's own asks over them, so the map shows an ask before its rebuild lands.
  const [listedTiers, askTier] = useAskedTiers(state.status === 'ready' ? state.tiers : null);
  const tierArea = useMemo((): TierArea | null => {
    const urlOf = tenant === null ? null : tierUrlFor(base, tenant);
    return urlOf && (async (id, tier) => {
      askTier(id, tier);
      const res = await fetch(urlOf(id, tier), { method: 'POST' });
      if (!res.ok) {
        askTier(id, null);
        throw new Error((await res.text()).slice(0, 200) || `${res.status}`);
      }
      setAsked((n) => n + 1);
    });
  }, [base, tenant, askTier]);
  const anyRunning = state.status === 'ready' && state.ledgers.some((l) => l.running);
  useEffect(() => setEveryMs(anyRunning ? SATURATION_LIVE_POLL_MS : SATURATION_POLL_MS), [anyRunning]);
  const [picked, pick] = useSaturationArea(tenant);
  usePickHistory(picked, pick);
  useSelectAllKey(useCallback(() => pick(ALL_AREAS_PICK), [pick]));
  // A tile clicked on a live run's chart or the ledger's own: its area picked, its row scrolled to and marked.
  const [defectPick, setDefectPick] = useState<DefectPick | null>(null);
  const pickDefect = useCallback((area: string, id: string) => {
    pick(area);
    setDefectPick((was) => ({ area, id, n: (was?.n ?? 0) + 1 }));
  }, [pick]);
  const map = useSkulkrMap({ url: tenant === null ? null : mapUrl(base, tenant), dev });
  const [listWidth, setListWidth, keepListWidth] = useViewerPref('saturation.list', LIST.initial, readSize);
  const [mapHeight, setMapHeight, keepMapHeight] = useViewerPref('saturation.map', MAP.initial, readSize);
  const [queueHeight, setQueueHeight, keepQueueHeight] = useViewerPref('saturation.queue', QUEUE.initial, readSize);
  const [landingHeight, setLandingHeight, keepLandingHeight] = useViewerPref('saturation.landing', LANDING.initial, readSize);
  const [historyHeight, setHistoryHeight, keepHistoryHeight] = useViewerPref('saturation.history', HISTORY.initial, readSize);
  const [nowHeight, setNowHeight, keepNowHeight] = useViewerPref('saturation.now', NOW.initial, readSize);
  const [queueMode, setQueueMode, keepQueueMode] = useViewerPref<QueueMode>('saturation.queueMode', 'delve', readQueueMode);
  const root = useRef<HTMLDivElement>(null);
  // The map's handle runs to the room its column has, so a height kept from a taller window drags from where it shows.
  const right = useRef<HTMLDivElement>(null);
  const rightHeight = useElementSize(right).height;
  const mapRoom = rightHeight > 0 ? Math.max(MAP.min, Math.min(MAP.max, rightHeight - DETAIL_MIN)) : MAP.max;
  useLayoutEffect(() => {
    root.current?.style.setProperty('--saturation-list-width', `${listWidth}px`);
    root.current?.style.setProperty('--saturation-map-height', `${mapHeight}px`);
    root.current?.style.setProperty('--saturation-queue-height', `${queueHeight}px`);
    root.current?.style.setProperty('--saturation-landing-height', `${landingHeight}px`);
    root.current?.style.setProperty('--saturation-history-height', `${historyHeight}px`);
    root.current?.style.setProperty('--saturation-now-height', `${nowHeight}px`);
  }, [listWidth, mapHeight, queueHeight, landingHeight, historyHeight, nowHeight]);

  const ledgers = state.status === 'ready' ? state.ledgers : [];
  const listed = state.status === 'ready' ? state : null;
  const { queue, fixQueue, bumps, cut: delveCut } = useMemo(() => (listed ? withAskedBump(askedBump, listed.queue, listed.planned, listed.fixQueue, listed.bumps, listed.delveCut)
    : { queue: NO_QUEUE, fixQueue: NO_FIX_QUEUE, bumps: undefined, cut: NO_QUEUE }), [listed, askedBump]);
  // The picked area's places in the queues, beside its name in the detail panel.
  const placesOf = (id: string, delving: boolean) => <QueuePlaces places={queuePlacesOf(id, {
    queue, planned: state.status === 'ready' ? state.planned : 0, cut: delveCut, delving,
  }, fixQueue)} onShow={showInQueue} />;
  const splitQueue = state.status === 'ready' ? state.splitQueue : NO_SPLITS;
  const triageQueue = state.status === 'ready' ? state.triageQueue : NO_TRIAGE;
  const mapQueue = useMemo(() => queueIdsFor(queueMode, queue, fixQueue, splitQueue, triageQueue), [queueMode, queue, fixQueue, splitQueue, triageQueue]);
  const fixMarks = useMemo(() => new Map(fixQueue.map((r) => [r.area, fixMarkOf(r)])), [fixQueue]);
  const queueFlags = useMemo(() => (bumps ? queueFlagsOf(ledgers, bumps) : undefined), [ledgers, bumps]);
  const hand = state.status === 'ready' ? state.handFixes : null;
  const spotRound = useMemo(() => spotRoundPillsOf(hand, fixQueue), [hand, fixQueue]);
  const ledger = ledgers.find((l) => l.id === picked) ?? null;
  // The listing sums each ledger up; the picked one's detail, and for its cycles its set-aside ledgers' and those of the
  // area whose passes it carries, is asked for whole.
  const wholeIds = useMemo(() => (ledger ? [ledger.id, ...ledgers.filter((l) => (l.area === ledger.area || l.area === ledger.carriedFrom) && l.id !== ledger.id).map((l) => l.id)] : []), [ledger, ledgers]);
  const ledgerUrlOf = useMemo(() => (tenant === null ? null : ledgerUrlFor(base, tenant)), [base, tenant]);
  const whyUrlOf = useMemo(() => (tenant === null ? null : whyUrlFor(base, tenant)), [base, tenant]);
  const whole = useWholeLedgers(ledgerUrlOf, wholeIds, ledgers);
  const filesUrlOf = useMemo(() => (tenant === null ? null : areaFilesUrlsFor(base, tenant)), [base, tenant]);
  const wholeRead = (ledger && whole?.find((l) => l.id === ledger.id)) ?? null;
  // The listing alone counts its lines of code.
  const code = ledger?.code ?? null;
  const wholeLedger = useMemo(() => wholeRead && { ...wholeRead, code }, [wholeRead, code]);
  // The spot round card's callouts read its areas' defects, which the listing leaves out.
  const spotIds = useMemo(() => spotAreasOf(hand), [hand]);
  const spotLedgers = useWholeLedgers(ledgerUrlOf, spotIds, ledgers) ?? NO_WHOLE;
  const subareas = state.status === 'ready' ? state.subareas : NO_SUBAREAS;
  // Every area of the partition and every subarea gets a list row; the map draws what tracks each (`withSubareas`).
  const computedIds = state.status === 'ready' ? state.computedIds : undefined;
  const mapAreas = useMemo(() => (map.status === 'ready' ? withScourIds(map.map.areas, computedIds ?? {}) : null), [map, computedIds]);
  const areaIds = useMemo(() => (mapAreas ? [...mapAreas.map((a) => a.id), ...subareas.map((p) => p.id)] : []), [mapAreas, subareas]);
  const shown = useMemo(() => {
    if (!mapAreas) return null;
    const cut = withSubareas(mapAreas, subareas, ledgers);
    return listedTiers ? { ...cut, areas: withListedTiers(cut.areas, listedTiers) } : cut;
  }, [mapAreas, subareas, ledgers, listedTiers]);
  const unread = useMemo(() => (shown ? unscouredOf(shown.areas, shown.shownAs, ledgers) : NO_QUEUE), [shown, ledgers]);
  // A pick of an area carried into parts since (an old link, a history row) goes to the group of its parts.
  // One by an id the area has given up goes to it by its id now; an area scour still has is never sent elsewhere.
  const areaLines = state.status === 'ready' ? state.areaLines : null;
  const formerIds = state.status === 'ready' ? state.formerIds : undefined;
  const liveIds = useMemo(() => new Set(Object.keys(areaLines ?? {})), [areaLines]);
  const moved = renamedPickOf(picked, formerIds ?? {}, liveIds) ?? (picked && shown ? carriedPickOf(picked, ledgers, shown.areas, shown.shownAs, liveIds) : null);
  useEffect(() => { if (moved) pick(moved); }, [moved, pick]);
  // A group picked by its title band on the map, the areas under it nested by name as the map nests them; or a History
  // row's areas picked together, under the row's name; or every area, by Mod+A.
  const frame = groupNameOf(picked);
  const areaSet = useMemo(() => areaSetOf(picked), [picked]);
  const everyArea = picked === ALL_AREAS_PICK;
  const group = frame ?? areaSet?.label ?? (everyArea ? 'all areas' : null);
  const groupMembers = useMemo(() => (areaSet ? areaSet.members : !shown ? [] : everyArea ? allMembersOf(shown.areas, shown.shownAs) : frame !== null ? groupMembersOf(frame, shown.areas, shown.shownAs) : []), [areaSet, everyArea, frame, shown]);
  // Every panel selects areas through this one selection, which is the pick itself.
  const pickRef = useLatest(pick);
  const selectedAreas = useMemo(() => (group !== null ? groupMembers : areasIn(picked)), [group, groupMembers, picked]);
  const selection = useMemo(() => ({ ids: selectedAreas, toggle: (targets: readonly string[]) => pickRef.current(pickOfSelection(toggled(selectedAreas, targets))) }), [selectedAreas, pickRef]);
  // The right-click menu, over the whole page.
  const [menuError, setMenuError] = useState<string | null>(null);
  const known = useMemo(() => new Set([...(shown ? allMembersOf(shown.areas, shown.shownAs) : []), ...ledgers.filter((l) => l.id === l.area).map((l) => l.area)]), [shown, ledgers]);
  const membersOf = (name: string): readonly string[] => {
    const inside = shown ? groupMembersOf(name, shown.areas, shown.shownAs) : [];
    return inside.length ? inside : areaIds.includes(name) ? [name] : [];
  };
  const areaMenu = useAreaMenu({
    state: { ledgers, queue, planned: listed?.planned ?? 0, cut: delveCut, fixQueue, tiers: listedTiers ?? NO_TIERS },
    selected: selectedAreas, picked, onPick: pick, unscoured: unread, known, membersOf, computedIds,
    onBump: bumpAndShow, onTier: tierArea, onError: setMenuError,
    onRun: runAreas && ((ids) => { showInQueue('delve'); return runAreas(ids, 'delve'); }),
  });
  // A picked area no delve has read yet: what scour and rounds know of it, in place of a ledger's detail.
  const unscoured = useMemo(() => (state.status !== 'ready' || !picked || ledger || !areaIds.includes(picked) ? null
    : unscouredInfoOf(picked, subareas, state.areaLines, state.areaTargets, queue, state.planned, mapAreas ?? [], state.areaCode)), [state, picked, ledger, areaIds, subareas, queue, mapAreas]);
  const servedQuestions = state.status === 'ready' && state.questionsServed ? state.questions.length : null;
  
  const split = state.status === 'ready' ? splitRowOf(picked, state.history) : null;

  const heading = tenant !== null ? <TenantTitle names={names} current={tenant} error={tenants.status === 'ready' ? tenants.error : undefined} onChoose={choose} /> : <AppTitle />;
  const going = goingTextOf(ledgers);
  const spots = state.status === 'ready' ? state.fixQueue.filter((r) => r.spot).length : 0;
  const untriaged = triageQueue.reduce((n, r) => n + r.unread, 0);
  const ejectedCount = state.status === 'ready' ? state.ejected.length : 0;
  const totals = useMemo(() => headerTotalsOf(ledgers, listed?.totals ?? null, servedQuestions, { untriaged, ejected: ejectedCount }), [ledgers, listed?.totals, servedQuestions, untriaged, ejectedCount]);
  const handFixes = state.status === 'ready' && state.handFixes?.batches.length ? state.handFixes : null;
  const spotFixing = handFixes?.batches.at(-1)?.phase === 'fixing';
  const newestSpot = handFixes?.batches.at(-1);
  const spotMoved = newestSpot ? spotMovedOf(newestSpot) : null;
  const spotLanding = spotLandingOf(handFixes);
  const landing = state.status === 'ready' && (state.landings.length > 0 || state.waiting.length > 0 || spotLanding !== null);
  const header = state.status === 'ready' ? (
    <span className={s.stamp}>
      <HeaderStats stats={headerStatsOf({ ...totals, questionsHref: tenant !== null ? hashFor({ tenant, round: null, view: 'questions' }) : undefined, spots, lines: state.codeLines, going: going || null })} tail={<SpendTally ledgers={ledgers} triage={state.status === 'ready' ? state.triageUsd : 0} />} />
      {tierArea && <PrioritySlider label="Run up to" value={cutoffOf(listedTiers)} textOf={cutoffText} onChange={(p) => { tierArea(CUTOFF_KEY, String(p) as TierLevel).catch(() => {}); }} />}
      <AccountBadge account={state.account} />
      <ZoomButton />
    </span>
  ) : null;
  return (
    <Shell title={titleFor(tenant)} heading={heading} nav={dev && !SNAPSHOT ? <PageSwitch tenant={tenant} current="saturation" /> : null} header={header}>
      <PointAtProvider>
      <AreaTiersProvider value={listedTiers ?? null}>
      <AreaSelectionProvider value={selection}>
      <AreaFilesUrl.Provider value={filesUrlOf}>
      <CommitUrl.Provider value={state.status === 'ready' ? state.commitUrl ?? null : null}>
      <div ref={root} className={s.root} onContextMenu={areaMenu.onContextMenu}>
        {areaMenu.menu}
        {menuError && <p className={`${s.note} ${s.stale}`} role="alert">{menuError}</p>}
        {state.status === 'loading' && <p className={s.note}>Reading the saturation ledgers…</p>}
        {state.status === 'failed' && <p className={s.note}>Couldn&apos;t read the saturation ledgers: {state.error}</p>}
        {state.status === 'ready' && state.error && <p className={`${s.note} ${s.stale}`}>The last refresh failed ({state.error}); showing the ledgers before it.</p>}
        {state.status === 'ready' && <RunRow ledgers={ledgers} history={state.history} landings={state.landings} stamp={state.stamp} onPick={pick} onPickDefect={pickDefect} leadAt={spotMoved} lead={handFixes && spotFixing && <HandFixes data={handFixes} ledgers={spotLedgers} onPickDefect={pickDefect} stamp={state.stamp} />} />}
        {state.status === 'ready' && (cardedIn(ledgers, state.landings).length > 0 || spotFixing) && (
          <ResizeHandle
            orientation="horizontal" value={nowHeight} min={NOW.min} max={NOW.max}
            onInput={setNowHeight} onChange={keepNowHeight} aria-label="Resize what is running now"
          />
        )}
        {state.status === 'ready' && (
          <div className={s.main}>
            <div className={[s.left, landing && s.withLanding].filter(Boolean).join(' ')}>
              <ScourQueue
                mode={queueMode} onMode={(m) => { setQueueMode(m); keepQueueMode(m); }}
                queue={queue} planned={state.status === 'ready' ? state.planned : 0} cut={delveCut} fixQueue={fixQueue} splitQueue={splitQueue} triageQueue={triageQueue} {...(state.status === 'ready' ? { triageAsk: state.triageAsk } : {})} ledgers={ledgers} {...(bumps ? { bumps } : {})} picked={picked} onPick={pick}
                {...(bumpArea ? { onOrder: orderBelow } : {})} {...(runAreas ? { onRun: runAreas } : {})} reveal={reveal} {...(state.status === 'ready' ? { history: state.history } : {})} drains={{ fix: state.status === 'ready' ? state.fixDrain ?? null : null, delve: state.status === 'ready' ? state.delveDrain ?? null : null, split: state.status === 'ready' ? state.splitDrain : null, triage: state.status === 'ready' ? state.triageDrain : null }}
              />
              <ResizeHandle
                orientation="horizontal" value={queueHeight} min={QUEUE.min} max={QUEUE.max}
                onInput={setQueueHeight} onChange={keepQueueHeight} aria-label="Resize the queue"
              />
              <HistoryPanel rows={state.history} picked={picked} onPick={pick} />
              <ResizeHandle
                orientation="horizontal" value={historyHeight} min={HISTORY.min} max={HISTORY.max}
                onInput={setHistoryHeight} onChange={keepHistoryHeight} aria-label="Resize the history"
              />
              {landing && <>
                <LandingPanel
                  landings={state.landings} waiting={state.waiting} guided={state.guided} live={liveInOrder(ledgers)} stamp={state.stamp} onPick={pick} onPickDefect={pickDefect}
                  {...(spotLanding ? { spot: { batch: spotLanding, card: <SpotCard batch={spotLanding} ledgers={spotLedgers} onPickDefect={pickDefect} stamp={state.stamp} /> } } : {})}
                />
                <ResizeHandle
                  orientation="horizontal" value={landingHeight} min={LANDING.min} max={LANDING.max}
                  onInput={setLandingHeight} onChange={keepLandingHeight} aria-label="Resize the landing panel"
                />
              </>}
              <LedgerList ledgers={ledgers} areas={areaIds} unscoured={unread} picked={picked} onPick={(id) => pick(id === picked ? null : id)} />
            </div>
            <ResizeHandle value={listWidth} min={LIST.min} max={LIST.max} onInput={setListWidth} onChange={keepListWidth} aria-label="Resize the ledger list" />
            <div ref={right} className={s.right}>
              {map.status === 'ready' && shown && <SaturationMap areas={shown.areas} shownAs={shown.shownAs} lines={state.status === 'ready' ? mapLinesOf(state) : undefined} icons={map.map.icons} ledgers={ledgers} queue={mapQueue} fixMarks={fixMarks} {...(queueFlags ? { flags: queueFlags } : {})} spotRound={spotRound} picked={picked} onPick={pick} onMenu={areaMenu.onMap} />}
              {map.status === 'ready' && (
                <ResizeHandle
                  orientation="horizontal" value={Math.min(mapHeight, mapRoom)} min={MAP.min} max={mapRoom}
                  onInput={setMapHeight} onChange={keepMapHeight} aria-label="Resize the map"
                />
              )}
              {ledger && !wholeLedger ? <p className={s.note}>Reading <AreaName id={ledger.id} />…</p>
                : ledger && wholeLedger ? <LedgerDetail ledger={wholeLedger} tag={<><SaturationTag ledger={ledger} ledgers={ledgers} /><KlocTag lines={sizeOf(ledger)} /></>} ejected={state.status === 'ready' ? state.ejected : undefined} ledgers={whole ?? []} history={state.status === 'ready' ? state.history : []} picked={defectPick} onPickDefect={pickDefect} places={placesOf(ledger.area, delvingOf(ledger.running))} actions={bumpAndShow && <BumpButtons ledger={ledger} queue={queue} fixQueue={fixQueue} onBump={bumpAndShow} tier={listedTiers?.[ledger.area]} {...(tierArea ? { onTier: tierArea } : {})} />} />
                : split ? <SplitPick row={split} listed={ledgers} urlOf={ledgerUrlOf} whyOf={whyUrlOf} onPick={pick} onPickDefect={pickDefect} />
                : group !== null ? <GroupDetail name={group} members={groupMembers} ledgers={ledgers} queue={queue} fixQueue={fixQueue} tiers={listedTiers ?? NO_TIERS} computedIds={state.status === 'ready' ? state.computedIds : undefined} onBump={bumpAndShow} onTier={tierArea} onPick={pick} />
                : unscoured ? <UnscouredArea info={unscoured} tag={<><SaturationTag ledger={undefined} ledgers={ledgers} /><KlocTag lines={unscoured.lines} /></>} places={placesOf(unscoured.id, false)} actions={bumpAndShow && <BumpButtons ledger={{ area: unscoured.id, running: null, stopped: null }} queue={queue} fixQueue={fixQueue} onBump={bumpAndShow} queues={['delve']} tier={listedTiers?.[unscoured.id]} {...(tierArea ? { onTier: tierArea } : {})} />} />
                : <p className={s.note}>{picked ? <><AreaName id={picked} /> has no saturation ledger.</> : 'Pick an area for its defects.'}</p>}
            </div>
          </div>
        )}
      </div>
      </CommitUrl.Provider>
      </AreaFilesUrl.Provider>
      </AreaSelectionProvider>
      </AreaTiersProvider>
      </PointAtProvider>
    </Shell>
  );
}
