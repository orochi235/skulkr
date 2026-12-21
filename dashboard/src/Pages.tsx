import { AuditsPage } from '@dash/audits/AuditsPage';
import { SaturationPage } from '@dash/saturation/SaturationPage';
import { DredgePage } from '@dash/dredge/DredgePage';
import { QuestionsPage } from '@dash/questions/QuestionsPage';
import { usePageView } from '@dash/pageView';

/** The page the URL hash names. */
export function Pages() {
  const view = usePageView();
  return view === 'saturation' ? <SaturationPage /> : view === 'dredge' ? <DredgePage /> : view === 'questions' ? <QuestionsPage /> : <AuditsPage />;
}
