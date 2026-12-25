/**
 * Dev-server Vite plugin serving the dashboard's data: the tenants it reads at `<base>api/tenants`, and for each,
 * the JSON `skulkr map` prints at `<base>api/t/<name>/map` and one area's defects at `<base>api/t/<name>/area?id=<area>`,
 * from `skulkr defects <area>`, the end of an area's newest job log in the running round at `<base>api/t/<name>/tail?id=<area>`
 * and the end of the running round's `night.log` at `<base>api/t/<name>/log` (both read here, not through the CLI, as
 * they are asked for every few seconds), and a POST to `<base>api/t/<name>/pin?id=<area>&on=1|0` runs `skulkr pin|unpin <area>`
 * and answers once the map has been built again, a POST to `<base>api/t/<name>/open?path=<file>&line=<n>` opens a repository
 * file in the editor, at the line where given (`SKULKR_EDITOR`, else VS Code); `<base>api/t/<name>/events` pushes the map as it changes (`feed.ts`). It runs the pipeline's CLI in a child process, since building a map asks the runner
 * for its jobs and may wait seconds on it, and the server must keep answering meanwhile; requests for one tenant's
 * map that arrive while its build runs share it.
 *
 * The tenants are the registry's (`skulkr tenants ls`, `SKULKR_TENANTS` passing through). With none registered, the
 * one project the CLI finds by itself is the only tenant: `SKULKR_CONFIG` and `SKULKR_ROOT` from this server's
 * environment, else `skulkr.config.mjs` in the directory the child runs in.
 */
import { execFile, spawn, type ExecFileException } from 'node:child_process';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Server } from 'node:net';
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import type { ProjectColors } from '../shared/projectColors.ts';
import { AGENTS_PATH, GATES_PATH, QUOTA_PATH, STALE_HEADER, TENANTS_PATH, parseTenantPath } from '../shared/routes.ts';
import { createFeed } from './feed.ts';
import { huedColorsOf } from './hued.ts';
import { createScourFeed } from './scourFeed.ts';
import { createAreaFiles } from './areaFiles.ts';
import { OpenRefusal, createEditorLauncher, createOpenFile } from './openFile.ts';
import { jobTailOf, nightLogTailOf } from './jobTail.ts';
import { listedLedgerOf } from '../src/saturation/fixStatus.ts';
import type { SaturationLedger } from '../src/saturation/saturation.types.ts';
import { nodeBin } from '../../src/nodeBin.mjs';
import { recordDashboardAccount } from '../../src/dashboardAccount.mjs';

/** The levels the tier route takes: a priority (1 highest, 3 the default), `off` or `on` (ignoring an area or taking
 *  that back, keeping its priority), and `normal`, the CLI's word for 3. */
const TIER_LEVELS = ['1', '2', '3', '4', '5', 'off', 'on', 'normal'];

/** The pipeline's CLI, beside the dashboard in its repository. */
export const SKULKR_BIN = fileURLToPath(new URL('../../bin/skulkr.mjs', import.meta.url));

/** Runs the CLI with `args` and answers its stdout. */
export type SkulkrRunner = (args: readonly string[]) => Promise<string>;

export interface SkulkrRunnerOptions {
  readonly bin?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly cwd?: string;
  /** How a child is started; tests swap it. */
  readonly exec?: typeof execFile;
  /** How a file is opened in the editor; tests swap it. */
  readonly launchEditor?: import('./openFile.ts').EditorLauncher;
  /** `false` keeps no map on disk between server runs. */
  readonly cache?: boolean;
  /** The event feed's timings and watcher; tests swap them. */
  readonly feed?: Partial<Pick<import('./feed.ts').FeedOptions, 'watch' | 'debounceMs' | 'gapMs' | 'everyMs'>>;
}

/** Long enough that a loaded machine's build finishes: at 120 s every build was killed under load, so the page kept
 *  the same map for 20 minutes and more (2026-12-06). One build of each kind runs at a time, so a slow one never piles up. */
const MAP_TIMEOUT_MS = 600_000;

/** Why a CLI run that printed nothing to stderr failed: killed at the timeout, by a signal, or its exit code. */
const failureOf = (error: ExecFileException): string =>
  error.killed && error.signal === 'SIGTERM' ? `${error.message} (killed after ${MAP_TIMEOUT_MS / 1000} s)`
    : error.signal ? `${error.message} (killed by ${error.signal})` : `${error.message} (exit ${error.code ?? '?'})`;

/**
 * Lifts macOS's background policy (`PRIO_DARWIN_BG`) off a child the server started. A server started by a launchd agent
 * of `ProcessType` Background runs its children held to the efficiency cores; on a loaded machine a map build then got
 * 0.23 s of CPU in 32 s and hit its timeout, where the same build from a terminal took 13 s (2026-11-25).
 *
 * It does not lift the lower priority (20, not 31) of an agent that sets no `ProcessType`: only the agent's plist can, as
 * emilia's does with Interactive. Windease's listing went from minutes to 14 s by that alone (2026-12-18).
 */
const foreground = (pid: number | undefined) => {
  if (process.platform !== 'darwin' || !pid) return;
  execFile('taskpolicy', ['-B', '-p', String(pid)], () => {});
};

