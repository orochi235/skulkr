import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, getNodeText, screen, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { queueListOf, queueRowsOf } from '@dash/test/queueList';
import { renderWithIcons } from '@dash/test/icons';
import { SaturationPage } from './SaturationPage';
import type { FixQueueRow, SaturationLedger } from './saturation.types';
import { listedLedgerOf } from './fixStatus';
import { byCellOf, fixHoursOf, mapAreasFor, saturationByArea, scourPillsOf, sizedBy } from './SaturationMap';
import type { AuditArea } from '@dash/audits/skulkrMap.types';
import fixture from '@dash/audits/fixture.map.json';
import { layoutMap } from '@dash/audits/mapLayout';

/** Served states as the server would give them for defects no fix run has touched: closed where the registry says so. */
const servedOf = (defects: SaturationLedger['defects'], fixed: Readonly<Record<string, 'fixed' | 'closed'>> = {}) => {
  const states = Object.fromEntries(defects.map((d) => [d.id, fixed[d.id] === 'fixed' ? { state: 'fixed', reason: null, run: 1, tile: 'merging' }
    : fixed[d.id] === 'closed' ? { state: 'closed', reason: 'landed', run: 1, tile: 'fixed' }
    : d.registry && d.registry.status !== 'open' ? { state: 'closed', reason: 'registry', run: null, tile: 'fixed' }
    : { state: 'open', reason: null, run: null, tile: 'waiting' }])) as NonNullable<SaturationLedger['states']>;
  const count = (state: string) => Object.values(states).filter((st) => st.state === state).length;
  return { states, tally: { open: count('open'), fixing: 0, fixed: count('fixed'), landing: 0, closed: count('closed'), question: 0, closedBy: {} } };
};

const ledger = (id: string, unseen: number, defects: SaturationLedger['defects']): SaturationLedger => ({
  ...servedOf(defects),
  id, area: id, commit: '9c4522d63555ec5f264441bcef4cd6a1917eac02', files: 26, occasions: 24, sources: { codex: 1, claude: 23 },
  costUsd: 23.28, distinct: defects.length, total: defects.length + unseen, unseen, nextNew: 0.147, nextUsd: 1.2, lines: null, defectsPerKloc: null, unseenPerKloc: null, limit: { usd: 1.5, times: null, goingUsd: null, text: '$1.50' }, usdPerKloc: null, passes: [],
  stopped: "the next occasion's chance of a new finding is under 15% (14.7%)", updated: '2026-11-25T07:50:00Z', defects, running: null,
});

const NO_KLOC = { kloc: null, unseenPerKloc: null, defectsPerKloc: null, usdPerKloc: null };
const PRICE = { goingUsd: null, limitUsd: 1.5, nextUsd: 1.2, stopped: "the next occasion's chance of a new finding is under 15% (14.7%)" };

const LEDGERS = [
  ledger('core.animation', 9.6, [
    { id: 'D1', claim: 'A rejected tween still records its pose', where: 'poseHelpers.ts:110', severity: 'medium', sightings: 7, seenAt: [1, 3, 5, 8, 12, 20, 24], firstOccasion: 1, sources: ['codex', 'claude'], onlyBy: null, registry: { id: 'd-0123456789', status: 'fixed', sha: '96c86df9c8aa' } },
    { id: 'D2', claim: 'A pose read during teardown throws', where: 'animator.ts:40', severity: 'low', sightings: 0, seenAt: [], firstOccasion: null, sources: [], onlyBy: 'codex', registry: null },
  ]),
  ledger('geom.booleans', 1.2, []),
];

function serve(ledgers: readonly SaturationLedger[] = LEDGERS, queue: readonly string[] = [], fixQueue: readonly FixQueueRow[] = []) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => (String(url).endsWith('api/tenants')
    ? new Response('[{"name":"weasel"}]', { status: 200 })
    : String(url).endsWith('/map')
      ? new Response(JSON.stringify(fixture), { status: 200 })
      : String(url).includes('/ledger?')
        ? new Response(JSON.stringify({ ledgers: new URL(String(url), 'http://x').searchParams.getAll('id').flatMap((id) => ledgers.filter((l) => l.id === id)) }), { status: 200 })
        : new Response(JSON.stringify({ ledgers: ledgers.map(listedLedgerOf), queue, fixQueue }), { status: 200 }))));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  window.location.hash = '';
});

