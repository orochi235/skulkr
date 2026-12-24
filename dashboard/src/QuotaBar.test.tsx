import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QuotaBar } from './QuotaBar';
import { Shell } from './Shell';
import { resetQuota, resetTimeOf, type QuotaAccount } from './quota';
import { HeldLine } from './saturation/HeldLine';
import s from './QuotaBar.module.css';

const RESETS = new Date(2026, 11, 24, 23, 30).getTime();
const account = (over: Partial<QuotaAccount> = {}): QuotaAccount => ({
  label: 'PW', node: 'local', at: 1, fiveHour: { used: 31.9, resetsAt: RESETS }, weekly: { used: 4, resetsAt: RESETS }, overage: false,
  limits: { fiveHour: 80, weekly: 80 }, holds: [], ...over,
});
const answer = (accounts: unknown) => new Response(JSON.stringify({ accounts }), { headers: { 'content-type': 'application/json' } });
let fetched: ReturnType<typeof vi.fn>;
const serve = (...accounts: QuotaAccount[]) => fetched.mockImplementation(async () => answer(accounts));
beforeEach(() => {
  resetQuota();
  fetched = vi.fn();
  vi.stubGlobal('fetch', fetched);
});
afterEach(() => vi.unstubAllGlobals());

const item = (name: RegExp) => screen.findByRole('button', { name });

describe('QuotaBar', () => {
  it('shows both percentages, rounded down', async () => {
    serve(account());
    render(<QuotaBar />);
    expect(await item(/^PW/)).toHaveTextContent('PW [31% | 4%]');
  });

  it('leaves out a missing window with its separator, and an account with neither', async () => {
    serve(account({ label: 'MSB', fiveHour: null, weekly: { used: 39, resetsAt: RESETS } }), account({ label: 'GPT', fiveHour: null, weekly: null }));
    render(<QuotaBar />);
    expect((await item(/^MSB/)).textContent).toBe('MSB [39%]');
    expect(screen.queryByRole('button', { name: /^GPT/ })).toBeNull();
  });

  it('draws nothing where no account has a reading', async () => {
    serve(account({ fiveHour: null, weekly: null }));
    const { container } = render(<QuotaBar />);
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it.each([[49.9, s.ok], [50, s.high], [75, s.higher], [90, s.full]])('colors a weekly %s%% by its level', async (used, level) => {
    serve(account({ weekly: { used, resetsAt: RESETS } }));
    render(<QuotaBar />);
    await item(/^PW/);
    expect(screen.getByText(`${Math.floor(used)}%`)).toHaveClass(level!);
  });

  it.each([[69, s.dim], [70, s.high], [90, s.full]])('colors a 5-hour %s%% by its level', async (used, level) => {
    serve(account({ fiveHour: { used, resetsAt: RESETS } }));
    render(<QuotaBar />);
    await item(/^PW/);
    expect(screen.getByText(`${used}%`)).toHaveClass(level!);
  });

  it('marks a held account, even one with no reading left', async () => {
    serve(account({ holds: [{ kind: 'fiveHour', until: RESETS }] }), account({ label: 'MSB', fiveHour: null, weekly: null, holds: [{ kind: 'overage', until: null }] }), account({ label: 'ALT' }));
    render(<QuotaBar />);
    expect(await item(/^PW.*held/)).toBeInTheDocument();
    expect(await item(/^MSB.*held/)).toBeInTheDocument();
    expect((await item(/^ALT/)).textContent).not.toMatch(/held/);
  });

  it('opens the full rows, and Resume clears a hold and shows the answer', async () => {
    serve(account({ holds: [{ kind: 'weekly', until: null }], weekly: { used: 85, resetsAt: RESETS } }), account({ label: 'MSB', holds: [{ kind: 'fiveHour', until: RESETS }] }));
    render(<QuotaBar />);
    fireEvent.click(await item(/^PW/));
    const panel = await screen.findByRole('dialog', { name: 'Account limits' });
    expect(panel).toHaveTextContent('85%');
    expect(panel).toHaveTextContent(resetTimeOf(RESETS));
    // A 5-hour hold ends by itself, so it has no button.
    const resume = within(panel).getAllByRole('button', { name: /^Resume/ });
    expect(resume).toHaveLength(1);
    serve(account({ weekly: { used: 85, resetsAt: RESETS } }));
    fireEvent.click(resume[0]!);
    await waitFor(() => expect(within(panel).queryByRole('button', { name: /^Resume/ })).toBeNull());
    expect(fetched).toHaveBeenCalledWith('/api/quota?resume=PW', expect.objectContaining({ method: 'POST' }));
  });

  it('says why a Resume failed', async () => {
    serve(account({ holds: [{ kind: 'weekly', until: null }] }));
    render(<QuotaBar />);
    fireEvent.click(await item(/^PW/));
    fetched.mockImplementation(async () => new Response('no account PW', { status: 500 }));
    fireEvent.click(await screen.findByRole('button', { name: /^Resume/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('no account PW');
  });

  it('leaves the header as it was when the fetch fails or answers a page', async () => {
    fetched.mockRejectedValueOnce(new Error('down'));
    const { unmount } = render(<Shell title="weasel" nav="pages">body</Shell>);
    await waitFor(() => expect(fetched).toHaveBeenCalled());
    expect(screen.getByRole('banner')).toHaveTextContent(/^weaselpages/);
    expect(screen.queryByRole('group', { name: 'Account limits' })).toBeNull();
    unmount();
    resetQuota();
    fetched.mockImplementation(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } }));
    render(<QuotaBar />);
    await waitFor(() => expect(fetched).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('group', { name: 'Account limits' })).toBeNull();
  });

  it('asks once for every reader on the page, and not while the page is hidden', async () => {
    serve(account());
    const hidden = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    render(<><QuotaBar /><HeldLine run={{ does: 'delve', account: 'PW' }} /></>);
    expect(fetched).not.toHaveBeenCalled();
    hidden.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await item(/^PW/);
    expect(fetched).toHaveBeenCalledTimes(1);
    hidden.mockRestore();
  });
});

describe('HeldLine', () => {
  const held = account({ holds: [{ kind: 'fiveHour', until: RESETS }] });

  it('says which limit a held run waits on, and until when', async () => {
    serve(held);
    render(<HeldLine run={{ does: 'delve', account: 'PW' }} />);
    expect(await screen.findByText(`held: PW 5-hour limit, resumes ${resetTimeOf(RESETS)}`)).toBeInTheDocument();
  });

  it('takes a Claude run with no badge as CLAUDE, and names a hold only a person ends first', async () => {
    serve(account({ label: 'CLAUDE', holds: [{ kind: 'fiveHour', until: RESETS }, { kind: 'overage', until: null }] }));
    render(<HeldLine run={{ does: 'fix', account: null }} />);
    expect(await screen.findByText('held: CLAUDE in usage overage, until resumed')).toBeInTheDocument();
  });

  it('says nothing for another account, a guided run, a landing, or a holder that runs no model', async () => {
    serve(held, account({ label: 'CLAUDE', holds: [{ kind: 'weekly', until: null }] }));
    render(<><QuotaBar /><HeldLine run={{ does: 'delve', account: 'MSB' }} /><HeldLine run={{ does: 'fix', account: 'PW', guided: true }} />
      <HeldLine run={{ does: 'fix', account: 'PW', landing: 'gating' as never }} /><HeldLine run={{ does: 'split', account: null }} /></>);
    await item(/^PW/);
    expect(screen.queryByText(/^held:/)).toBeNull();
  });
});