/** A runner for the CLI at `bin`, in `cwd`, with `env`: the server's own unless given. */
export function createSkulkrRunner({ bin = SKULKR_BIN, env = process.env, cwd, exec = execFile }: SkulkrRunnerOptions = {}): SkulkrRunner {
  const dir = cwd ?? env.SKULKR_ROOT ?? process.cwd();
  return (args) => new Promise((done, fail) => {
    // A map takes seconds, and minutes on a machine a round has loaded; past this it is killed, and the page keeps the
    // map before it.
    const child = exec(nodeBin(), [bin, ...args], { cwd: dir, env, maxBuffer: 32 * 1024 * 1024, timeout: MAP_TIMEOUT_MS },
      (error, stdout, stderr) => (error ? fail(new Error(String(stderr).trim() || failureOf(error))) : done(String(stdout))));
    foreground(child?.pid);
  });
}

/** Starts a long-running CLI child with `args`; answers how to stop it. */
export type SkulkrStarter = (args: readonly string[]) => { stop: () => void };

/** Starts `skulkr <args>` as a child that runs until its stdin closes, as `skulkr fetch` does; stopping closes it. */
export function createSkulkrStarter({ bin = SKULKR_BIN, env = process.env, cwd }: SkulkrRunnerOptions = {}): SkulkrStarter {
  const dir = cwd ?? env.SKULKR_ROOT ?? process.cwd();
  return (args) => {
    const child = spawn(nodeBin(), [bin, ...args], { cwd: dir, env, stdio: ['pipe', 'ignore', 'inherit'] });
    child.on('error', () => {});
    foreground(child.pid);
    return {
      stop: () => {
        child.stdin?.end();
        // One stuck in a fleet call ends at that call's timeout; past it, kill it.
        setTimeout(() => { if (child.exitCode === null) child.kill(); }, 20_000).unref();
      },
    };
  };
}

/** Runs the CLI with `args` (`['map']`, or a tenant's map or defects), one run at a time; a call during a run gets that run's answer. */
export function createSharedRun(run: SkulkrRunner = createSkulkrRunner(), args: readonly string[] = ['map']): () => Promise<string> {
  let pending: Promise<string> | null = null;
  return () => {
    pending ??= run(args).finally(() => {
      pending = null;
    });
    return pending;
  };
}

/** How old a kept map may be before a request for it also starts a fresh build. */
export const FRESH_MS = 5_000;

/** Where a tenant's last good map (or `what` else, such as its saturation ledgers) is kept between server runs: one
 *  file per tenant and kind, overwritten. */
export const mapCachePath = (tenant: string, home = homedir(), what = 'map') => join(home, '.cache', 'skulkr', tenant.replace(/[^\w.-]+/g, '-'), `${what}.json`);

/** A kept map, and why the builds since it failed: null once one succeeds. */
export interface KeptAnswer {
  readonly text: string;
  readonly error: string | null;
}

/** A kept map's reader, and `rebuild`, which builds it again after any build already running and answers that build. */
export type KeptMap = (() => Promise<KeptAnswer>) & { readonly rebuild: () => Promise<string>; readonly listen: (fn: (text: string) => void) => void };

/**
 * `build` with its last good answer kept: a request gets the kept map at once, and starts a build in the background
 * when that map is older than `freshMs`; only with nothing kept does a request wait for the build. `file` keeps the
 * map across server restarts. A failed build keeps the last good map, answered with the failure beside it until a
 * build succeeds, and fails a request only when there is none. `listen(fn)` hears each good build's map. With `whole`,
 * a build or kept file it refuses (cut short, say) counts as a failed build and is never kept or served.
 */
export function createKeptMap(build: () => Promise<string>, file: string | null, { freshMs = FRESH_MS, now = Date.now, whole = (_text: string): boolean => true } = {}): KeptMap {
  let kept: { text: string; at: number } | null = null;
  if (file) {
    try {
      const text = readFileSync(file, 'utf8');
      kept = whole(text) ? { text, at: statSync(file).mtimeMs } : null;
    } catch {
      kept = null;
    }
  }
  let error: string | null = null;
  let building: Promise<string> | null = null;
  const listeners: ((text: string) => void)[] = [];
  const refresh = () => {
    building ??= build().then((text) => {
      if (!whole(text)) {
        error = `the build printed ${text.length.toLocaleString()} characters that are not whole JSON`;
        throw new Error(error);
      }
      kept = { text, at: now() };
      error = null;
      for (const fn of listeners) fn(text);
      if (file) {
        try {
          mkdirSync(dirname(file), { recursive: true });
          // Renamed into place, so a server starting meanwhile reads the old copy or the new, never part of one.
          writeFileSync(`${file}.part`, text);
          renameSync(`${file}.part`, file);
        } catch {
          // The kept copy is a convenience; a disk that refuses it costs only a slower first load after a restart.
        }
      }
      return text;
    }, (e: Error) => {
      error = e.message;
      throw e;
    }).finally(() => {
      building = null;
    });
    return building;
  };
  const read = () => {
    if (!kept) return refresh().then((text) => ({ text, error: null }));
    // A failure reaches the requests after it, as `error`.
    if (now() - kept.at > freshMs) refresh().catch(() => {});
    return Promise.resolve({ text: kept.text, error });
  };
  // A build already running may have read the state before the change that asks for this one.
  const rebuild = () => (building ?? Promise.resolve('')).catch(() => '').then(refresh);
  return Object.assign(read, { rebuild, listen: (fn: (text: string) => void) => void listeners.push(fn) });
}

