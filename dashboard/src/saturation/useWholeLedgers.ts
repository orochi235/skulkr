import { useEffect, useMemo, useState } from 'react';
import { isWhole } from './fixStatus';
import type { ListedLedger, SaturationLedger } from './saturation.types';

/**
 * The ledgers named `ids`, whole: from the listing where it holds them so (a live scour's, or a snapshot's), else asked
 * of `urlOf` again each time `listed` changes, so a picked ledger keeps up with the poll. Null until the first answer
 * for these ids arrives; one the server has no ledger for is left out.
 */
export function useWholeLedgers(urlOf: ((ids: readonly string[]) => string) | null, ids: readonly string[], listed: readonly ListedLedger[]): readonly SaturationLedger[] | null {
  const key = ids.join('\n');
  const [answer, setAnswer] = useState<{ key: string; ledgers: readonly SaturationLedger[] } | null>(null);
  const inListing = useMemo(() => key.split('\n').flatMap((id) => listed.filter((l) => l.id === id)), [key, listed]);
  const allWhole = inListing.length === ids.length && inListing.every(isWhole);
  const fromListing = useMemo(() => inListing.filter(isWhole), [inListing]);
  useEffect(() => {
    if (!urlOf || !key || allWhole) return undefined;
    let live = true;
    void fetch(urlOf(key.split('\n')), { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() as Promise<{ ledgers?: SaturationLedger[] }> : Promise.reject(new Error(String(res.status)))))
      .then((body) => { if (live && Array.isArray(body.ledgers)) setAnswer({ key, ledgers: body.ledgers }); })
      // The poll's own error note says when the server is down; a picked ledger keeps its last answer meanwhile.
      .catch(() => {});
    return () => { live = false; };
  }, [urlOf, key, allWhole, listed]);
  if (allWhole || !urlOf) return fromListing;
  return answer?.key === key ? answer.ledgers : null;
}
