import { SNAPSHOT } from './dataSource';

/** The dashboard's pages: the audit map, the saturation ledgers, and Dredge, the defect corpus by category. */
export type PageView = 'audits' | 'saturation' | 'dredge';

/**
 * The page's URL hash: the tenant shown, the page, the round the map shows it after where that is a past one
 * (`#weasel@41/audits`), and on the saturation page the area picked (`#weasel/scour/core.animation`). The Scour page
 * is the default: a hash naming no page shows it, unless it names a round (`#weasel@41`, the old audits link). The
 * A snapshot holds the audit map alone, so every hash shows that page there. The
 * Dredge page names its areas comma-joined (`#weasel/dredge/core.animation,core.store`).
 */
export interface HashState {
  readonly tenant: string;
  readonly round: number | null;
  readonly view?: PageView;
  readonly area?: string | null;
}

const decode = (part: string): string => {
  try {
    return decodeURIComponent(part);
  } catch {
    return '';
  }
};

/** What `hash` (the page's own by default) names. */
export function readHash(hash: string = window.location.hash): Required<HashState> {
  const [head = '', page, ...rest] = hash.replace(/^#/, '').split('/');
  const [name = '', at] = head.split('@');
  const tenant = decode(name);
  const round = Number(at);
  const hasRound = at !== undefined && at !== '' && Number.isInteger(round) && round >= 0;
  // `scour` names the page; `saturation`, its first name, is still read.
  const view: PageView = SNAPSHOT || page === 'audits' || (page === undefined && hasRound) ? 'audits' : page === 'dredge' ? 'dredge' : 'saturation';
  const area = (page === 'scour' || page === 'saturation' || page === 'dredge') && rest.length ? decode(rest.join('/')) || null : null;
  return { tenant, round: hasRound ? round : null, view, area };
}

/** The hash naming `state`. */
export const hashFor = ({ tenant, round, view = 'saturation', area = null }: HashState): string => {
  const head = `#${encodeURIComponent(tenant)}${round === null ? '' : `@${round}`}`;
  if (view === 'audits') return `${head}/audits`;
  if (view === 'dredge') return `${head}/dredge${area ? `/${encodeURIComponent(area)}` : ''}`;
  return `${head}/scour${area ? `/${encodeURIComponent(area)}` : ''}`;
};