/** Whether `text` parses as JSON: what a kept map, listing or registry must be to be kept. */
export const isWholeJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** One tenant the dashboard reads: its name, and whether the CLI names it with `--tenant` (a registered one). */
export interface DashTenant {
  readonly name: string;
  readonly registered: boolean;
  /** The repository's own, from its `.hued`, where it has one. */
  readonly colors?: ProjectColors;
}

/** The tenants now: the registry's, or the one project the CLI finds by itself when none is registered. */
export async function listTenants(run: SkulkrRunner): Promise<DashTenant[]> {
  const registered = JSON.parse(await run(['tenants', 'ls', '--json'])) as { name: string; config?: string }[];
  const colorsIn = (dir?: string) => { const colors = dir ? huedColorsOf(dir) : null; return colors ? { colors } : {}; };
  if (registered.length) return registered.map((t) => ({ name: t.name, registered: true, ...colorsIn(t.config && dirname(t.config)) }));
  const cfg = JSON.parse(await run(['config'])) as { name: string; root?: string };
  return [{ name: cfg.name, registered: false, ...colorsIn(cfg.root) }];
}

/** What a tenant route asks the CLI: its map (from the fleet listings `skulkr fetch` keeps), one area's defects, to pin
 *  or unpin one, its saturation ledgers, or to bump areas (`area`, one or several in order) in the delve or fix queue, or to set those above the fix, delve or split queue's cut,
 *  or to set its tier to `level`, or to read or set its drains' lanes (`area` the flags); null for a tenant there is none of. */
export function tenantArgs(tenants: readonly DashTenant[], name: string, what: 'map' | 'area' | 'files' | 'pin' | 'unpin' | 'saturation' | 'bump-delve' | 'bump-fix' | 'run' | 'cut' | 'split-cut' | 'triage-cut' | 'tier' | 'rule' | 'lanes' | 'gates' | 'why' | 'categories', area: string | readonly string[] | null, level?: string): string[] | null {
  const t = tenants.find((x) => x.name === name);
  if (!t) return null;
  // Options first, so an area id the CLI would read as a flag is never placed before them.
  const pick = t.registered ? ['--tenant', t.name] : [];
  if (what === 'map') return ['map', ...pick, '--cached-jobs'];
  if (what === 'saturation') return ['saturate', ...pick, 'ls', '--json'];
  if (what === 'files') return ['saturate', ...pick, 'areas', '--json'];
  if (what === 'categories') return ['categorize', ...pick, '--json'];
  // `area` here is the flags setting lanes (`--delves 3`), none to read them.
  if (what === 'lanes') return ['saturate', ...pick, 'lanes', ...[area ?? []].flat(), '--json'];
  if (what === 'gates') return ['saturate', ...pick, 'gates', ...[area ?? []].flat(), '--json'];
  if (what === 'run') return ['saturate', ...pick, 'fix', 'run', ...[area ?? []].flat()];
  // `area` here is the donor, its ledger's commit, the line's time, and the files moved.
  if (what === 'why') return ['saturate', ...pick, 'why', ...[area ?? []].flat()];
  // `area` here is the area, its ids, the ruling, and its `--why` and `--in` flags.
  if (what === 'rule') return ['saturate', ...pick, 'rule', ...[area ?? []].flat()];
  if (what === 'cut') return ['saturate', ...pick, 'delve', 'run', ...[area ?? []].flat()];
  if (what === 'split-cut') return ['saturate', ...pick, 'split', 'run', ...[area ?? []].flat()];
  if (what === 'triage-cut') return ['saturate', ...pick, 'triage', 'run', ...[area ?? []].flat()];
  if (what === 'bump-delve' || what === 'bump-fix') return ['saturate', ...pick, 'bump', ...[area ?? ''].flat(), ...(what === 'bump-fix' ? ['--fix'] : [])];
  const one = typeof area === 'string' ? area : '';
  if (what === 'tier') return ['tier', ...pick, one, level ?? ''];
  return [what === 'area' ? 'defects' : what, ...pick, one];
}

const RULINGS = ['fix', 'dismiss', 'filed', 'fixed'];

/** `skulkr scour rule`'s words for a POST's query: the area, its ids, the ruling, `--why`, and `--in` where given;
 *  refuses a query of the wrong shape, leaving whether the defects exist to the CLI. */
export const ruleArgsOf = (params: URLSearchParams): string[] => {
  const area = params.get('area') ?? '';
  const ids = params.getAll('id');
  const ruling = params.get('ruling') ?? '';
  const why = (params.get('why') ?? '').trim();
  const where = (params.get('in') ?? '').trim();
  if (!area || area.startsWith('-')) throw new Refusal(400, `no area ${JSON.stringify(area)}`);
  if (!ids.length || ids.some((x) => !/^D\d+$/.test(x))) throw new Refusal(400, 'name each defect as D<n>');
  if (!RULINGS.includes(ruling)) throw new Refusal(400, `a ruling is one of ${RULINGS.join(', ')}`);
  if (!why) throw new Refusal(400, 'a ruling needs a reason');
  if ((ruling === 'filed' || ruling === 'fixed') && !where) throw new Refusal(400, `a ${ruling} ruling says where`);
  return [area, ...ids, ruling, '--why', why, ...(where ? ['--in', where] : [])];
};

