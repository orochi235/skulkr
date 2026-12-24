import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_GATES, GATES, GATE_ROWS } from '../../../src/stops.mjs';
import { GatesTab } from './GatesTab';
import { PrefsButton } from './PrefsButton';
import { BUILT_IN_GATES } from './useGatesTable';

type Table = Record<string, unknown>;

/** A dev server over one machine table and each repository's own rows, answering as `skulkr gates --json` does. */
function serve(machine: Table = {}, own: Record<string, Table> = { weasel: {}, blits: {} }) {
  const posts: string[] = [];
  const cells = (row: string, v: unknown) => (GATES.includes(row) ? (v as object) : { at: v });
  const listing = (tenant: string | null) => {
    const all: Table = { ...DEFAULT_GATES, ...machine };
    const stored = tenant ? own[tenant]! : machine;
    const table = { ...all, ...stored };
    return {
      rows: GATE_ROWS.map((row) => ({ row, stored: row in stored, ...cells(row, table[row]), ...(tenant ? { machine: cells(row, all[row]) } : {}) })),
      ...(tenant ? { tenant } : { tenants: Object.entries(own).map(([name, rows]) => ({ name, rows: Object.keys(rows) })) }),
    };
  };
  vi.stubGlobal('fetch', vi.fn(async (at: string, init?: RequestInit) => {
    const url = new URL(at, 'http://dash');
    if (!url.pathname.endsWith('/gates')) return new Response('[]');
    const tenant = /\/t\/([^/]+)\/gates$/.exec(url.pathname)?.[1] ?? null;
    if (init?.method === 'POST') {
      posts.push(`${tenant ?? 'all'}${decodeURIComponent(url.search)}`);
      const to = tenant ? own[tenant]! : machine;
      for (const [k, v] of url.searchParams) {
        if (k === 'price' && v === '9x') return new Response('at least one stays on', { status: 500 });
        if (k === 'unset') for (const row of v.split(',')) delete to[row === 'per-delve' ? 'perDelve' : row];
        else if (v === 'on' || v === 'off') to[k] = { ...({ ...DEFAULT_GATES, ...machine, ...to }[k] as object), on: v === 'on' };
        else to[k] = GATES.includes(k) ? { ...({ ...DEFAULT_GATES, ...machine, ...to }[k] as object), at: k === 'price' ? { times: parseFloat(v) } : Number(v) } : Number(v);
      }
    }
    return new Response(JSON.stringify(listing(tenant)));
  }));
  return { posts, machine, own };
}

const row = (label: string) => screen.getByRole('group', { name: label });
const toggle = (label: string) => within(row(label)).getByRole('switch');
const value = (label: string) => within(row(label)).getByRole('textbox') as HTMLInputElement;
const type = (label: string, text: string) => {
  fireEvent.focus(value(label));
  fireEvent.change(value(label), { target: { value: text } });
  fireEvent.blur(value(label));
};
const openRepo = async (name = 'weasel') => {
  fireEvent.click(await screen.findByRole('radio', { name }));
  await waitFor(() => expect(row('Spot fix pause')).toHaveAttribute('data-scope', name));
};

describe('the Stop gates tab', () => {
  beforeEach(() => { localStorage.clear(); window.location.hash = ''; });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("draws a snapshot's rows as the ones built in", () => {
    expect(Object.fromEntries(BUILT_IN_GATES.map((r) => [r.row, r.on === undefined ? r.at : { on: r.on, at: r.at }]))).toEqual(DEFAULT_GATES);
  });

  it("opens on all repos, saying who differs, and a repository's name there switches to it", async () => {
    serve({}, { weasel: { seen: { on: false, at: 5 } }, blits: {} });
    render(<GatesTab />);
    await screen.findByRole('group', { name: 'Spot fix pause' });
    expect(toggle('Spot fix pause')).toBeChecked();
    expect(row('Spot fix pause')).toHaveTextContent('weasel differs');
    fireEvent.click(within(row('Spot fix pause')).getByRole('button', { name: 'weasel' }));
    await waitFor(() => expect(toggle('Spot fix pause')).not.toBeChecked());
    expect(row('Spot fix pause')).toHaveTextContent('all: on, 5');
    expect(row('Price')).toHaveAttribute('data-inherited', 'true');
  });

  it("overrides an inherited row on edit, in that repository alone, and undoes it", async () => {
    const { posts, machine, own } = serve();
    render(<GatesTab />);
    await openRepo();
    fireEvent.click(toggle('Spot fix pause'));
    await waitFor(() => expect(row('Spot fix pause')).toHaveAttribute('data-own', 'true'));
    expect([machine, own.blits]).toEqual([{}, {}]);
    fireEvent.click(within(row('Spot fix pause')).getByRole('button', { name: 'Spot fix pause: follow all repos again' }));
    await waitFor(() => expect(row('Spot fix pause')).toHaveAttribute('data-own', 'false'));
    expect(posts).toEqual(['weasel?seen=off', 'weasel?unset=seen']);
  });

  it('sends a percent as a share, the price as a multiple, and a count as it is', async () => {
    const { posts } = serve();
    render(<GatesTab />);
    await screen.findByRole('group', { name: 'Price' });
    expect(value('Next new').value).toBe('20');
    type('Next new', '15');
    await waitFor(() => expect(posts).toHaveLength(1));
    type('Price', '3');
    await waitFor(() => expect(posts).toHaveLength(2));
    type('Passes every delve runs', '4');
    await waitFor(() => expect(posts).toEqual(['all?new=0.15', 'all?price=3x', 'all?per-delve=4']));
  });

  it("shows a refusal in the server's words", async () => {
    serve();
    render(<GatesTab />);
    await screen.findByRole('group', { name: 'Price' });
    type('Price', '9');
    expect(await screen.findByRole('alert')).toHaveTextContent('all repos: at least one stays on');
  });

  it("clears the machine's rows on Reset all, and no repository's", async () => {
    const { posts, machine, own } = serve({ need: 2 }, { weasel: { max: 9 }, blits: {} });
    render(<PrefsButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefs' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Reset all' }));
    await waitFor(() => expect(posts).toEqual(['all?unset=unseen,new,price,yield,found,seen,need,min,per-delve,max']));
    expect([machine, own.weasel]).toEqual([{}, { max: 9 }]);
  });
});