/** Unfolds every run of passes the delve chart folded (a fixed defect's passes fold). */
const unfoldAll = (root: Element) => {
  for (const b of [...root.querySelectorAll('[role="button"][aria-label$="click to unfold"]')]) fireEvent.click(b);
};

describe('SaturationPage', () => {
  it('shows the map and a picked area before the first ledger exists', async () => {
    serve([], ['ui.menu']);
    window.location.hash = '#weasel/scour/ui.menu';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);

    expect(await screen.findByLabelText('Size the map by')).toBeInTheDocument();
    expect(await screen.findByRole('region', { name: 'ui.menu, not delved yet' })).toBeInTheDocument();
  });

  it('shows what each live scour process is doing, and picks its area when its name is clicked', async () => {
    serve([{ ...LEDGERS[0]!, running: {
      pid: 2804, since: new Date(Date.now() - 47 * 60_000).toISOString(), account: 'ABC', does: 'delve', max: 40,
      jobs: [{ key: '25-claude', step: 'review', at: null, line: 'skulkr: finding {"claim":"x"}', progress: { done: 5, of: 14 } }],
      log: ['2026-11-25T23:00:00Z 24/40 claude: 3 findings, 0 new'],
    } }, LEDGERS[1]!]);
    window.location.hash = '#weasel/scour';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const now = await screen.findByRole('region', { name: 'Scouring now' });
    expect(within(now).getByText(/pid 2804$/)).toBeInTheDocument();
    expect(within(now).getByTitle('Claude account: ABC')).toHaveTextContent('ABC');
    expect(within(now).getAllByText('25').length).toBeGreaterThan(0);
    // LiveQuantity draws the elapsed time as a `<data>` with a span per field.
    expect(within(now).getByText((_, el) => el?.tagName === 'DATA' && /^47:0\d$/.test(el.textContent ?? ''))).toBeInTheDocument();
    expect(within(now).getByText('5/14')).toBeInTheDocument();
    expect(within(now).getByText(/ 24\/40 claude: 3 findings, 0 new$/)).toBeInTheDocument();
    fireEvent.click(within(now).getByText('core.animation'));
    expect(window.location.hash).toBe('#weasel/scour/core.animation');
  });

  it("draws a live triage job's own figures, and no delve chart nor its key", async () => {
    const live = { pid: 2804, since: new Date().toISOString(), account: 'ABC', max: null, jobs: [], log: [] };
    serve([{ ...LEDGERS[0]!, running: { ...live, does: 'triage', triage: { awaiting: 4, unread: 9 } } }, { ...LEDGERS[1]!, running: { ...live, pid: 2805, does: 'delve', max: 40 } }]);
    window.location.hash = '#weasel/scour';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const now = await screen.findByRole('region', { name: 'Scouring now' });
    expect(within(now).getByText(/pid 2804$/)).toBeInTheDocument();
    expect(within(now).getByText('questions')).toBeInTheDocument();
    // The one key is the delve's beside it.
    expect(within(now).getAllByLabelText('What the delve chart shows')).toHaveLength(1);
  });

  it('lists every area on the map and every ledger as a tree, and shows the picked one’s defects with the area in the hash', async () => {
    serve();
    window.location.hash = '#weasel/saturation';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const scoured = await screen.findByTitle(/^areas scoured Areas/);
    expect(scoured).toHaveTextContent('2');
    expect(within(scoured).getByLabelText('areas scoured')).toBeInTheDocument();
    expect(screen.getByTitle(/^defect open Open/)).toHaveTextContent('1');
    expect(screen.getByTitle(/^closed Closed/)).toHaveTextContent('1');
    expect(screen.queryByTitle(/^limit The/)).toBeNull();
    expect(screen.getByText('$46.56')).toBeInTheDocument();
    const list = screen.getByRole('region', { name: 'Ledgers' });
    await within(list).findByText('ui');
    const top = within(list).getAllByRole('treeitem').filter((r) => r.getAttribute('aria-level') === '1');
    // A branch's own text is its name; its count of areas within follows in a pill of its own.
    expect(top.map((r) => getNodeText(within(r).getAllByText(/./)[0]!))).toEqual(['core', 'geom', 'ui']);
    expect(screen.getByText('Pick an area for its defects.')).toBeInTheDocument();

    fireEvent.change(within(list).getByRole('searchbox'), { target: { value: 'core.animation' } });
    fireEvent.click(await within(list).findByText('animation'));
    const detail = await screen.findByRole('region', { name: "core.animation's defects" });
    expect(within(detail).getByText('A rejected tween still records its pose')).toBeInTheDocument();
    expect(within(detail).getByText('codex only')).toBeInTheDocument();
    expect(within(detail).getByText('96c86df9c8')).toBeInTheDocument();
    expect(within(detail).getByText('not landed')).toBeInTheDocument();
    expect(window.location.hash).toBe('#weasel/scour/core.animation');
  });

  it('shades the map by each own ledger’s unresolved defects, by the registry where it has landed', () => {
    expect([...saturationByArea([...LEDGERS, { ...LEDGERS[1]!, id: 'geom.booleans.9c4522d635' }].map(listedLedgerOf))]).toEqual([
      ['core.animation', { open: 1, fixed: 1, fixedPerKloc: null, fixHours: null, unseen: 9.6, distinct: 2, occasions: 24, nextNew: 0.147, total: 11.6, costUsd: 23.28, ...NO_KLOC, ...PRICE }],
      ['geom.booleans', { open: 0, fixed: 0, fixedPerKloc: null, fixHours: null, unseen: 1.2, distinct: 0, occasions: 24, nextNew: 0.147, total: 1.2, costUsd: 23.28, ...NO_KLOC, ...PRICE }],
    ]);
  });

  it('counts a defect fixed on a branch not yet landed neither open nor fixed on the map, and fixed once its run lands', () => {
    const l = LEDGERS[0]!;
    const open = l.defects.find((d) => (d.registry?.status ?? 'open') === 'open')!;
    const unlanded = { ...l, ...servedOf(l.defects, { [open.id]: 'fixed' }) };
    expect(saturationByArea([listedLedgerOf(unlanded)]).get(l.area)).toMatchObject({ open: 0, fixed: 1 });
    const fixed = { ...l, ...servedOf(l.defects, { [open.id]: 'closed' }) };
    expect(saturationByArea([listedLedgerOf(fixed)]).get(l.area)).toMatchObject({ open: 0, fixed: 2 });
    expect(saturationByArea([listedLedgerOf({ ...fixed, lines: 500 })]).get(l.area)!.fixedPerKloc).toBe(4);
  });

  it('gives an area its hours since a fix run ended, 0 while one runs and null before any', () => {
    expect(fixHoursOf(null, 0)).toBeNull();
    expect(fixHoursOf({ finished: null }, 0)).toBe(0);
    expect(fixHoursOf({ finished: '2026-11-27T10:00:00Z' }, Date.parse('2026-11-27T13:30:00Z'))).toBe(3.5);
  });

  it('draws the map above the defects', async () => {
    serve();
    window.location.hash = '#weasel/saturation';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    expect(await screen.findByRole('img', { name: /Treemap of every audit area/ })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Color the map by' })).toHaveValue('saturation');
    expect(within(screen.getByRole('combobox', { name: 'Color the map by' })).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'saturation', 'chance next review finds a new defect', 'defects not found yet (est.)', 'defects not found yet per 1,000 lines (est.)', 'defects open', 'defects fixed',
      'defects fixed per 1,000 lines', 'hours since a fix run', 'defects found',
      'defects found per 1,000 lines', 'defects it holds (est.)', 'reviews', 'spend', 'spend per 1,000 lines', 'thousands of lines of code', 'priority',
    ]);
  });

  it('opens on the area the hash names', async () => {
    serve();
    window.location.hash = '#weasel/saturation/geom.booleans';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    expect(await screen.findByRole('region', { name: "geom.booleans's defects" })).toBeInTheDocument();
  });

  it("lists scour's queue in its own pane, each with its size after its name and its known defects, and picks an area from it", async () => {
    serve([LEDGERS[0]!, { ...LEDGERS[1]!, lines: 2400 }], ['geom.booleans', 'ui.menu']);
    window.location.hash = '#weasel/scour';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const pane = await screen.findByRole('region', { name: 'Scour queue' });
    const list = queueListOf('Delve queue', pane);
    expect(queueRowsOf(list).map((li) => li.textContent)).toEqual(['1geom.booleans(2.4k)000100%100 percent15%15 percent', '2ui.menu–––––', 'end of queue']);
    // The cut sits above the first row, nothing above it to delve.
    expect(within(list).getByRole('separator', { name: 'drag to set active items' })).toBeInTheDocument();
    expect(within(pane).getAllByRole('button').map((b) => b.textContent)).not.toContain('Lines of code');
    expect(within(list).getByText('geom.booleans').closest('[title]')).toHaveAttribute('title', 'geom.booleans: next defect ≈ $1.20');
    fireEvent.click(within(pane).getByText('geom.booleans'));
    expect(window.location.hash).toBe('#weasel/scour/geom.booleans');
  });

  it('shows the fix queue when the detail bumps its area there, and scrolls to its row', async () => {
    serve(LEDGERS, ['geom.booleans'], [
      { area: 'core.animation', running: false, done: 0, open: 1, batches: 1 },
      { area: 'geom.booleans', running: false, done: 0, open: 5, batches: 1 },
    ]);
    const shown = vi.fn();
    Element.prototype.scrollIntoView = shown;
    window.location.hash = '#weasel/scour/geom.booleans';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const pane = await screen.findByRole('region', { name: 'Scour queue' });
    expect(queueListOf('Delve queue', pane)).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Fix' }));
    expect(queueListOf('Fix queue', pane)).toBeInTheDocument();
    await vi.waitFor(() => expect(shown).toHaveBeenCalled());
    expect(shown.mock.contexts.at(-1)).toHaveAttribute('aria-selected', 'true');
    delete (Element.prototype as Partial<Element>).scrollIntoView;
  });

  it("switches the queue to the fix queue, its live run first by phase and that step's count, then its area's tally in the columns, the rest by open defects", async () => {
    serve(LEDGERS, ['geom.booleans'], [
      { area: 'core.animation', running: true, done: 2, batches: 8, open: null, phase: 'verifying', progress: { done: 208, of: 1812 } },
      { area: 'geom.booleans', running: false, done: 0, open: 5, batches: 1 },
    ]);
    window.location.hash = '#weasel/scour';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const pane = await screen.findByRole('region', { name: 'Scour queue' });
    fireEvent.click(within(pane).getByRole('radio', { name: 'Fix' }));
    const list = queueListOf('Fix queue', pane);
    // Open, questions, fixed but unlanded, closed: core.animation's D2 is open and D1 closed in the registry.
    expect(queueRowsOf(list).map((li) => li.textContent)).toEqual(['▸core.animationverifying 208/1,812101100%100 percent15%15 percent', '1geom.booleans000100%100 percent15%15 percent', 'end of queue']);
    // The cut sits under the live run, nothing above it to run.
    expect(within(list).getByRole('separator', { name: 'drag to set active items' })).toBeInTheDocument();
    expect(within(pane).getByText('2 areas')).toBeInTheDocument();
    fireEvent.click(within(pane).getByText('core.animation'));
    expect(window.location.hash).toBe('#weasel/scour/core.animation');
  });

  it("keeps the key to its stacks' fix colors in its about callout, with no panel for the passes, the fixes or the fix plan", async () => {
    const fix = { batches: [{ n: 1, defects: [{ id: 'D1', size: 'line', recurrent: false }, { id: 'D2', size: 'line', recurrent: false }] }], ask: [], statuses: {} };
    serve([{ ...LEDGERS[0]!, fix }, LEDGERS[1]!]);
    window.location.hash = '#weasel/scour/core.animation';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const detail = await screen.findByRole('region', { name: "core.animation's defects" });
    expect(within(detail).queryByRole('img', { name: /fix groups/ })).toBeNull();
    expect(within(detail).queryByRole('group', { name: 'Passes' })).toBeNull();
    expect(within(detail).queryByRole('group', { name: 'Fixes' })).toBeNull();
    fireEvent.click(within(detail).getByRole('button', { name: 'What the delve chart shows' }));
    const about = await screen.findByRole('dialog', { name: 'What the delve chart shows' });
    expect(within(about).getByText('not fixed')).toBeInTheDocument();
    expect(within(about).queryByText('new, not seen again')).toBeNull();
  });

  it("scrolls to a chart tile's defect when it is clicked, and marks its row", async () => {
    const scrolled: Element[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this); };
    serve();
    window.location.hash = '#weasel/scour/core.animation';
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const detail = await screen.findByRole('region', { name: "core.animation's defects" });
    unfoldAll(detail);
    const tile = detail.querySelector('g[data-tile="3:D1"]')!;
    fireEvent.click(tile);
    const row = within(detail).getByText('A rejected tween still records its pose').closest('tr')!;
    expect(scrolled).toContain(row);
    expect(row.className).toMatch(/picked/);
  });
  it("lights each area a live scour holds on the map in its run's pill: delve, fix, spot or land", () => {
    const live = (does: string, extra = {}) => ({ pid: 1, since: '2026-11-25T00:00:00Z', does, max: 40, log: [], jobs: [{ key: 'b1', step: 'fix', at: null, line: null, progress: null }], ...extra });
    expect([...scourPillsOf([
      { ...LEDGERS[0]!, running: live('delve') },
      { ...LEDGERS[1]!, running: live('fix', { spot: true }) },
      { ...LEDGERS[1]!, id: 'geom.booleans.9c4522d635', running: live('delve') },
    ].map(listedLedgerOf))]).toEqual([['core.animation', 'delve'], ['geom.booleans', 'spot']]);
    expect([...scourPillsOf([listedLedgerOf({ ...LEDGERS[0]!, running: live('fix', { jobs: [], log: ['12:00 gate: running'] }) })])]).toEqual([['core.animation', 'land']]);
  });

  it("names each shown cell's live run by its tracking ledger's, a folded part taking its parent's", () => {
    expect([...byCellOf(new Map([['a', 'fix']]), ['a', 'a.x', 'b'], new Map([['a.x', 'a']]))]).toEqual([['a', 'fix'], ['a.x', 'fix']]);
  });

  it("numbers the map's areas by scour's queue, not the rounds'", () => {
    const areas = (fixture as unknown as { areas: AuditArea[] }).areas;
    const shown = mapAreasFor(areas, [], ['core.debug', 'core.ops'], new Map());
    expect(shown.filter((a) => a.queue !== null).map((a) => [a.id, a.queue])).toEqual([['core.ops', 2], ['core.debug', 1]]);
    expect(mapAreasFor(areas.map((a) => ({ ...a, pinned: true })), [], [], new Map()).some((a) => a.pinned)).toBe(false);
  });

  it('selects every area no pass has read, or those the filter shows', async () => {
    serve([ledger('core.ops', 1, [])]);
    renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
    const button = await screen.findByRole('button', { name: 'Select unscoured' });
    await vi.waitFor(() => expect(button).toHaveProperty('disabled', false));
    fireEvent.click(button);
    expect(await screen.findByRole('region', { name: 'group 5 unscoured areas' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter ledgers by area'), { target: { value: 'ui.' } });
    fireEvent.click(button);
    expect(await screen.findByRole('region', { name: 'group 2 unscoured areas' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter ledgers by area'), { target: { value: 'core.ops' } });
    expect(button).toHaveProperty('disabled', true);
  });

  it('marks an area waiting in the fix queue `queued`, and one whose fix run is live `fixing`', () => {
    const areas = (fixture as unknown as { areas: AuditArea[] }).areas;
    const shown = mapAreasFor(areas, [], [], new Map(), undefined, new Map([['core.debug', 'queued' as const], ['core.ops', 'fixing' as const]]));
    expect(shown.filter((a) => a.fix).map((a) => [a.id, a.fix])).toEqual([['core.ops', 'fixing'], ['core.debug', 'queued']]);
  });

  it("draws a whole parent's parts as their own cells, each with its ledger's figures and live breath", () => {
    const base = (fixture as unknown as { areas: AuditArea[] }).areas[0]!;
    const areas = [{ ...base, id: 'core.animation_1', files: 3 }, { ...base, id: 'core.animation_2', files: 4 }];
    const shownAs = new Map([['core.animation_1', 'core.animation'], ['core.animation_2', 'core.animation']]);
    const shown = mapAreasFor(areas, LEDGERS.map(listedLedgerOf), ['core.animation_2', 'core.animation_1'], new Map([['core.animation', 'review' as const]]), shownAs);
    expect(shown.map((a) => [a.id, a.queue, a.saturation?.unseen, a.status])).toEqual([['core.animation_1', 1, 9.6, 'tonight'], ['core.animation_2', null, 9.6, 'tonight']]);
  });

  it('sizes the map by lines when asked, and by files while no line counts came', () => {
    const base = (fixture as unknown as { areas: AuditArea[] }).areas[0]!;
    const areas = [{ ...base, id: 'a', files: 1 }, { ...base, id: 'b', files: 3 }];
    expect(sizedBy(areas, { a: 3000, b: 1000 }, 'files')).toBe(areas);
    expect(sizedBy(areas, {}, 'lines')).toBe(areas);
    const cells = layoutMap(sizedBy(areas, { a: 3000, b: 1000 }, 'lines'), 400, 200).cells;
    const room = (id: string) => { const c = cells.find((x) => x.id === id)!; return c.width * c.height; };
    expect(room('a')).toBeGreaterThan(2 * room('b'));
  });
});