/** The stop gates' query keys, each its `skulkr scour gates` flag; the gates take on, off or a number, the rest a number. */
const GATE_KEYS = ['unseen', 'new', 'price', 'yield', 'found', 'seen', 'need', 'min', 'per-delve', 'max'];
const SWITCHED = new Set(['unseen', 'new', 'price', 'yield', 'found', 'seen']);

/** The `skulkr gates` flags a POST's query asks for, `unset` the rows to clear; refuses a key there is no gate setting
 *  for, or none. */
export const gatesFlagsOf = (params: URLSearchParams): string[] => {
  const flags = [...params].flatMap(([k, v]) => {
    if (k === 'unset') {
      if (!v.split(',').every((row) => GATE_KEYS.includes(row))) throw new Refusal(400, `unset is a list of ${GATE_KEYS.join(', ')}`);
      return ['--unset', v];
    }
    if (!GATE_KEYS.includes(k)) throw new Refusal(400, `no gate setting ${JSON.stringify(k)}`);
    const ok = (SWITCHED.has(k) && (v === 'on' || v === 'off')) || (k === 'price' ? /^\d+(\.\d+)?x$/.test(v) : /^\d+(\.\d+)?$/.test(v));
    if (!ok) throw new Refusal(400, `${k} is ${SWITCHED.has(k) ? 'on, off or ' : ''}a number${k === 'price' ? ' of times the going rate (4x)' : ''}`);
    return [`--${k}`, v];
  });
  if (flags.length === 0) throw new Refusal(400, `a POST names a gate setting: ${GATE_KEYS.join(', ')}`);
  return flags;
};

/** Each lane setting's query key and the CLI flag that sets it. */
const LANE_FLAGS: Readonly<Record<string, string>> = { delves: '--delves', fixRuns: '--fix-runs', delveRefill: '--delve-refill', fixRefill: '--fix-refill' };

/** The `skulkr scour lanes` flags a POST's query asks for; refuses a key there is no lane setting for, or none. */
export const lanesFlagsOf = (params: URLSearchParams): string[] => {
  const flags = [...params].flatMap(([k, v]) => {
    if (!LANE_FLAGS[k]) throw new Refusal(400, `no lane setting ${JSON.stringify(k)}`);
    if (!/^(\d+|on|off)$/.test(v)) throw new Refusal(400, `${k} is a whole number, on or off`);
    return [LANE_FLAGS[k]!, v];
  });
  if (flags.length === 0) throw new Refusal(400, `a POST names a lane setting: ${Object.keys(LANE_FLAGS).join(', ')}`);
  return flags;
};

const WORD = /^[\w.:/@[\]-]+$/;

/** `skulkr agents`'s words for a request to the agents table's route: none to read it; for a POST, `set <stage>` and
 *  the fields its query names, `sources <harness…>` for delve's `sources`, `account <account>` for the Claude account jobs
 *  on this machine run under, or `unset <stage…>` (the account too, as `account`) for `unset`; `tenant`
 *  puts it in that repository's own rows. Refuses a query of the wrong shape, leaving which stages and harnesses there
 *  are to the CLI. */
export const agentsArgsOf = (params: URLSearchParams | null, tenant: string | null = null): string[] => {
  const agents = tenant === null ? ['agents'] : ['agents', '--tenant', tenant];
  if (!params) return [...agents, '--json'];
  const unset = params.get('unset');
  if (unset !== null) {
    const stages = unset.split(',');
    if (params.size !== 1 || !stages.every((s) => /^[a-zA-Z]+$/.test(s))) throw new Refusal(400, 'unset is a list of stages, set alone');
    return [...agents, 'unset', ...stages, '--json'];
  }
  const account = params.get('account');
  if (account !== null) {
    if (params.size !== 1 || !WORD.test(account) || account.startsWith('-')) throw new Refusal(400, 'account is a Claude account, set alone');
    return [...agents, 'account', account, '--json'];
  }
  const stage = params.get('stage') ?? '';
  if (!/^[a-zA-Z]+$/.test(stage)) throw new Refusal(400, `no stage ${JSON.stringify(stage)}`);
  const extra = [...params.keys()].find((k) => !['stage', 'harness', 'model', 'effort', 'sources'].includes(k));
  if (extra) throw new Refusal(400, `no agents setting ${JSON.stringify(extra)}`);
  const sources = params.get('sources');
  if (sources !== null) {
    if (stage !== 'delve' || params.size !== 2) throw new Refusal(400, 'sources are delve\'s, set alone');
    const list = sources.split(',');
    if (!list.every((s) => /^[a-z][\w-]*$/.test(s))) throw new Refusal(400, 'sources is a list of harness names');
    return [...agents, 'sources', ...list, '--json'];
  }
  const flags = (['harness', 'model', 'effort'] as const).flatMap((k) => {
    const v = params.get(k);
    if (v === null) return [];
    const value = v === '' && k !== 'harness' ? 'none' : v;
    if (!WORD.test(value) || value.startsWith('-')) throw new Refusal(400, `${k} is a word, not ${JSON.stringify(v)}`);
    return [`--${k}`, value];
  });
  if (flags.length === 0) throw new Refusal(400, 'a POST names a harness, model, effort, sources, account, or stages to unset');
  return [...agents, 'set', stage, ...flags, '--json'];
};

