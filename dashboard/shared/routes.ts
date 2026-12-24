/** Where the dashboard's dev server serves the tenants it reads, under the app's base path: `[{ name }]`. */
export const TENANTS_PATH = 'api/tenants';

/** Where it serves the agents table, this machine's for every tenant (`skulkr agents --json`), read by GET and set by a
 *  POST: `?stage=<stage>&harness=…&model=…&effort=…`, any of the three (`none` a model's or effort's own default), or
 *  `?stage=delve&sources=claude,codex` for delve's sources, or `?unset=fix,review` to clear rows. */
export const AGENTS_PATH = 'api/agents';

/** Where it serves each Claude account's limits and holds, this machine's for every tenant (`skulkr quota --json`), read by
 *  GET; a POST `?resume=<account>` clears that account's weekly or overage hold and answers the new listing. */
export const QUOTA_PATH = 'api/quota';

/** Where it serves tenant `name`'s own rows over that table (`skulkr agents --tenant`), read and set the same way. */
export const tenantAgentsPath = (name: string): string => `api/t/${encodeURIComponent(name)}/agents`;

/** Where it serves tenant `name`'s audit map. */
export const tenantMapPath = (name: string): string => `api/t/${encodeURIComponent(name)}/map`;

/** Where it serves one area's defects in tenant `name`, every round's: `<path>?id=<area>`. */
export const tenantAreaPath = (name: string): string => `api/t/${encodeURIComponent(name)}/area`;

/** Where it serves one area's source files at `main` in tenant `name`: `<path>?id=<area>`, answering `{ files }`; a
 *  partition area cut into scour subareas answers its parts' files together. */
export const tenantFilesPath = (name: string): string => `api/t/${encodeURIComponent(name)}/files`;

/** Where a POST opens one file of tenant `name`'s repository in the editor on the server's machine: `<path>?path=<file>`, `&line=<n>` to open it there. */
export const tenantOpenPath = (name: string): string => `api/t/${encodeURIComponent(name)}/open`;

/** Where a POST pins (`?id=<area>&on=1`) or unpins (`on=0`) an area in tenant `name`. */
export const tenantPinPath = (name: string): string => `api/t/${encodeURIComponent(name)}/pin`;

/** Where a POST bumps an area to the head of the delve queue (`?id=<area>&queue=delve`) or the fix queue (`queue=fix`) in tenant `name`. */
export const tenantBumpPath = (name: string): string => `api/t/${encodeURIComponent(name)}/bump`;

/** Where a POST sets the areas above the fix queue's cut (`?id=<area>&id=…&queue=fix`, none for no area; `skulkr scour
 *  fix run`) or the delve queue's (`queue=delve`, `skulkr scour delve run`) in tenant `name`, starting its drain if none runs. */
export const tenantRunPath = (name: string): string => `api/t/${encodeURIComponent(name)}/run`;

/** Where a POST rules on scour defects (`?area=<a>&id=D1[&id=…]&ruling=fix|dismiss|filed|fixed&why=<text>[&in=<where>]`,
 *  `skulkr scour rule`) in tenant `name`. */
export const tenantRulePath = (name: string): string => `api/t/${encodeURIComponent(name)}/rule`;

/** Where a POST sets an area's tier (`?id=<area>&tier=pin|normal|low|off`, `skulkr tier`) in tenant `name`. */
export const tenantTierPath = (name: string): string => `api/t/${encodeURIComponent(name)}/tier`;

/** Where tenant `name`'s drains' lanes are read (GET) and set (POST `?delves=3&fixRuns=2&delveRefill=on&fixRefill=off`,
 *  any of them; `skulkr scour lanes`). */
export const tenantLanesPath = (name: string): string => `api/t/${encodeURIComponent(name)}/lanes`;

/** Where it serves the gates table, this machine's for every tenant (`skulkr gates --json`), read by GET and set by a POST
 *  of `?yield=on&new=0.15&need=2`, any of them, or `?unset=yield,need`. */
export const GATES_PATH = 'api/gates';

/** Where it serves tenant `name`'s own rows over that table (`skulkr scour gates`), read and set the same way. */
export const tenantGatesPath = (name: string): string => `api/t/${encodeURIComponent(name)}/gates`;

/** Where it serves the end of an area's newest job log in its running round: `<path>?id=<area>`. */
export const tenantTailPath = (name: string): string => `api/t/${encodeURIComponent(name)}/tail`;

/** Where it serves the end of the running round's `night.log`. */
export const tenantLogPath = (name: string): string => `api/t/${encodeURIComponent(name)}/log`;

/** Where it pushes tenant `name`'s map, and the areas a running round touches, as server-sent events. */
export const tenantEventsPath = (name: string): string => `api/t/${encodeURIComponent(name)}/events`;

/** Where it pushes `changed` once tenant `name`'s scour listing changes, as server-sent events (`scourFeed.ts`). */
export const tenantScourEventsPath = (name: string): string => `api/t/${encodeURIComponent(name)}/scour-events`;

/** Where it serves tenant `name`'s saturation ledgers (`skulkr scour ls --json`), each summed up without its defects,
 *  passes and fix shelf unless a live scour holds it. */
export const tenantSaturationPath = (name: string): string => `api/t/${encodeURIComponent(name)}/saturation`;

/** Where it serves ledgers of tenant `name` whole, defects, passes and fix shelf included: `<path>?id=<ledger>&id=…`,
 *  answering `{ ledgers }`. */
export const tenantLedgerPath = (name: string): string => `api/t/${encodeURIComponent(name)}/ledger`;

/** Where it serves tenant `name`'s defect categories (`skulkr categorize --json`): the taxonomy and, by registry id,
 *  each defect's category and triage. */
export const tenantCategoriesPath = (name: string): string => `api/t/${encodeURIComponent(name)}/categories`;

/** Where it serves why a split or carry of tenant `name` moved what it did, for a History line recorded without it:
 *  `<path>?area=<donor>&commit=<its ledger's>&when=<the line's time>&file=…`, answering `MoveWhy`. */
export const tenantWhyPath = (name: string): string => `api/t/${encodeURIComponent(name)}/why`;

/** The header a map answer carries, URI-encoded, when the builds since that map failed: why the last one did. */
export const STALE_HEADER = 'X-Skulkr-Build-Error';

/** What a tenant route serves. */
export type TenantRoute = 'map' | 'area' | 'files' | 'open' | 'pin' | 'bump' | 'run' | 'rule' | 'tier' | 'lanes' | 'gates' | 'agents' | 'tail' | 'log' | 'events' | 'scour-events' | 'saturation' | 'ledger' | 'why' | 'categories';

/** A tenant route's parts: `{ tenant, what }` for `…/api/t/<name>/<map|area|files|open|pin|bump|run|rule|tier|lanes|gates|agents|tail|log|events|scour-events|saturation|ledger|why|categories>`, else null. */
export function parseTenantPath(path: string): { readonly tenant: string; readonly what: TenantRoute } | null {
  const m = /\/api\/t\/([^/]+)\/(map|area|files|open|pin|bump|run|rule|tier|lanes|gates|agents|tail|log|events|scour-events|saturation|ledger|why|categories)$/.exec(path);
  return m ? { tenant: decodeURIComponent(m[1]!), what: m[2] as TenantRoute } : null;
}
