/**
 * A tenant's scour state pushed to every Scour page watching it, at `<base>api/t/<name>/scour-events` as server-sent
 * events: `changed`, sent after a rebuild of the `scour ls --json` listing whose text changed, so the page asks for it
 * at once. While anyone watches, `<state>/scour/` is watched for what moves a queue or a job: its top-level files (the
 * queues, cuts, bumps and drains), each area's `lock`, the lease a live scour or fix run holds, and each area's
 * `ledger.json`, where a delve's pass lands, so its chart shows the pass as the build after it ends rather than a poll later.
 */
import { watch as fsWatch } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { sep } from 'node:path';

/** How long after a change the rebuild waits for more, so a cut and the queue it edits cost one rebuild. */
export const SCOUR_DEBOUNCE_MS = 300;
/** How often an idle stream gets a comment, so no proxy or browser drops it. */
const KEEPALIVE_MS = 25_000;

export interface ScourFeedOptions {
  /** The tenant's `<state>/scour` directory, or null when it cannot be read. */
  readonly dir: () => Promise<string | null>;
  /** Builds the listing again and answers it. */
  readonly rebuild: () => Promise<string>;
  /** Calls `onChange` with each changed path under `dir`, relative to it. */
  readonly watch?: (dir: string, onChange: (file: string) => void) => { close(): void };
  readonly debounceMs?: number;
}

/** Whether a change at `file`, relative to the scour directory, can move a queue, a job or a ledger. */
export const movesScour = (file: string): boolean => {
  const parts = file.split(sep);
  return (parts.length === 1 && parts[0]!.endsWith('.json')) || (parts.length === 2 && (parts[1] === 'lock' || parts[1] === 'ledger.json'));
};

const fsEvents: NonNullable<ScourFeedOptions['watch']> = (dir, onChange) => {
  try {
    const w = fsWatch(dir, { recursive: true }, (_, file) => { if (file) onChange(String(file)); });
    w.on('error', () => {});
    return w;
  } catch {
    return { close: () => {} };
  }
};

/** One tenant's scour feed: `subscribe(res, onClose)` streams to `res` until it closes. */
export function createScourFeed({ dir, rebuild, watch = fsEvents, debounceMs = SCOUR_DEBOUNCE_MS }: ScourFeedOptions) {
  const clients = new Set<ServerResponse>();
  let watcher: { close(): void } | null = null;
  let keepalive: ReturnType<typeof setInterval> | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let building = false;
  let again = false;
  let last: string | null = null;
  let generation = 0;

  const send = (event: string, data: string) => {
    for (const res of clients) res.write(`event: ${event}\ndata: ${data}\n\n`);
  };
  const build = () => {
    timer = null;
    if (!clients.size) return;
    if (building) {
      again = true;
      return;
    }
    building = true;
    rebuild().then((text) => {
      if (text !== last) send('changed', new Date().toISOString());
      last = text;
    }, () => {}).finally(() => {
      building = false;
      if (again) {
        again = false;
        schedule();
      }
    });
  };
  const schedule = () => {
    if (!clients.size) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(build, debounceMs);
  };
  const start = () => {
    const was = generation;
    void dir().then((d) => {
      if (!d || was !== generation || !clients.size) return;
      watcher = watch(d, (file) => { if (movesScour(file)) schedule(); });
    }, () => {});
    keepalive = setInterval(() => { for (const res of clients) res.write(': keepalive\n\n'); }, KEEPALIVE_MS);
  };
  const stop = () => {
    generation += 1;
    watcher?.close();
    watcher = null;
    if (keepalive) clearInterval(keepalive);
    if (timer) clearTimeout(timer);
    keepalive = timer = null;
    last = null;
  };
  const subscribe = (res: ServerResponse, onClose: (fn: () => void) => void) => {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(': connected\n\n');
    clients.add(res);
    if (clients.size === 1) start();
    onClose(() => {
      clients.delete(res);
      if (!clients.size) stop();
    });
  };
  return { subscribe };
}