/** `skulkr quota`'s words for a request to its route: none to read it; for a POST, the account to resume. */
const quotaArgsOf = (params: URLSearchParams | null): string[] => {
  if (!params) return ['quota', '--json'];
  const label = params.get('resume');
  if (!label || label.startsWith('-') || [...params].length !== 1) throw new Refusal(400, 'a POST names one account to resume');
  return ['quota', 'resume', label, '--json'];
};

/** A request the routes refuse, told to the client as it is. */
class Refusal extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** The part of a CLI failure worth showing a viewer: its `Error:` line, else its first, never the stack. */
export function summaryOf(message: string): string {
  const lines = message.split('\n').map((l) => l.trim()).filter(Boolean);
  return (lines.find((l) => /^\w*Error: /.test(l)) ?? lines[0] ?? 'failed').slice(0, 300);
}

/** The area ids in a map's JSON, read once per map text. */
function createAreaIds(): (text: string) => ReadonlySet<string> {
  let last: { text: string; ids: ReadonlySet<string> } | null = null;
  return (text) => {
    if (last?.text !== text) last = { text, ids: new Set((JSON.parse(text) as { areas: { id: string }[] }).areas.map((a) => a.id)) };
    return last.ids;
  };
}

/** The Scour page's poll from a kept `scour ls --json` listing, its ledgers summed up (`listedLedgerOf`), read once per
 *  listing text: the whole listing ran past 2 MB, most of it idle ledgers' defects and passes. */
export function createSummedListing(): (text: string) => string {
  let last: { text: string; summed: string } | null = null;
  return (text) => {
    if (last?.text !== text) {
      const listing = JSON.parse(text) as { ledgers?: unknown };
      const summed = Array.isArray(listing.ledgers) ? { ...listing, ledgers: (listing.ledgers as SaturationLedger[]).map(listedLedgerOf) } : listing;
      last = { text, summed: JSON.stringify(summed) };
    }
    return last.summed;
  };
}

/** The ledgers named `ids` in a kept listing, whole, in the order asked; an id it holds no ledger for is left out. */
export const ledgersIn = (text: string, ids: readonly string[]): SaturationLedger[] => {
  const { ledgers = [] } = JSON.parse(text) as { ledgers?: SaturationLedger[] };
  return ids.flatMap((id) => ledgers.filter((l) => l.id === id));
};

