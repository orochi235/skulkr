import { useEffect, useState } from 'react';

export type AreaFilesState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly files: readonly string[]; readonly lines: Readonly<Record<string, number>> }
  | { readonly status: 'failed'; readonly error: string };

/** Answers already read, by url: an area's files change only as `main` moves, and a hover asks often. */
const read = new Map<string, Listed>();

type Listed = { readonly files: readonly string[]; readonly lines: Readonly<Record<string, number>> };
const NO_LINES: Readonly<Record<string, number>> = {};

/** The files `url` lists, asked for once while `url` is set; null `url` asks nothing. */
export function useAreaFiles(url: string | null): AreaFilesState {
  const [state, setState] = useState<{ url: string; value: AreaFilesState } | null>(null);
  useEffect(() => {
    if (!url || read.has(url)) return undefined;
    let live = true;
    fetch(url, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error((await res.text()).slice(0, 200) || String(res.status));
        const { files, lines } = (await res.json()) as { files?: unknown; lines?: unknown };
        if (!Array.isArray(files)) throw new Error('the server answered something other than a list of files');
        return { files: files as string[], lines: lines && typeof lines === 'object' ? lines as Record<string, number> : NO_LINES };
      })
      .then((listed) => {
        if (read.size >= 200) read.delete(read.keys().next().value!);
        read.set(url, listed);
        if (live) setState({ url, value: { status: 'ready', ...listed } });
      }, (e: Error) => live && setState({ url, value: { status: 'failed', error: e.message } }));
    return () => { live = false; };
  }, [url]);
  if (!url) return { status: 'loading' };
  const kept = read.get(url);
  if (kept) return { status: 'ready', ...kept };
  return state?.url === url ? state.value : { status: 'loading' };
}

/** The directory every path shares, with its trailing slash; empty when they share none. */
export function commonDirOf(paths: readonly string[]): string {
  if (paths.length === 0) return '';
  const dirs = paths.map((p) => p.split('/').slice(0, -1));
  const first = dirs[0]!;
  let n = 0;
  while (n < first.length && dirs.every((d) => d[n] === first[n])) n += 1;
  return n ? `${first.slice(0, n).join('/')}/` : '';
}
