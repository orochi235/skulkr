import { CyclePicker, Cycles, cycleOptionsOf, cyclesOf, isSetAsideOf, type CycleOption } from './Cycles';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Checkbox } from '@weasel-js/ui/components/Checkbox';
import { useDashPref } from '@dash/audits/dashPrefs';
import { DataGrid, type DataGridColumn } from '@weasel-js/ui/components/DataGrid';
import { InlineMarkdown } from '@weasel-js/ui/components/InlineMarkdown';
import { DelveAbout, DelveChart, DelveKey, hasCodexPass, hasHeldDefect } from './DelveChart';
import { GateChart } from './GateChart';
import { FixShelf, FixShelfAbout, FixShelfKey, FixStatusChip, FixSwatch, ShelfOrderSwitch } from './FixShelf';
import { isUnlanded, planIdsOf, stateAt, statesOf, type DefectStates } from './fixStatus';
import { LedgerHero } from './LedgerHero';
import { PassTableButton } from './PassTable';
import { AreaName } from './areaNames';
import { severityRank } from './format';
import { DefectCallout, useDefectCallout } from './DefectCallout';
import { LedgerFacts, StopStatus } from './LedgerFacts';
import type { EjectedDefect, FixShelf as FixShelfData, SaturationDefect, SaturationLedger, ScourHistoryRow } from './saturation.types';
import { EjectGlyph } from './EjectGlyph';
import { SpotGlyph } from './SpotGlyph';
import { liveDelvePassesOf } from './delveStart';
import { FilesSplit } from '@dash/areaFiles/FilesSplit';
import { WhereRefs } from '@dash/areaFiles/WhereRefs';
import { CommitLink } from './CommitLink';
import s from './LedgerDetail.module.css';
import { NotchBox } from './NotchBox';
import { delvingOf } from './queueCut';

const groupOfRow = (r: TableRow) => r.group;

const NO_EJECTED: ReadonlyMap<string, EjectedDefect> = new Map();
const NO_EJECTIONS: readonly EjectedDefect[] = [];

/** An ejected fix's mark beside its defect's id, saying on hover which failure ejected it. */
function EjectMark({ at }: { at: EjectedDefect }) {
  const why = `Ejected from a landing: its fix ${at.sha.slice(0, 10)} was reverted for ${at.keys[0] ?? 'a failure'}${at.keys.length > 1 ? ` and ${at.keys.length - 1} more` : ''}`;
  return <span role="img" aria-label="ejected" title={why} className={s.ejected}><EjectGlyph /></span>;
}

const COLUMNS: readonly DataGridColumn<SaturationDefect>[] = [
  { id: 'id', header: 'ID', accessor: (d) => Number(d.id.slice(1)), render: (d) => <span data-defect={d.id}>{d.id}</span>, className: s.id },
  { id: 'severity', header: 'Severity', accessor: (d) => severityRank(d.severity), render: (d) => d.severity || '–' },
  { id: 'claim', header: 'Defect', render: (d) => <InlineMarkdown text={d.claim} />, className: s.claim },
  { id: 'where', header: 'Where', render: (d) => <WhereRefs text={d.where} />, className: s.where },
  { id: 'sightings', header: 'Seen', numeric: true, render: (d) => (d.recurrent ? <><span className={s.recurrent} role="img" aria-label="recurrent" title="Recurrent: most passes keep finding it"><SpotGlyph /></span> {d.sightings}</> : d.sightings) },
  { id: 'sources', header: 'By', accessor: (d) => (d.onlyBy ? `${d.onlyBy} only` : d.sources.join(', ')), sortable: false },
  { id: 'status', header: 'Status', accessor: (d) => d.registry?.status ?? 'not landed', render: statusOf },
];

/** The table's columns, with a Fix column before Status where the ledger has a fix plan: each defect's tile (`states`,
 *  the shelf's), which moves before the registry's status does (that waits for a fix to land). */
