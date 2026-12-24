import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ResizeHandle } from '@weasel-js/ui/components/ResizeHandle';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { Shell } from '@dash/Shell';
import { AppTitle } from '@dash/AppTitle';
import { categoriesUrlFor, ledgerUrlFor, saturationUrl, tenantsUrl } from '@dash/dataSource';
import { hashFor, readHash } from '@dash/hash';
import { PageSwitch } from '@dash/pageView';
import { TenantTitle } from '@dash/tenants/TenantTitle';
import { useRepoSettings } from '@dash/tenants/useRepoSettings';
import { useTenantChoice, useTenants } from '@dash/tenants/useTenants';
import { titleFor } from '@dash/title';
import { readSize, useViewerPref } from '@dash/audits/viewerPref';
import { useSaturation } from '@dash/saturation/useSaturation';
import { useWholeLedgers } from '@dash/saturation/useWholeLedgers';
import { AreaTiersProvider } from '@dash/saturation/areaTiers';
import { AreaName } from '@dash/saturation/areaNames';
import { corpusRowsOf, filteredRows, NO_FILTER, severityRank, tallyBy, toggled, UNCATEGORIZED, type CategoryList, type CorpusFilter, type CorpusRow, type CorpusState, type TimelineMode } from './corpus';
import { lineKeysOf } from './timeline';
import { rangeText, Timeline } from './TimelineChart';
import s from './DredgePage.module.css';

const LIST = { min: 180, max: 520, initial: 260 } as const;
const DETAIL = { min: 240, max: 720, initial: 380 } as const;
/** The most rows the table draws at once; the rest are a count. */
const SHOWN = 400;
/** While some defects have no category (`skulkr categorize` still running), the categories are read again this often. */
const CATEGORY_POLL_MS = 60_000;
const STATES = [{ value: 'all', label: 'All' }, { value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }] as const;

/** The tenant's categories, read again while some are missing; null until the first answer. */
function useCategories(url: string | null): CategoryList | null {
  const [answer, setAnswer] = useState<{ url: string; list: CategoryList } | null>(null);
  const missing = answer?.url === url ? answer.list.uncategorized > 0 : true;
  useEffect(() => {
    if (!url) return undefined;
    let live = true;
    const read = () => void fetch(url, { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() as Promise<CategoryList> : Promise.reject(new Error(String(res.status)))))
      .then((list) => { if (live) setAnswer({ url, list }); })
      .catch(() => {});
    read();
    const timer = missing ? setInterval(read, CATEGORY_POLL_MS) : undefined;
    return () => { live = false; clearInterval(timer); };
  }, [url, missing]);
  return answer?.url === url ? answer.list : null;
}

/** The areas the hash names, comma-joined. */
const hashAreas = (): string[] => (readHash().area ?? '').split(',').filter(Boolean);

type SortKey = 'area' | 'id' | 'category' | 'severity' | 'state' | 'sightings' | 'claim';
const COLUMNS: readonly { key: SortKey; label: string; num?: boolean }[] = [
  { key: 'area', label: 'Area' }, { key: 'id', label: 'ID' }, { key: 'category', label: 'Category' }, { key: 'severity', label: 'Severity' },
  { key: 'state', label: 'State' }, { key: 'sightings', label: 'Seen', num: true }, { key: 'claim', label: 'Claim' },
];
const compare = (key: SortKey) => (a: CorpusRow, b: CorpusRow): number =>
  key === 'sightings' ? a.sightings - b.sightings
    : key === 'severity' ? severityRank(a.severity) - severityRank(b.severity)
    : key === 'id' ? a.id.localeCompare(b.id, undefined, { numeric: true })
    : a[key].localeCompare(b[key]);

/**
 * Dredge: the defects of one or more areas, picked from the list beside, sorted through by kind of bug (`skulkr
 * categorize`), severity and state. A category's or area's bar narrows the table to it; a row's click shows the
 * defect whole, its triage included.
 */