/** The data routes' handler, with its kept tenants and maps. Each CLI failure is logged here in full, and a viewer sees its summary. */
export function createRoutes(options: SkulkrRunnerOptions, cli: SkulkrRunner = createSkulkrRunner(options), log: (text: string) => void = console.error, start: SkulkrStarter = createSkulkrStarter(options)) {
  const run: SkulkrRunner = (args) => cli(args).catch((e: Error) => {
    log(`skulkr ${args.join(' ')} failed:\n${e.message}`);
    throw e;
  });
  const maps = new Map<string, { kept: KeptMap; ids: (text: string) => ReadonlySet<string>; feed: ReturnType<typeof createFeed> }>();
  const mapOf = (tenant: string, args: readonly string[]) => {
    const key = args.join('\n');
    if (!maps.has(key)) {
      const kept = createKeptMap(createSharedRun(run, args), options.cache === false ? null : mapCachePath(tenant), { whole: isWholeJson });
      // While a page watches, `skulkr fetch` keeps the fleet listings fresh, so no build waits on the fleet.
      let fetching: { stop: () => void } | null = null;
      const onWatched = (on: boolean) => {
        if (on) fetching ??= start(['fetch', ...args.slice(1).filter((a) => a !== '--cached-jobs')]);
        else (fetching?.stop(), fetching = null);
      };
      const feed = createFeed({ current: () => kept().then((a) => a.text), rebuild: kept.rebuild, onWatched, ...options.feed });
      kept.listen(feed.built);
      maps.set(key, { kept, ids: createAreaIds(), feed });
    }
    return maps.get(key)!;
  };
  // The Scour page's ledgers, kept as the map is: `scour ls --json` takes seconds, so a reload answers the last one.
  const saturations = new Map<string, KeptMap>();
  const saturationOf = (tenant: string, args: readonly string[]) => {
    const key = args.join('\n');
    if (!saturations.has(key)) saturations.set(key, createKeptMap(createSharedRun(run, args), options.cache === false ? null : mapCachePath(tenant, undefined, 'saturation'), { whole: isWholeJson }));
    return saturations.get(key)!;
  };
  // The Scour page's push: a change to the scour state builds the listing again and tells the page to ask.
  const scourFeeds = new Map<string, ReturnType<typeof createScourFeed>>();
  const scourFeedOf = (list: readonly DashTenant[], tenant: string) => {
    if (!scourFeeds.has(tenant)) {
      const pick = list.find((t) => t.name === tenant)?.registered ? ['--tenant', tenant] : [];
      const dir = () => run(['config', ...pick]).then((text) => join((JSON.parse(text) as { state: string }).state, 'scour'), () => null);
      scourFeeds.set(tenant, createScourFeed({ dir, rebuild: () => saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild() }));
    }
    return scourFeeds.get(tenant)!;
  };
  const summed = createSummedListing();
  const areaFiles = createAreaFiles(run);
  const whys = new Map<string, Promise<string>>();
  // One per area asked for, so viewers asking for one area at once share its run.
  const areaRuns = new Map<string, () => Promise<string>>();
  const keptTenants = createKeptMap(() => listTenants(run).then((list) => JSON.stringify(list)), null);
  const openFile = createOpenFile(async (tenant) => {
    const list = JSON.parse((await keptTenants()).text) as DashTenant[];
    const pick = list.find((t) => t.name === tenant)?.registered ? ['--tenant', tenant] : [];
    return (JSON.parse(await run(['config', ...pick])) as { root: string }).root;
  }, options.launchEditor ?? createEditorLauncher(options.env ?? process.env));
  const json = (res: ServerResponse, body: Promise<string | KeptAnswer>) => body.then((answer) => {
    const { text, error } = typeof answer === 'string' ? { text: answer, error: null } : answer;
    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    if (error) res.setHeader(STALE_HEADER, encodeURIComponent(summaryOf(error)));
    res.end(text);
  }, (e: Error) => {
    res.statusCode = e instanceof Refusal ? e.status : 500;
    res.setHeader('Content-Type', 'text/plain');
    res.end(e instanceof Refusal ? e.message : summaryOf(e.message));
  });
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const [path, query = ''] = (req.url ?? '').split('?') as [string, string?];
    // The agents table and the accounts' limits are the machine's, not a tenant's: read, or set by a POST.
    const machineArgsOf = path.endsWith(`/${AGENTS_PATH}`) ? agentsArgsOf : path.endsWith(`/${QUOTA_PATH}`) ? quotaArgsOf : null;
    if (machineArgsOf) {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.statusCode = 405;
        res.end('GET or POST only');
        return;
      }
      return void json(res, (async () => (await run(machineArgsOf(req.method === 'POST' ? new URLSearchParams(query) : null))).trim())());
    }
    // The gates table is the machine's too; a change reaches every tenant's listing, whose ledgers carry their stop rule.
    if (path.endsWith(`/${GATES_PATH}`)) {
      if (req.method !== 'GET' && req.method !== 'POST') {
        res.statusCode = 405;
        res.end('GET or POST only');
        return;
      }
      return void json(res, (async () => {
        if (req.method === 'GET') return (await run(['gates', '--json'])).trim();
        const out = (await run(['gates', ...gatesFlagsOf(new URLSearchParams(query)), '--json'])).trim();
        const { text } = await keptTenants();
        const list = JSON.parse(text) as DashTenant[];
        for (const t of list) void saturationOf(t.name, tenantArgs(list, t.name, 'saturation', null)!).rebuild().catch(() => {});
        return out;
      })());
    }
    const route = parseTenantPath(path);
    const listing = path.endsWith(`/${TENANTS_PATH}`);
    if (!route && !listing) return next();
    const method = route?.what === 'pin' || route?.what === 'open' || route?.what === 'bump' || route?.what === 'run' || route?.what === 'rule' || route?.what === 'tier' ? 'POST' : 'GET';
    if (req.method !== method && !((route?.what === 'lanes' || route?.what === 'gates' || route?.what === 'agents') && req.method === 'POST')) {
      res.statusCode = 405;
      res.end(`${method} only`);
      return;
    }
    // The registry is kept like a map, so a tenant added while the server runs shows up within FRESH_MS.
    const listed = keptTenants();
    const namesOf = (text: string) => JSON.stringify((JSON.parse(text) as DashTenant[]).map(({ name, colors }) => ({ name, colors })));
    if (listing) return void json(res, listed.then(({ text, error }) => ({ text: namesOf(text), error })));
    const tenants = listed.then(({ text }) => JSON.parse(text) as DashTenant[]);
    const { tenant, what } = route!;
    if (what === 'scour-events') {
      tenants.then((list) => {
        if (!tenantArgs(list, tenant, 'saturation', null)) throw new Refusal(400, `no tenant ${tenant}`);
        scourFeedOf(list, tenant).subscribe(res, (fn) => req.on('close', fn));
      }).catch((e: Error) => {
        res.statusCode = e instanceof Refusal ? e.status : 500;
        res.end(e instanceof Refusal ? e.message : summaryOf(e.message));
      });
      return;
    }
    if (what === 'events') {
      tenants.then((list) => {
        const mapArgs = tenantArgs(list, tenant, 'map', null);
        if (!mapArgs) throw new Refusal(400, `no tenant ${tenant}`);
        mapOf(tenant, mapArgs).feed.subscribe(res, (fn) => req.on('close', fn));
      }).catch((e: Error) => {
        res.statusCode = e instanceof Refusal ? e.status : 500;
        res.end(e instanceof Refusal ? e.message : summaryOf(e.message));
      });
      return;
    }
    void json(res, tenants.then(async (list) => {
      const mapArgs = tenantArgs(list, tenant, 'map', null);
      if (!mapArgs) throw new Refusal(400, `no tenant ${tenant}; this dashboard reads ${list.map((t) => t.name).join(', ')}`);
      // The repository's own rows over the machine's agents table. One not registered has no `--tenant` to name it, and
      // without that the CLI would answer with, and set, the machine's.
      if (what === 'agents') {
        if (!list.find((t) => t.name === tenant)?.registered) throw new Refusal(404, `${tenant} is not a registered tenant, so it has no agent rows of its own`);
        if (req.method !== 'POST') return (await run(agentsArgsOf(null, tenant))).trim();
        const out = (await run(agentsArgsOf(new URLSearchParams(query), tenant))).trim();
        // Prices follow delve's sources; the rebuild can wait behind another for half a minute.
        void saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild().catch(() => {});
        return out;
      }
      if (what === 'open') {
        const asked = new URLSearchParams(query);
        await openFile(tenant, asked.get('path') ?? '', asked.get('line')).catch((e: Error) => {
          throw e instanceof OpenRefusal ? new Refusal(e.status, e.message) : e;
        });
        return JSON.stringify({ ok: true });
      }
      if (what === 'saturation') {
        const answer = await saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!)();
        return { ...answer, text: summed(answer.text) };
      }
      // Each registry defect's category and triage, for the Dredge page.
      if (what === 'categories') return (await run(tenantArgs(list, tenant, 'categories', null)!)).trim();
      // A picked ledger's defects, passes and fix shelf, which the listing leaves out, from the same kept listing.
      if (what === 'ledger') {
        const ids = new URLSearchParams(query).getAll('id');
        return JSON.stringify({ ledgers: ledgersIn((await saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!)()).text, ids) });
      }
      // Why a split or carry moved what it did, for a line recorded without it: what it answers never changes, so it is
      // kept for as long as the server runs.
      if (what === 'why') {
        const asked = new URLSearchParams(query);
        const words = [asked.get('area') ?? '', asked.get('commit') ?? '', asked.get('when') ?? '', ...asked.getAll('file')];
        const bad = words.find((x) => !x || x.startsWith('-'));
        if (bad !== undefined) throw new Refusal(400, `no such split ${JSON.stringify(bad)}`);
        const key = `${tenant}\n${words.join('\n')}`;
        let answer = whys.get(key);
        if (!answer) {
          answer = run(tenantArgs(list, tenant, 'why', words)!).then((text) => text.trim());
          whys.set(key, answer);
          answer.catch(() => whys.delete(key));
        }
        return answer;
      }
      const map = mapOf(tenant, mapArgs);
      if (what === 'map') return map.kept();
      if (what === 'log') {
        const { runs } = JSON.parse((await map.kept()).text) as { runs: { running?: boolean; nightDir?: string | null }[] };
        const nightDir = runs.findLast((r) => r.running)?.nightDir ?? runs.at(-1)?.nightDir;
        return JSON.stringify(nightDir ? nightLogTailOf(nightDir) : null);
      }
      const params = new URLSearchParams(query);
      const id = params.get('id') ?? '';
      // Any area or subarea scour knows at `main`, so the Scour page's subareas ask here too.
      if (what === 'files') {
        if (!id || id.startsWith('-')) throw new Refusal(400, `no area ${JSON.stringify(id)}`);
        const { head } = JSON.parse((await map.kept()).text) as { head: string };
        const found = await areaFiles(tenantArgs(list, tenant, 'files', null)!, head, id);
        if (!found) throw new Refusal(404, `no area ${JSON.stringify(id)} in ${tenant}`);
        return JSON.stringify(found);
      }
      // A bump names any areas of the partition, ledger or not, first first (a drag sends the queue's new head); the
      // CLI refuses one it does not know.
      if (what === 'bump') {
        const queue = params.get('queue');
        if (queue !== 'delve' && queue !== 'fix') throw new Refusal(400, 'queue is delve or fix');
        const ids = params.getAll('id');
        const bad = ids.length ? ids.find((x) => !x || x.startsWith('-')) : '';
        if (bad !== undefined) throw new Refusal(400, `no area ${JSON.stringify(bad)}`);
        // `keep`: the head's rows a drag carried along, ranked but unmarked.
        const keep = params.getAll('keep').filter((x) => ids.includes(x));
        await run([...tenantArgs(list, tenant, queue === 'fix' ? 'bump-fix' : 'bump-delve', ids)!, ...(keep.length ? ['--keep', keep.join(',')] : []),
          // A drag among the rows below the cut leaves the cut as it is.
          ...(params.get('below') === 'on' ? ['--below'] : [])]);
        // Answered once the bump is written, as a tier is: the rebuild can wait behind another for half a minute, and the
        // page shows the new order meanwhile, then asks again when the scour feed says the listing changed.
        void saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild().catch(() => {});
        // The audit map marks priorities too, and is rebuilt behind the answer the same way.
        void map.kept.rebuild().catch(() => {});
        return JSON.stringify({ ok: true });
      }
      // The areas above the fix, delve, split or triage queue's cut, none to stop taking any; the CLI refuses one it does not know.
      if (what === 'run') {
        const queue = params.get('queue') ?? 'fix';
        if (queue !== 'delve' && queue !== 'fix' && queue !== 'split' && queue !== 'triage') throw new Refusal(400, 'queue is delve, fix, split or triage');
        const ids = params.getAll('id');
        const bad = ids.find((x) => !x || x.startsWith('-'));
        if (bad !== undefined) throw new Refusal(400, `no area ${JSON.stringify(bad)}`);
        await run(tenantArgs(list, tenant, queue === 'delve' ? 'cut' : queue === 'split' ? 'split-cut' : queue === 'triage' ? 'triage-cut' : 'run', ids)!);
        await saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild();
        return JSON.stringify({ ok: true });
      }
      // The drains' lanes, read, or set by a POST naming any of them (`?delves=3&fixRefill=off`); the CLI prints them
      // either way and checks the values.
      if (what === 'lanes') {
        const flags = req.method === 'POST' ? lanesFlagsOf(params) : [];
        return (await run(tenantArgs(list, tenant, 'lanes', flags)!)).trim();
      }
      // The stop gates, read, or set by a POST (`?yield=on&new=0.15`); a change rebuilds the listing, whose ledgers
      // carry their stop rule and tripped gates.
      if (what === 'gates') {
        if (req.method !== 'POST') return (await run(tenantArgs(list, tenant, 'gates', [])!)).trim();
        const out = (await run(tenantArgs(list, tenant, 'gates', gatesFlagsOf(params))!)).trim();
        await saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild();
        return out;
      }
      // A ruling on one area's defects, answered once `scour rule` has committed it; the CLI checks the defects exist.
      if (what === 'rule') {
        await run(tenantArgs(list, tenant, 'rule', ruleArgsOf(params))!);
        // The listing's rebuild waits on any build running and can take half a minute: the page drops the ruled rows itself.
        void saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild().catch(() => {});
        return JSON.stringify({ ok: true });
      }
      // A tier names any area or prefix the partition has; the CLI checks the level.
      if (what === 'tier') {
        const level = params.get('tier');
        if (!level || !TIER_LEVELS.includes(level)) throw new Refusal(400, `tier is one of ${TIER_LEVELS.join(', ')}`);
        if (!id || id.startsWith('-')) throw new Refusal(400, `no area ${JSON.stringify(id)}`);
        await run(tenantArgs(list, tenant, 'tier', id, level)!);
        // Answered once the rule is written: the listing's rebuild waits on any build running and can take half a minute.
        void saturationOf(tenant, tenantArgs(list, tenant, 'saturation', null)!).rebuild().catch(() => {});
        // The audit map marks priorities too, and is rebuilt behind the answer the same way.
        void map.kept.rebuild().catch(() => {});
        return JSON.stringify({ ok: true });
      }
      if (id.startsWith('-') || !map.ids((await map.kept()).text).has(id)) throw new Refusal(400, `no area ${JSON.stringify(id)} in ${tenant}`);
      if (what === 'tail') {
        const { runs } = JSON.parse((await map.kept()).text) as { runs: { running?: boolean; nightDir?: string | null }[] };
        const nightDir = runs.findLast((r) => r.running)?.nightDir;
        return JSON.stringify(nightDir ? await jobTailOf(nightDir, id) : null);
      }
      if (what === 'pin') {
        await run(tenantArgs(list, tenant, params.get('on') === '1' ? 'pin' : 'unpin', id)!);
        await map.kept.rebuild();
        return JSON.stringify({ ok: true });
      }
      const args = tenantArgs(list, tenant, 'area', id)!;
      const key = args.join('\n');
      if (!areaRuns.has(key)) areaRuns.set(key, createSharedRun(run, args));
      return areaRuns.get(key)!();
    }));
  };
}

