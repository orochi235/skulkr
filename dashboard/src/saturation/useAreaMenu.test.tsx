import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { WeaselProvider } from '@weasel-js/core';
import { renderWithIcons } from '@dash/test/icons';
import fixture from '@dash/audits/fixture.map.json';
import { SaturationPage } from './SaturationPage';

const posts: string[] = [];
/** The listing the page reads, and what a POST answers. */
const serve = ({ queue = [] as string[], delveCut = [] as string[], tiers = {}, refuse = '' } = {}) => {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      posts.push(String(url));
      return refuse ? new Response(refuse, { status: 400 }) : new Response('{"ok":true}', { status: 200 });
    }
    if (String(url).endsWith('api/tenants')) return new Response('[{"name":"weasel"}]', { status: 200 });
    if (String(url).endsWith('/map')) return new Response(JSON.stringify(fixture), { status: 200 });
    return new Response(JSON.stringify({ ledgers: [], queue, delveCut, fixQueue: [], tiers }), { status: 200 });
  }));
};
const idsIn = (url: string) => new URL(url, 'http://x').searchParams.getAll('id');

beforeEach(() => { posts.length = 0; window.location.hash = '#weasel/scour'; });
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  window.location.hash = '';
});

const open = async () => {
  renderWithIcons(<WeaselProvider><SaturationPage base="/test/" /></WeaselProvider>);
  const map = await screen.findByRole('img', { name: /Treemap of every audit area/ });
  const queue = await screen.findByRole('region', { name: 'Scour queue' });
  return { map, row: (id: string) => within(queue).getByText(id) };
};
const items = () => [...screen.getByRole('menu').querySelectorAll('[role^="menuitem"]')];
const rows = () => items().map((r) => r.textContent);
const choose = (name: RegExp) => fireEvent.click(items().find((r) => name.test(r.textContent ?? ''))!);

describe("the Scour page's context menu", () => {
  it("gives the map's own actions on its empty space, Select all unscoured first", async () => {
    serve();
    const { map } = await open();
    fireEvent.contextMenu(map);
    expect(rows().map((r) => r!.replace(/⌘A|Ctrl\+A/, ''))).toEqual(['Select all unscoured', 'Select all', 'Clear selection']);
    choose(/Select all unscoured/);
    expect(await screen.findByRole('region', { name: 'group 6 unscoured areas' })).toBeInTheDocument();
  });

  it("gives an area's actions on its row, and picks the area", async () => {
    serve({ queue: ['core.debug', 'core.ops'] });
    const { row } = await open();
    fireEvent.contextMenu(row('core.ops'));
    expect(rows()).toEqual(['core.ops', 'Scour next', 'Fix next', 'Run scours now', 'Priority', 'Ignore']);
    expect(window.location.hash).toBe('#weasel/scour/core.ops');
    choose(/Scour next/);
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toContain('/bump?');
    expect(idsIn(posts[0]!)).toEqual(['core.ops']);
  });

  it('acts on the whole selection from inside it, counting the areas an action takes, and adds them to those set to run', async () => {
    serve({ queue: ['core.debug', 'core.ops'], delveCut: ['core.debug'] });
    const { row } = await open();
    fireEvent.contextMenu(screen.getByRole('img', { name: /Treemap/ }));
    choose(/Select all(⌘A|Ctrl\+A)?$/);
    fireEvent.contextMenu(row('core.ops'));
    expect(rows()).toEqual(['6 areas', 'Scour next2 of 6', 'Fix next', 'Run scours now5 of 6', 'Priority', 'Ignore']);
    choose(/Run scours now/);
    await vi.waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toContain('/run?');
    expect(posts[0]).toContain('queue=delve');
    expect(idsIn(posts[0]!)[0]).toBe('core.debug');
    expect(idsIn(posts[0]!)).toHaveLength(6);
  });

  it('gives each priority its icon, the one the area has a check after it', async () => {
    serve({ queue: ['core.ops'], tiers: { 'core.ops': '1' } });
    const { row } = await open();
    fireEvent.contextMenu(row('core.ops'));
    choose(/Priority/);
    const levels = [...document.querySelectorAll('[role^="menuitem"]')].filter((r) => /^[1-5]/.test(r.textContent ?? ''));
    expect(levels.map((r) => r.textContent)).toEqual(['1, highest✓', '2', '3, the default', '4', '5, lowest']);
    expect(levels.map((r) => r.querySelector('svg')?.innerHTML.match(/--wzl-[\w-]+/)?.[0])).toEqual(
      ['--wzl-swatch-amber', '--wzl-swatch-violet', '--wzl-swatch-blue', '--wzl-swatch-green', '--wzl-gray-400']);
  });

  it('says why at the top of the page where the server refuses', async () => {
    serve({ queue: ['core.ops'], refuse: 'no lane free' });
    const { row } = await open();
    fireEvent.contextMenu(row('core.ops'));
    choose(/Ignore/);
    expect(await screen.findByText('Ignore: no lane free')).toHaveAttribute('role', 'alert');
  });

  it("leaves the browser's own menu where no area is named, and in a field", async () => {
    serve({ queue: ['core.ops'] });
    await open();
    expect(fireEvent.contextMenu(screen.getByRole('heading', { name: 'History' }))).toBe(true);
    expect(fireEvent.contextMenu(screen.getByLabelText('Filter ledgers by area'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