export const columnsFor = (shelf: FixShelfData | null | undefined, states: DefectStates, ejected: ReadonlyMap<string, EjectedDefect> = NO_EJECTED): readonly DataGridColumn<SaturationDefect>[] => {
  // A row leads with its tile's color, so where its fix stands reads at the row's start, and an ejected fix's mark.
  const id: DataGridColumn<SaturationDefect> = {
    ...COLUMNS[0]!,
    render: (d) => {
      const out = ejected.get(d.id);
      return (
        <span data-defect={d.id}>
          {shelf && <FixSwatch status={stateAt(states, d.id).tile} />}{d.id}
          {out && <EjectMark at={out} />}
        </span>
      );
    },
  };
  if (!shelf) return [id, ...COLUMNS.slice(1)];
  const fix: DataGridColumn<SaturationDefect> = {
    id: 'fix', header: 'Fix', accessor: (d) => stateAt(states, d.id).tile,
    render: (d) => {
      const { tile } = stateAt(states, d.id);
      const at = shelf.statuses[d.id];
      return tile === 'waiting' ? '–' : <FixStatusChip status={tile} branch={at?.status === 'fixed' ? at.branch : null} />;
    },
  };
  return [id, ...COLUMNS.slice(1, -1), fix, COLUMNS.at(-1)!];
};

/** A ledger's defects split by whether each is closed (its served state), the unresolved first; a group only where it
 *  has rows, each a group of the one table (`tableRowsOf`), sorted within itself. A ledger served no states (from a
 *  server older than set-aside states) has every row unresolved. */
export const defectGroupsOf = (ledger: SaturationLedger) => {
  const states = statesOf(ledger);
  const closed = ledger.states ? ledger.defects.filter((d) => stateAt(states, d.id).state === 'closed') : [];
  const open = ledger.defects.filter((d) => !closed.includes(d));
  return [
    { label: 'Unresolved', closed: false, rows: open },
    { label: 'Resolved', closed: true, rows: closed },
  ].filter((g) => g.rows.length > 0);
};

/** A set-aside ledger the table folds in, and the tag its rows' ids wear: the cycle that read it, `c1`. */
export type AsideLedger = { of: SaturationLedger; tag: string };

/** The ledgers `cycles` read that `area` set aside itself, for the table with no cycle picked, each tagged with the
 *  first cycle that read it. */
export const asideLedgersOf = (cycles: readonly CycleOption[], area: string, ledgers: readonly SaturationLedger[]): AsideLedger[] =>
  [...new Set(cycles.map((o) => o.ledger))].flatMap((id) => (id && isSetAsideOf(id, area)
    ? ledgers.filter((l) => l.id === id).map((of) => ({ of, tag: `c${cycles.find((o) => o.ledger === id)!.cycle}` }))
    : []));

/** The table's groups, each with the ledger `of` it and the `tag` its rows' ids wear: `tabled`'s (the area's `ledger`,
 *  or a set-aside one a picked cycle read), cut to `passes` when one cycle is picked; with none, each `aside` ledger's
 *  rows folded into the same Unresolved and Resolved groups after the area's own, their ids tagged with their cycle
 *  (Mike, 2026-12-17). */
export const tableGroupsOf = (tabled: SaturationLedger, passes: readonly [number, number] | null, aside: readonly AsideLedger[]) => {
  const all = defectGroupsOf(tabled).map((g) => ({ ...g, of: tabled, tag: null as string | null }));
  if (!passes) {
    const folded = [...all, ...aside.flatMap((a) => defectGroupsOf(a.of).map((g) => ({ ...g, of: a.of, tag: a.tag })))];
    return [...folded.filter((g) => !g.closed), ...folded.filter((g) => g.closed)];
  }
  const [from, to] = passes;
  return all.map((g) => ({ ...g, rows: g.rows.filter((d) => d.firstOccasion !== null && d.firstOccasion >= from && d.firstOccasion <= to) }))
    .filter((g) => g.rows.length > 0);
};

/** The shelf's caption: its batches, and of its tiles (`planIdsOf`'s) how many are closed, fixed on a branch not yet
 *  landed, and out now, by their served states. */