/** Records the account `server` runs as once it listens on `port`, the dashboard's own, for the drains to follow (README
 *  "The account"). A server on any other port, as a test or another session may start, records nothing. */
export function recordAccountOn(server: Pick<Server, 'on' | 'address'> | null, port: number | undefined, record: () => void = () => recordDashboardAccount()): void {
  if (port === undefined) return;
  server?.on('listening', () => {
    const at = server.address();
    if (!at || typeof at === 'string' || at.port !== port) return;
    try { record(); } catch (e) { console.warn(`skulkr: the dashboard's account is not recorded, so drains keep the last one: ${e instanceof Error ? e.message : e}`); }
  });
}

export function skulkrMapPlugin({ port, ...options }: SkulkrRunnerOptions & { /** The dashboard's own port. */ readonly port?: number } = {}): Plugin {
  let made: ReturnType<typeof createRoutes> | null = null;
  const routes = () => (made ??= createRoutes(options));
  return {
    name: 'skulkr:map',
    // The preview server too: a built page loads its few bundles in a fraction of the time the dev server's
    // unbundled modules take, so a dashboard left open to watch runs as a build.
    configureServer(server) {
      recordAccountOn(server.httpServer as Server | null, port);
      server.middlewares.use(routes());
    },
    configurePreviewServer(server) {
      recordAccountOn(server.httpServer as Server | null, port);
      server.middlewares.use(routes());
    },
  };
}
