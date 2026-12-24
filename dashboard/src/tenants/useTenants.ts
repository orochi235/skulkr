import { useEffect, useState } from 'react';
import { after } from '@weasel-js/registry';
import { useViewerPref } from '@dash/audits/viewerPref';
import { hashFor, readHash } from '@dash/hash';
import type { ProjectColors } from '@shared/projectColors';
import { STALE_HEADER } from '@shared/routes';

interface Tenant { readonly name: string; readonly colors?: ProjectColors }

export type TenantsState =
  | { readonly status: 'loading' }
  /** `error`: why the list could not be read again, so a project registered since is missing from it; `colors`: each
   *  repository's own, by its name, for those that name any. */
  | { readonly status: 'ready'; readonly names: readonly string[]; readonly colors?: Readonly<Record<string, ProjectColors>>; readonly error?: string }
  | { readonly status: 'failed'; readonly error: string }
  /** No dev server answers the route: a build, or a server without the plugin. */
  | { readonly status: 'no-server' };

/** How often the list is asked for again, so a tenant registered meanwhile shows up. */
export const TENANTS_POLL_MS = 60_000;

const KEPT = 'skulkr-tenants:';

/** The tenants this viewer last read from `url`, so a reload names its tenant, and draws its kept map, at once. */
function keptTenantsOf(url: string): readonly Tenant[] | null {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEPT + url) ?? 'null');
    return Array.isArray(list) && list.length && list.every((t) => typeof t?.name === 'string') ? list : null;
  } catch {
    return null;
  }
}

function keepTenants(url: string, list: readonly Tenant[]): void {
  try {
    localStorage.setItem(KEPT + url, JSON.stringify(list));
  } catch {
    // Full or refused storage costs only the instant first draw on the next load.
  }
}

const readyFrom = (list: readonly Tenant[], error?: string): TenantsState => {
  const colored = list.flatMap((t) => (t.colors ? [[t.name, t.colors] as const] : []));
  return { status: 'ready', names: list.map((t) => t.name), ...(colored.length ? { colors: Object.fromEntries(colored) } : {}), ...(error ? { error } : {}) };
};

/** The tenants the dashboard's dev server reads, from `url`, asked for again every `everyMs`. It starts from the list
 *  this viewer last read, kept in local storage, and the first answer replaces it. */
export function useTenants({ url, dev, everyMs = TENANTS_POLL_MS }: { url: string; dev: boolean; everyMs?: number }): TenantsState {
  const [state, setState] = useState<TenantsState>(() => {
    if (!dev) return { status: 'no-server' };
    const kept = keptTenantsOf(url);
    return kept ? readyFrom(kept) : { status: 'loading' };
  });
  useEffect(() => {
    if (!dev) return;
    let live = true;
    let stop = () => {};
    const ask = async () => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!live) return;
        // Vite answers a route no plugin serves with its index.html fallback, not a 404.
        if (res.status === 404 || res.headers.get('content-type')?.includes('text/html')) {
          setState((was) => (was.status === 'ready' ? was : { status: 'no-server' }));
          return;
        }
        if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
        const list = (await res.json()) as Tenant[];
        keepTenants(url, list);
        const stale = res.headers.get(STALE_HEADER);
        const error = stale ? decodeURIComponent(stale) : undefined;
        const next = readyFrom(list, error);
        if (live) setState((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
      } catch (e) {
        if (live) setState((was) => (was.status === 'ready' ? { ...was, error: (e as Error).message } : { status: 'failed', error: (e as Error).message }));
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
  }, [url, dev, everyMs]);
  return state;
}

/**
 * Which of `names` the page shows, and how to change it: the one the URL hash names, else the one this viewer chose
 * last, else the first. Choosing one puts it in the hash, in place of any round the map was shown after or area picked, on the same page,
 * and remembers it.
 */
export function useTenantChoice(names: readonly string[]): [string | null, (name: string) => void] {
  const [stored, , keep] = useViewerPref('tenant', '', (s) => s);
  const [hash, setHash] = useState(() => readHash().tenant);
  useEffect(() => {
    const onHash = () => setHash(readHash().tenant);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [picked, setPicked] = useState<string | null>(null);
  const choice = [hash, picked, stored].find((n) => n && names.includes(n)) ?? names[0] ?? null;
  const choose = (name: string) => {
    setPicked(name);
    setHash(name);
    keep(name);
    window.location.hash = hashFor({ tenant: name, round: null, view: readHash().view });
  };
  return [choice, choose];
}