export function DredgePage({ base = import.meta.env.BASE_URL, dev = true }: { base?: string; dev?: boolean } = {}) {
  const tenants = useTenants({ url: tenantsUrl(base), dev });
  const names = tenants.status === 'ready' ? tenants.names : [];
  const [tenant, choose] = useTenantChoice(names);
  useRepoSettings(tenants, tenant);
  const state = useSaturation(tenant === null ? null : saturationUrl(base, tenant));
  const categories = useCategories(tenant === null ? null : categoriesUrlFor(base, tenant));
  const [picked, setPicked] = useState<string[]>(hashAreas);
  const [filter, setFilter] = useState<CorpusFilter>(NO_FILTER);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'severity', dir: 1 });
  const [chosen, setChosen] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState<TimelineMode>('found');
  const [listWidth, setListWidth, keepListWidth] = useViewerPref('dredge.list', LIST.initial, readSize);
  const [detailWidth, setDetailWidth, keepDetailWidth] = useViewerPref('dredge.detail', DETAIL.initial, readSize);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    root.current?.style.setProperty('--dredge-list-width', `${listWidth}px`);
    root.current?.style.setProperty('--dredge-detail-width', `${detailWidth}px`);
  }, [listWidth, detailWidth]);

  // The picked areas ride in the hash, so a link or a reload brings them back.
  useEffect(() => {
    if (tenant === null) return;
    window.history.replaceState(null, '', hashFor({ tenant, round: null, view: 'dredge', area: picked.join(',') || null }));
  }, [tenant, picked]);
  useEffect(() => setFilter((f) => ({ ...f, areas: f.areas.filter((a) => picked.includes(a)) })), [picked]);

  const ledgers = state.status === 'ready' ? state.ledgers : [];
  const own = useMemo(() => ledgers.filter((l) => l.id === l.area).toSorted((a, b) => a.area.localeCompare(b.area)), [ledgers]);
  const listed = useMemo(() => own.filter((l) => l.area.toLowerCase().includes(query.trim().toLowerCase())), [own, query]);
  const whole = useWholeLedgers(tenant === null ? null : ledgerUrlFor(base, tenant), picked, ledgers);
  // The areas the picked ones' carried defects came from, read too so those defects are dated by their first sighting.
  const donorIds = useMemo(() => [...new Set((whole ?? []).flatMap((l) => l.defects.flatMap((d) => (d.carried ? [d.carried.area] : []))))]
    .filter((a) => !picked.includes(a) && own.some((l) => l.id === a)).sort(), [whole, picked, own]);
  const donors = useWholeLedgers(tenant === null || !donorIds.length ? null : ledgerUrlFor(base, tenant), donorIds, ledgers);
  const rows = useMemo(() => corpusRowsOf(whole ?? [], categories, donors ?? []), [whole, categories, donors]);
  const lineKeys = useMemo(() => lineKeysOf(rows), [rows]);
  const overTime = useMemo(() => filteredRows(rows, filter, ['range', 'categories']), [rows, filter]);
  const shown = useMemo(() => filteredRows(rows, filter).toSorted((a, b) => sort.dir * compare(sort.key)(a, b) || a.key.localeCompare(b.key)), [rows, filter, sort]);
  const byCategory = useMemo(() => tallyBy(filteredRows(rows, filter, ['categories']), (r) => r.category), [rows, filter]);
  const byArea = useMemo(() => tallyBy(filteredRows(rows, filter, ['areas']), (r) => r.area), [rows, filter]);
  const severities = useMemo(() => tallyBy(filteredRows(rows, filter, ['severities']), (r) => r.severity).toSorted((a, b) => severityRank(a.key) - severityRank(b.key)), [rows, filter]);
  const what = useMemo(() => new Map((categories?.taxonomy ?? []).map((c) => [c.id, c.what])), [categories]);
  const detail = shown.find((r) => r.key === chosen) ?? rows.find((r) => r.key === chosen) ?? null;
  const most = Math.max(1, ...byCategory.map((c) => c.total));
  const mostArea = Math.max(1, ...byArea.map((c) => c.total));

  const heading = tenant !== null ? <TenantTitle names={names} current={tenant} error={tenants.status === 'ready' ? tenants.error : undefined} onChoose={choose} /> : <AppTitle />;
  const header = categories && categories.uncategorized > 0
    ? <span className={s.note}>{categories.uncategorized.toLocaleString('en-US')} defects not yet categorized (<code>skulkr categorize</code>)</span>
    : null;
  const bar = (t: { key: string; open: number; closed: number; total: number }, max: number, on: boolean, toggle: () => void, label: React.ReactNode, title: string) => (
    <li key={t.key}>
      <button type="button" className={`${s.bar} ${on ? s.on : ''}`} aria-pressed={on} onClick={toggle} title={title}>
        <span className={s.barLabel}>{label}</span>
        <span className={s.track}>
          <span className={s.open} style={{ width: `${(100 * t.open) / max}%` }} />
          <span className={s.closed} style={{ width: `${(100 * t.closed) / max}%` }} />
        </span>
        <span className={s.figure}>{t.total.toLocaleString('en-US')}</span>
      </button>
    </li>
  );

  return (
    <Shell title={titleFor(tenant)} heading={heading} nav={dev ? <PageSwitch tenant={tenant} current="dredge" /> : null} header={header}>
      <AreaTiersProvider value={state.status === 'ready' ? state.tiers : null}>
      <div ref={root} className={s.root}>
        <aside className={s.areas} aria-label="Areas">
          <input className={s.search} type="search" placeholder="Filter areas" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter areas" />
          <div className={s.areaActions}>
            <button type="button" onClick={() => setPicked([...new Set([...picked, ...listed.map((l) => l.area)])])}>Pick shown</button>
            <button type="button" onClick={() => setPicked([])} disabled={!picked.length}>Clear</button>
            <span className={s.count}>{picked.length} of {own.length}</span>
          </div>
          <ul className={s.areaList}>
            {listed.map((l) => (
              <li key={l.area}>
                <label className={s.areaRow}>
                  <input type="checkbox" checked={picked.includes(l.area)} onChange={() => setPicked(toggled(picked, l.area))} />
                  <span className={s.areaName}><AreaName id={l.area} /></span>
                  <span className={s.figure} title={`${l.counts.open + (l.counts.folded ?? 0)} open, ${l.counts.closed} closed`}>{(l.counts.open + (l.counts.folded ?? 0) + l.counts.closed).toLocaleString('en-US')}</span>
                </label>
              </li>
            ))}
          </ul>
        </aside>
        <ResizeHandle value={listWidth} min={LIST.min} max={LIST.max} onInput={setListWidth} onChange={keepListWidth} aria-label="Resize the area list" />
        <main className={s.main}>
          {state.status === 'loading' && <p className={s.note}>Reading the areas…</p>}
          {state.status === 'failed' && <p className={s.note}>Couldn&apos;t read the areas: {state.error}</p>}
          {state.status === 'ready' && !picked.length && <p className={s.note}>Pick one or more areas to dredge their defects.</p>}
          {picked.length > 0 && !whole && <p className={s.note}>Reading {picked.length === 1 ? <AreaName id={picked[0]!} /> : `${picked.length} areas`}…</p>}
          {picked.length > 0 && whole && (
            <>
              <div className={s.facets}>
                <SegmentedBar aria-label="State" size="sm" items={STATES} value={filter.state} onChange={(v) => v && setFilter({ ...filter, state: v as CorpusState | 'all' })} />
                <span className={s.chips} role="group" aria-label="Severity">
                  {severities.map((t) => (
                    <button key={t.key} type="button" className={`${s.chip} ${filter.severities.includes(t.key) ? s.on : ''}`} aria-pressed={filter.severities.includes(t.key)} onClick={() => setFilter({ ...filter, severities: toggled(filter.severities, t.key) })}>
                      {t.key} <span className={s.figure}>{t.total}</span>
                    </button>
                  ))}
                </span>
                {filter.range && <button type="button" className={`${s.chip} ${s.on}`} onClick={() => setFilter({ ...filter, range: null })} title="Let the time range go">{rangeText(filter.range)} ×</button>}
                {(filter.categories.length > 0 || filter.severities.length > 0 || filter.areas.length > 0 || filter.state !== 'all' || filter.range) && (
                  <button type="button" className={s.chip} onClick={() => setFilter(NO_FILTER)}>Clear filters</button>
                )}
                <span className={s.count}>{shown.length.toLocaleString('en-US')} of {rows.length.toLocaleString('en-US')} defects</span>
              </div>
              <Timeline rows={overTime} keys={lineKeys} mode={mode} onMode={setMode} range={filter.range} onRange={(range) => setFilter({ ...filter, range })}
                picked={filter.categories} onToggle={(c) => setFilter({ ...filter, categories: toggled(filter.categories, c) })} what={what} />
              <div className={s.charts}>
                <section aria-label="By category">
                  <h3 className={s.chartTitle}>By category <span className={s.legend}><span className={s.open} /> open <span className={s.closed} /> closed</span></h3>
                  <ul className={s.bars}>
                    {byCategory.map((t) => bar(t, most, filter.categories.includes(t.key), () => setFilter({ ...filter, categories: toggled(filter.categories, t.key) }),
                      t.key, `${t.key}: ${what.get(t.key) ?? (t.key === UNCATEGORIZED ? 'not yet read by skulkr categorize, or not in the registry' : '')}\n${t.open} open, ${t.closed} closed`))}
                  </ul>
                </section>
                {picked.length > 1 && (
                  <section aria-label="By area">
                    <h3 className={s.chartTitle}>By area</h3>
                    <ul className={s.bars}>
                      {byArea.map((t) => bar(t, mostArea, filter.areas.includes(t.key), () => setFilter({ ...filter, areas: toggled(filter.areas, t.key) }),
                        <AreaName id={t.key} />, `${t.key}: ${t.open} open, ${t.closed} closed`))}
                    </ul>
                  </section>
                )}
              </div>
              <div className={s.tableWrap}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      {COLUMNS.map((c) => (
                        <th key={c.key} scope="col" className={c.num ? s.num : undefined} aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
                          <button type="button" onClick={() => setSort(sort.key === c.key ? { key: c.key, dir: sort.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 })}>
                            {sort.key === c.key ? (sort.dir === 1 ? '↑ ' : '↓ ') : ''}{c.label}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {shown.slice(0, SHOWN).map((r) => (
                      <tr key={r.key} className={r.key === chosen ? s.chosen : undefined} onClick={() => setChosen(r.key === chosen ? null : r.key)}>
                        <td><AreaName id={r.area} /></td><td>{r.id}</td><td>{r.category}</td><td>{r.severity}</td>
                        <td className={r.state === 'open' ? s.openText : s.closedText}>{r.state}</td><td className={s.num}>{r.sightings}</td><td className={s.claim}>{r.claim}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {shown.length > SHOWN && <p className={s.note}>{(shown.length - SHOWN).toLocaleString('en-US')} more; narrow the filters to see them.</p>}
              </div>
            </>
          )}
        </main>
        <ResizeHandle value={detailWidth} min={DETAIL.min} max={DETAIL.max} onInput={(w) => setDetailWidth(w)} onChange={keepDetailWidth} aria-label="Resize the defect detail" invert />
        <aside className={s.detail} aria-label="Defect">
          {detail ? (
            <>
              <h3 className={s.detailTitle}><AreaName id={detail.area} /> {detail.id}</h3>
              <p className={s.detailClaim}>{detail.claim}</p>
              <dl className={s.fields}>
                <dt>Where</dt><dd><code>{detail.where}</code></dd>
                <dt>Category</dt><dd title={what.get(detail.category)}>{detail.category}{what.get(detail.category) ? <span className={s.muted}> — {what.get(detail.category)}</span> : null}</dd>
                <dt>Severity</dt><dd>{detail.severity}{detail.size ? `, ${detail.size}-sized` : ''}</dd>
                <dt>State</dt><dd>{detail.state}{detail.reason ? ` (${detail.reason})` : ''}</dd>
                <dt>Seen</dt><dd>{detail.sightings} {detail.sightings === 1 ? 'time' : 'times'}</dd>
                {detail.cause && <><dt>Cause</dt><dd>{detail.cause}</dd></>}
                {detail.scenario && <><dt>Scenario</dt><dd>{detail.scenario}</dd></>}
                {detail.registry && <><dt>Registry</dt><dd><code>{detail.registry}</code></dd></>}
              </dl>
              {tenant !== null && <a className={s.link} href={hashFor({ tenant, round: null, view: 'saturation', area: detail.area })}>Open the area in Scour</a>}
            </>
          ) : <p className={s.note}>Pick a defect for its whole story.</p>}
        </aside>
      </div>
      </AreaTiersProvider>
    </Shell>
  );
}