export const fixFactsOf = (shelf: FixShelfData, states: DefectStates): string => {
  const plan = planIdsOf(shelf);
  const tiles = plan.all.map((id) => stateAt(states, id));
  const count = (test: (st: (typeof tiles)[number]) => boolean) => tiles.filter(test).length;
  const closed = count((st) => st.state === 'closed');
  const unlanded = count(isUnlanded);
  const fixing = count((st) => st.state === 'fixing');
  const extra = plan.extra.length ? ` + ${plan.extra.length} extra` : '';
  const under = [unlanded ? `${unlanded} unlanded` : '', fixing ? `${fixing} fixing` : ''].filter(Boolean).join(', ');
  return `${shelf.batches.length} batches${extra} · ${closed} of ${plan.all.length} closed${under ? `, ${under}` : ''}${shelf.ask.length ? ` · ${shelf.ask.length} to ask` : ''}`;
};

/** A defect's registry status, with the commit that resolved it. */
function statusOf(d: SaturationDefect) {
  if (!d.registry) return <span className={s.unlanded}>not landed</span>;
  return d.registry.sha ? <>{d.registry.status} <CommitLink sha={d.registry.sha} /></> : d.registry.status;
}

/** When a resolved defect was resolved, `2026-12-06 21:40` on the viewer's clock: the date of its registry line, else
 *  of the ruling over its fix-run verdict; null where neither says. */
export const resolvedAtOf = (d: SaturationDefect, shelf: FixShelfData | null | undefined): string | null => {
  const at = d.registry?.date ?? shelf?.statuses[d.id]?.ruled?.date ?? null;
  const t = at ? new Date(at) : null;
  if (!t || Number.isNaN(t.getTime())) return null;
  const two = (n: number) => String(n).padStart(2, '0');
  return `${t.getFullYear()}-${two(t.getMonth() + 1)}-${two(t.getDate())} ${two(t.getHours())}:${two(t.getMinutes())}`;
};

/** A resolved table's columns: `columns` and, last, when each defect was resolved. */
export const resolvedColumnsFor = (columns: readonly DataGridColumn<SaturationDefect>[], shelf: FixShelfData | null | undefined): readonly DataGridColumn<SaturationDefect>[] => [
  ...columns,
  { id: 'resolvedAt', header: 'Resolved', numeric: true, accessor: (d) => resolvedAtOf(d, shelf) ?? '', render: (d) => resolvedAtOf(d, shelf) ?? '–', className: s.date },
];

/** One row of the defects table: a defect `d` of the ledger `of`, in the group labeled `group`; `tag`, the cycle a
 *  set-aside ledger's row wears before its id, null for the area's own. */
export type TableRow = { id: string; d: SaturationDefect; of: SaturationLedger; group: string; closed: boolean; tag: string | null };

/** The groups' rows as one table's, each keyed by its ledger and defect, since a set-aside ledger reuses ids. */
export const tableRowsOf = (groups: ReturnType<typeof tableGroupsOf>): TableRow[] =>
  groups.flatMap((g) => g.rows.map((d) => ({ id: `${g.of.id}/${d.id}`, d, of: g.of, group: g.label, closed: g.closed, tag: g.tag })));

/** One table's columns over rows of several ledgers: each ledger's resolved columns (`byLedger`), in the order of the
 *  widest, a cell drawn by its row's ledger's column and '–' where that ledger has none (a Fix column with no plan). */
export const liftColumns = (byLedger: ReadonlyMap<SaturationLedger, readonly DataGridColumn<SaturationDefect>[]>): DataGridColumn<TableRow>[] => {
  const widest = [...byLedger.values()].reduce<readonly DataGridColumn<SaturationDefect>[]>((a, b) => (b.length > a.length ? b : a), []);
  return widest.map((c) => {
    const colOf = (r: TableRow) => byLedger.get(r.of)?.find((x) => x.id === c.id);
    const valueOf = (r: TableRow) => {
      const col = colOf(r);
      if (!col) return null;
      return col.accessor ? col.accessor(r.d) : (Reflect.get(r.d, col.id) as string | number | null | undefined);
    };
    return {
      id: c.id, header: c.header, className: c.className, numeric: c.numeric, sortable: c.sortable,
      accessor: valueOf,
      render: (r) => {
        const col = colOf(r);
        if (!col) return '–';
        const cell = col.render ? col.render(r.d) : String(valueOf(r) ?? '');
        // A set-aside ledger's id wears its cycle, since its ids repeat the area's own; `data-aside` keeps a pick's
        // scroll on the area's row.
        return c.id === 'id' && r.tag ? <span data-aside=""><span className={s.cycleTag}>{r.tag}</span> {cell}</span> : cell;
      },
    };
  });
};

