import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { DEFAULT_ROWS, TABLE_STAGES } from '../../../src/agentTable.mjs';
import { AgentsTab } from './AgentsTab';
import { PrefsButton } from './PrefsButton';
import { TYPED_MS } from './useAgentsTable';

type Row = { harness: string; model: string | null; effort: string | null } | { sources: { harness: string; model: string | null; effort: string | null }[] };
type Table = Record<string, Row>;

/** A dev server over one machine table and each repository's own rows, answering as `skulkr agents --json` does. */
function serve(machine: Table = {}, own: Record<string, Table> = { weasel: {}, blits: {} }) {
  const posts: string[] = [];
  const base = (): Table => ({ ...(DEFAULT_ROWS as unknown as Table), ...machine });
  const listing = (tenant: string | null) => {
    const stored = tenant ? own[tenant]! : machine;
    const table = tenant ? { ...base(), ...stored } : base();
    return {
      rows: TABLE_STAGES.map((stage) => ({ stage, stored: stage in stored, ...table[stage], ...(tenant ? { machine: base()[stage] } : {}) })),
      ...(tenant ? { tenant } : { tenants: Object.entries(own).map(([name, rows]) => ({ name, stages: Object.keys(rows) })) }),
    };
  };
  vi.stubGlobal('fetch', vi.fn(async (at: string, init?: RequestInit) => {
    const url = new URL(at, 'http://dash');
    const tenant = /\/t\/([^/]+)\/agents$/.exec(url.pathname)?.[1] ?? null;
    if (!url.pathname.endsWith('/agents')) return new Response('[]');
    if (init?.method === 'POST') {
      posts.push(`${tenant ?? 'all'}${url.search}`);
      const q = url.searchParams;
      const to = tenant ? own[tenant]! : machine;
      const stage = q.get('stage')!;
      if (q.get('model') === 'nope') return new Response("codex needs `codex.prices['nope']`", { status: 500 });
      if (q.has('unset')) for (const s of q.get('unset')!.split(',')) delete to[s];
      else if (q.has('sources')) to[stage] = { sources: q.get('sources')!.split(',').map((harness) => ({ harness, model: harness === 'codex' ? 'gpt-6.2-sol' : 'opus', effort: null })) };
      else if (q.get('harness') === 'codex') to[stage] = { harness: 'codex', model: 'gpt-6.2-sol', effort: null };
      else to[stage] = { ...(({ ...base(), ...to })[stage] as object), ...Object.fromEntries(['model', 'effort'].filter((k) => q.has(k)).map((k) => [k, q.get(k) || null])) } as Row;
    }
    return new Response(JSON.stringify(listing(tenant)));
  }));
  return { posts, machine, own };
}

const row = (stage: string) => screen.getByRole('group', { name: stage });
const model = (stage: string) => within(row(stage)).getByRole('textbox') as HTMLInputElement;
const ready = () => screen.findByRole('group', { name: 'Fix' });
const pickIn = async (stage: string, name: RegExp, option: string) => {
  fireEvent.click(within(row(stage)).getByRole('button', { name }));
  fireEvent.click(await screen.findByRole('option', { name: option }));
};
const openRepo = async (name = 'weasel') => {
  fireEvent.click(await screen.findByRole('radio', { name }));
  await waitFor(() => expect(row('Fix')).toHaveAttribute('data-scope', name));
};

