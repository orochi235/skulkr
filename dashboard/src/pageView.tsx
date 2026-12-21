import { useEffect, useState } from 'react';
import { SegmentedBar } from '@weasel-js/ui/components/Segmented';
import { useDashPref } from './audits/dashPrefs';
import { hashFor, readHash, type PageView } from './hash';

/** The dashboard's pages, in the order the switch shows them: the one list every page's switch reads. */
export const PAGES = [{ value: 'saturation', label: 'Scour' }, { value: 'questions', label: 'Questions' }, { value: 'dredge', label: 'Dredge' }, { value: 'audits', label: 'Audits' }] as const satisfies readonly { value: PageView; label: string }[];

/** The page the URL hash names, following it as it changes. */
export function usePageView(): PageView {
  const [view, setView] = useState(() => readHash().view);
  useEffect(() => {
    const onHash = () => setView(readHash().view);
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return view;
}

/** The pages the switch offers: the Audits page only where the viewer's prefs show it (`audits.show`, off by default)
 *  or it is the page shown. */
export const pagesShown = (showAudits: boolean, current: PageView) => PAGES.filter((p) => p.value !== 'audits' || showAudits || current === 'audits');

/** The header's switch between the pages, for tenant `tenant`: each choice is a new history entry, so Back returns. */
export function PageSwitch({ tenant, current }: { tenant: string | null; current: PageView }) {
  const [showAudits] = useDashPref('audits.show');
  const go = (view: PageView | null) => {
    if (!view || view === current) return;
    window.location.hash = hashFor({ tenant: tenant ?? readHash().tenant, round: null, view });
  };
  return <SegmentedBar aria-label="Page" size="sm" items={pagesShown(showAudits, current)} value={current} onChange={go} />;
}
