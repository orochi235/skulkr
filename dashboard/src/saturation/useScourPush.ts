import { useEffect } from 'react';

/** Calls `onChanged` each time the dev server pushes that `url`'s scour listing changed (`server/scourFeed.ts`), so the
 *  page asks at once rather than at its next poll. Nothing for a null `url` or a browser with no EventSource. */
export function useScourPush(url: string | null, onChanged: () => void): void {
  useEffect(() => {
    if (!url || typeof EventSource === 'undefined') return undefined;
    const source = new EventSource(url);
    source.addEventListener('changed', onChanged);
    return () => source.close();
  }, [url, onChanged]);
}