describe('the Agents tab', () => {
  beforeEach(() => { localStorage.clear(); window.location.hash = ''; });
  afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("opens on all repos, saying who differs, and a repository's name there switches to it", async () => {
    serve({}, { weasel: { fix: { harness: 'claude', model: 'haiku', effort: null } }, blits: {} });
    render(<AgentsTab />);
    await ready();
    expect(screen.getByRole('radio', { name: 'All repos' })).toBeChecked();
    expect(model('Fix').value).toBe('opus');
    expect(row('Fix')).toHaveTextContent('weasel differs');
    expect(row('Review')).not.toHaveTextContent('differs');
    fireEvent.click(within(row('Fix')).getByRole('button', { name: 'weasel' }));
    await waitFor(() => expect(row('Fix')).toHaveAttribute('data-scope', 'weasel'));
    expect(model('Fix').value).toBe('haiku');
  });

  it("marks a repository's own rows with the machine's beside them, and undoes one", async () => {
    const { posts } = serve({}, { weasel: { fix: { harness: 'claude', model: 'haiku', effort: null } }, blits: {} });
    render(<AgentsTab />);
    await openRepo();
    expect(row('Fix')).toHaveAttribute('data-own', 'true');
    expect(row('Fix')).toHaveTextContent('all: Claude opus medium');
    expect(row('Review')).toHaveAttribute('data-own', 'false');
    expect(within(row('Review')).queryByRole('button', { name: /follow all repos/ })).toBeNull();
    fireEvent.click(within(row('Fix')).getByRole('button', { name: 'Fix: follow all repos again' }));
    await waitFor(() => expect(row('Fix')).toHaveAttribute('data-own', 'false'));
    expect(model('Fix').value).toBe('opus');
    expect(posts).toEqual(['weasel?unset=fix']);
  });

  it('overrides an inherited row on edit, in the repository alone', async () => {
    const { posts, machine } = serve();
    render(<AgentsTab />);
    await openRepo();
    await pickIn('Review', /harness/i, 'Codex');
    await waitFor(() => expect(row('Review')).toHaveAttribute('data-own', 'true'));
    await waitFor(() => expect(model('Review').value).toBe('gpt-6.2-sol'));
    expect(posts).toEqual(['weasel?stage=review&harness=codex']);
    expect(machine).toEqual({});
  });

  it("sets delve's sources, each with its own model", async () => {
    const { posts } = serve();
    render(<AgentsTab />);
    await ready();
    await pickIn('Delve', /sources/i, 'Claude, then Codex');
    await waitFor(() => expect(within(row('Delve')).getAllByRole('textbox')).toHaveLength(2));
    expect(within(row('Delve')).getByRole('textbox', { name: 'Delve Claude model' })).toHaveValue('opus');
    expect(posts).toEqual(['all?stage=delve&sources=claude%2Ccodex']);
  });

  it('sends a typed model once typing stops, to the scope it was typed in', async () => {
    const { posts, own, machine } = serve();
    render(<AgentsTab />);
    await openRepo();
    vi.useFakeTimers();
    fireEvent.change(model('Fix'), { target: { value: 'son' } });
    fireEvent.change(model('Fix'), { target: { value: 'sonnet' } });
    expect(model('Fix').value).toBe('sonnet');
    fireEvent.click(screen.getByRole('radio', { name: 'All repos' }));
    expect(posts).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(TYPED_MS));
    expect(posts).toEqual(['weasel?stage=fix&model=sonnet']);
    expect(own.weasel!.fix).toMatchObject({ model: 'sonnet' });
    expect(machine).toEqual({});
    expect(row('Fix')).toHaveAttribute('data-scope', 'all');
    expect(model('Fix').value).toBe('opus');
  });

  it('shows a model typed for all repos in the repository switched to before it was sent', async () => {
    serve();
    render(<AgentsTab />);
    await ready();
    vi.useFakeTimers();
    fireEvent.change(model('Fix'), { target: { value: 'sonnet' } });
    fireEvent.click(screen.getByRole('radio', { name: 'weasel' }));
    await act(() => vi.advanceTimersByTimeAsync(TYPED_MS * 2));
    expect(row('Fix')).toHaveAttribute('data-scope', 'weasel');
    expect(model('Fix').value).toBe('sonnet');
  });

  it("keeps a failed read's error to the scope it was of", async () => {
    serve();
    const answer = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn(async (at: string, init?: RequestInit) => (at.includes('/t/weasel/') ? new Response('its config will not load', { status: 500 }) : answer(at, init))));
    render(<AgentsTab />);
    await ready();
    fireEvent.click(screen.getByRole('radio', { name: 'weasel' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('weasel: its config will not load');
    fireEvent.click(screen.getByRole('radio', { name: 'All repos' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('drops a typed model its row was undone after', async () => {
    const { posts } = serve({}, { weasel: { fix: { harness: 'claude', model: 'haiku', effort: null } } });
    render(<AgentsTab />);
    await openRepo();
    vi.useFakeTimers();
    fireEvent.change(model('Fix'), { target: { value: 'sonnet' } });
    fireEvent.click(within(row('Fix')).getByRole('button', { name: /follow all repos/ }));
    await act(() => vi.advanceTimersByTimeAsync(TYPED_MS * 2));
    expect(posts).toEqual(['weasel?unset=fix']);
    expect(model('Fix').value).toBe('opus');
  });

  it("shows the server's words for a refusal, and the table as it still is", async () => {
    serve();
    render(<AgentsTab />);
    await openRepo();
    vi.useFakeTimers();
    fireEvent.change(model('Fix'), { target: { value: 'nope' } });
    await act(() => vi.advanceTimersByTimeAsync(TYPED_MS));
    expect(screen.getByRole('alert')).toHaveTextContent("weasel: codex needs `codex.prices['nope']`");
    expect(model('Fix').value).toBe('opus');
    expect(row('Fix')).toHaveAttribute('data-own', 'false');
  });

  it("resets the machine's table with Reset all, leaving a repository's rows", async () => {
    const { posts, own, machine } = serve({ fix: { harness: 'claude', model: 'sonnet', effort: null } }, { weasel: { fix: { harness: 'claude', model: 'haiku', effort: null } } });
    render(<PrefsButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Prefs' }));
    fireEvent.click(await screen.findByText('Agents'));
    await ready();
    expect(model('Fix').value).toBe('sonnet');
    fireEvent.click(screen.getByRole('button', { name: 'Reset all' }));
    await waitFor(() => expect(model('Fix').value).toBe('opus'));
    expect(posts).toEqual([`all?unset=${TABLE_STAGES.join('%2C')}`]);
    expect(machine).toEqual({});
    expect(own.weasel!.fix).toMatchObject({ model: 'haiku' });
  });
});
