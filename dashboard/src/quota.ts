import { useSyncExternalStore } from 'react';
import { quotaUrlFor } from './dataSource';

/** One of an account's limits: percent used, and when it resets (ms). */
export interface QuotaWindow { readonly used: number; readonly resetsAt: number }
/** What holds an account's work; `until` null for one only a person ends. */
export interface QuotaHold { readonly kind: 'fiveHour' | 'weekly' | 'overage'; readonly until: number | null }
/** An account as `skulkr quota --json` lists it, null where a figure is unknown; Codex's `GPT` has no limits or holds. */
export interface QuotaAccount {
  readonly label: string;
  readonly node: string;
  readonly at: number | null;
  readonly fiveHour: QuotaWindow | null;
  readonly weekly: QuotaWindow | null;
  readonly overage: boolean | null;
  readonly limits: { readonly fiveHour: number; readonly weekly: number } | null;
  readonly holds: readonly QuotaHold[];
  /** Never held, a person having turned its holds off; absent from an older server. */
  readonly holdsOff?: boolean;
}

const POLL_MS = 30_000;

// One listing for the page, polled while anything on it reads it and it is in view.
let accounts: readonly QuotaAccount[] | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
/** Which request is newest, so a slower, older one's answer is dropped. */
let asked = 0;
const readers = new Set<() => void>();

const ask = async (resume?: string): Promise<void> => {
  const url = quotaUrlFor(import.meta.env.BASE_URL);
  if (!url) return;
  const n = ++asked;
  const res = await fetch(url(resume), { method: resume === undefined ? 'GET' : 'POST', cache: 'no-store' });
  if (!res.ok) throw new Error((await res.text()) || `${res.status}`);
  if (res.headers.get('content-type')?.includes('text/html')) throw new Error("this server does not serve the accounts' limits");
  const listing = (await res.json()) as { accounts?: QuotaAccount[] };
  if (n !== asked || !Array.isArray(listing.accounts)) return;
  accounts = listing.accounts;
  readers.forEach((tell) => tell());
};

/** Asks again, keeping what is shown where that fails. */
const poll = () => { ask().catch(() => {}); };

const follow = () => {
  clearInterval(timer);
  timer = undefined;
  if (!readers.size || document.visibilityState === 'hidden') return;
  poll();
  timer = setInterval(poll, POLL_MS);
};

const subscribe = (tell: () => void) => {
  readers.add(tell);
  if (readers.size === 1) {
    document.addEventListener('visibilitychange', follow);
    follow();
  }
  return () => {
    readers.delete(tell);
    if (readers.size) return;
    document.removeEventListener('visibilitychange', follow);
    follow();
  };
};

/** Every account's limits, asked for every 30 seconds while the page is in view; null until the first answer, and in a snapshot. */
export const useQuota = (): readonly QuotaAccount[] | null => useSyncExternalStore(subscribe, () => accounts);

/** Clears account `label`'s weekly or overage hold (`skulkr quota resume`); every reader gets the new listing. */
export const resumeQuota = (label: string): Promise<void> => ask(label);

/** Forgets the listing, for tests. */
export const resetQuota = () => { accounts = null; asked++; };

/** `ms` as `11:30pm`, led by its weekday where it is not today. */
export const resetTimeOf = (ms: number, now = Date.now()): string => {
  const at = new Date(ms);
  const time = at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
  return at.toDateString() === new Date(now).toDateString() ? time : `${at.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
};

/** The hold to name for an account: one only a person ends, before one that ends by itself. */
export const holdOf = (a: Pick<QuotaAccount, 'holds'>): QuotaHold | null => a.holds.find((h) => h.until === null) ?? a.holds[0] ?? null;