/** A picked defect, with its area; `n` counts picks, so picking the same defect again scrolls to it again. */
export type DefectPick = { area: string; id: string; n: number };

/** One ledger: how far its reviews got, and its distinct defects; `picked`, a tile clicked on its chart or elsewhere,
 *  is the defect whose row it scrolls to and marks; `places`, its queue places, beside its title; `actions`, controls at
 *  the title row's end. */
export function LedgerDetail({ ledger, picked: pick, onPickDefect, places = null, actions = null, tag = null, history = [], ledgers = [], ejected = NO_EJECTIONS }: {
  ledger: SaturationLedger; picked: DefectPick | null; onPickDefect: (area: string, id: string) => void; places?: ReactNode; actions?: ReactNode;
  /** Shown beside the title: the area's saturation (`SaturationTag`). */
  tag?: ReactNode;
  history?: readonly ScourHistoryRow[];
  /** Every ledger, for a picked cycle whose delves read one a fresh delve has since set aside. */
  ledgers?: readonly SaturationLedger[];
  /** The defects whose fixes a landing ejected, every area's (`scour ls --json`'s `ejected`). */
  ejected?: readonly EjectedDefect[] | undefined;
}) {
  const carriedFrom = ledger.carriedFrom ?? null;
  const cycleOptions = useMemo(() => cycleOptionsOf(cyclesOf(history, ledger.id, carriedFrom), ledger.id), [history, ledger.id, carriedFrom]);
  const reviewed = useMemo(() => [...ledger.inheritedAt ?? [], ...ledger.passes.flatMap((p) => p.at ?? [])], [ledger.inheritedAt, ledger.passes]);
  const [cycle, setCycle] = useState<number | null>(null);
  useEffect(() => setCycle(null), [ledger.id]);
  const option = cycle === null ? null : cycleOptions[cycle] ?? null;
  // A set-aside cycle's defects are its own ledger's; the rest of the detail stays the area's.
  const tabled = option?.ledger && option.ledger !== ledger.id ? ledgers.find((l) => l.id === option.ledger) ?? ledger : ledger;
  const picked = pick?.area === ledger.id ? pick : null;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!picked) return;
    const cell = scroll.current?.querySelector(`[data-defect="${CSS.escape(picked.id)}"]:not([data-aside] *)`);
    cell?.closest('tr')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [picked]);
  // The defect hovered on either chart, traced on both, its callout over the header.
  const { hostEvents, traced, setTraced, at: pointer } = useDefectCallout<HTMLElement>();
  const [shelfOrder, setShelfOrder] = useDashPref('saturation.shelfOrder');
  const states = statesOf(ledger);
  const [fold, setFold] = useDashPref('saturation.collapseResolved');
  // Only a delve grows the chart toward its cap; a fix run's max counts batches, not passes.
  const delving = delvingOf(ledger.running);
  useEffect(() => setTraced(null), [ledger.id, setTraced]);
  // A set-aside ledger shown whole: its cycle read all of it.
  const passes = tabled === ledger ? option?.passes ?? null : null;
  // With no cycle picked, every cycle's: the area's ledger, and folded in with it each of its own a fresh delve set aside.
  // A carry donor's cycles are left out: what it carried is the area's own, the rest its donor's.
  const aside = useMemo(() => (cycle !== null ? [] : asideLedgersOf(cycleOptions, ledger.id, ledgers)), [cycle, cycleOptions, ledger.id, ledgers]);
  const groups = useMemo(() => tableGroupsOf(tabled, passes, aside), [tabled, passes, aside]);
  const rows = useMemo(() => tableRowsOf(groups), [groups]);
  const columns = useMemo(() => liftColumns(new Map([...new Set(groups.map((g) => g.of))].map((l) => [
    l, resolvedColumnsFor(columnsFor(l.fix, statesOf(l), new Map(ejected.filter((e) => e.area === l.id).map((e) => [e.id, e]))), l.fix),
  ] as const))), [groups, ejected]);
  const counts = useMemo(() => {
    const out = new Map<string, number>();
    for (const g of groups) out.set(g.label, (out.get(g.label) ?? 0) + g.rows.length);
    return out;
  }, [groups]);
  // Spread into the grid rather than written on it: published weasel (2.1.0) has no row groups yet and ignores these, and
  // a prop written out would fail the typecheck against it.
  const grouping = {
    groupOf: counts.size > 1 ? groupOfRow : undefined,
    groupHeader: (g: string) => <>{g} · <span className={s.num}>{counts.get(g)}</span></>,
  };
  const pickDefect = useCallback((id: string) => onPickDefect(ledger.id, id), [onPickDefect, ledger.id]);
  return (
    <section className={s.detail} aria-label={`${ledger.area}'s defects`}>
      <header className={s.head} {...hostEvents}>
        <div className={`${s.headRow} ${s.summaryTitle}`}>
          <span className={s.titleRow}><h2 className={s.title}><AreaName id={ledger.id} /></h2>{tag}{places}<DelveAbout ledger={ledger} picks /></span>
          <StopStatus ledger={ledger} className={s.headStatus} />
          <span className={s.end}><CyclePicker options={cycleOptions} value={cycle} onChange={setCycle} />{actions}</span>
        </div>
        <div className={s.summary}>
          <LedgerHero ledger={ledger} delvePasses={liveDelvePassesOf(ledger, history)} />
          <LedgerFacts ledger={ledger} />
          {ledger.fix && ledger.fix.batches.length > 0 && (
            <div className={s.stack}>
              <NotchBox title="Fix plan" actions={<ShelfOrderSwitch order={shelfOrder} onChange={setShelfOrder} />} className={s.fixBox}>
                <div className={s.titleRow}>
                  <span className={s.facts}>{fixFactsOf(ledger.fix, states)}</span><FixShelfAbout />
                </div>
                <FixShelf shelf={ledger.fix} states={states} order={shelfOrder} onPickDefect={pickDefect} traced={traced} onTrace={setTraced} />
              </NotchBox>
            </div>
          )}
          <GateChart ledger={ledger} />
          <Cycles rows={history} area={ledger.id} from={carriedFrom} share={{ defects: ledger.defects, states: ledger.states }} reviewed={reviewed} picked={cycle} onPick={setCycle} />
          <NotchBox title="Passes" className={s.legend}><DelveKey codex={hasCodexPass(ledger)} held={hasHeldDefect(ledger)} /></NotchBox>
          {ledger.fix && ledger.fix.batches.length > 0 && <NotchBox title="Fixes" className={`${s.legend} ${s.legendFixes}`}><FixShelfKey /></NotchBox>}
          <div className={s.chart}><DelveChart ledger={ledger} max={delving ? ledger.running!.max : null} live={delving} onPickDefect={pickDefect} traced={traced} onTrace={setTraced} fold={fold} /><div className={s.chartFoot}><PassTableButton ledger={ledger} /><Checkbox isSelected={fold} onChange={setFold}>Fold resolved passes</Checkbox></div></div>
        </div>
        <DefectCallout ledger={ledger} states={states} id={traced} at={pointer} />
      </header>
      <FilesSplit id={ledger.area}>
      <div ref={scroll} className={s.scroll}>
        <DataGrid
          rows={rows} columns={columns} defaultSort={{ columnId: 'sightings', direction: 'desc' }} empty="No defects."
          {...grouping}
          rowClassName={(r) => [r.of === ledger && r.d.id === picked?.id ? s.picked : '', r.closed ? s.closed : ''].filter(Boolean).join(' ') || undefined}
        />
      </div>
      </FilesSplit>
    </section>
  );
}
