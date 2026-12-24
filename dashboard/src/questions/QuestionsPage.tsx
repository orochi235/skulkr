import { useCallback, useMemo, useState } from 'react';
import { Shell } from '@dash/Shell';
import { AppTitle } from '@dash/AppTitle';
import { AreaFilesUrl } from '@dash/areaFiles/areaFilesContext';
import { areaFilesUrlsFor, ruleUrlFor, runUrlFor, saturationUrl, tenantsUrl } from '@dash/dataSource';
import { hashFor, readHash } from '@dash/hash';
import { PageSwitch } from '@dash/pageView';
import { TenantTitle } from '@dash/tenants/TenantTitle';
import { useRepoSettings } from '@dash/tenants/useRepoSettings';
import { useTenantChoice, useTenants } from '@dash/tenants/useTenants';
import { titleFor } from '@dash/title';
import { AreaTiersProvider } from '@dash/saturation/areaTiers';
import { priorityOf } from '@dash/saturation/priority';
import { useSaturation } from '@dash/saturation/useSaturation';
import { QuestionsPanel, type QuestionSelection } from './QuestionsPanel';
import s from './QuestionsPage.module.css';

/** The question the hash picks, as a selection. */
const hashSelection = (): QuestionSelection | null => {
  const { area, question } = readHash();
  return area && question ? { area, ids: [question] } : null;
};

/**
 * Questions: every scour defect waiting on a person, for the tenant shown, to read and rule on, or send to triage. A thin
 * host for `QuestionsPanel`: the hash holds the question picked (`#weasel/questions/core.store/D14`), each move
 * replacing it, so Back leaves the page rather than stepping through the questions.
 */
export function QuestionsPage({ base = import.meta.env.BASE_URL, dev = true }: { base?: string; dev?: boolean } = {}) {
  const tenants = useTenants({ url: tenantsUrl(base), dev });
  const names = tenants.status === 'ready' ? tenants.names : [];
  const [tenant, choose] = useTenantChoice(names);
  useRepoSettings(tenants, tenant);
  const state = useSaturation(tenant === null ? null : saturationUrl(base, tenant));
  const [selection, setSelection] = useState<QuestionSelection | null>(hashSelection);
  const onSelect = useCallback((next: QuestionSelection | null) => {
    setSelection(next);
    if (tenant !== null) window.history.replaceState(null, '', hashFor({ tenant, round: null, view: 'questions', area: next?.area ?? null, question: next?.ids[0] ?? null }));
  }, [tenant]);
  const filesUrlOf = useMemo(() => (tenant === null ? null : areaFilesUrlsFor(base, tenant)), [base, tenant]);
  const ruleUrl = tenant === null ? null : ruleUrlFor(base, tenant);
  const runUrl = tenant === null ? null : runUrlFor(base, tenant);
  const tiers = state.status === 'ready' ? state.tiers : null;
  const priority = useCallback((area: string) => priorityOf(tiers?.[area]), [tiers]);
  const fixQueue = useMemo(() => (state.status === 'ready' ? state.fixQueue.map((r) => r.area) : []), [state]);

  const heading = tenant !== null ? <TenantTitle names={names} current={tenant} error={tenants.status === 'ready' ? tenants.error : undefined} onChoose={choose} /> : <AppTitle />;
  const header = state.status === 'ready' && state.questions.length > 0 ? <span className={s.count}>{state.questions.length.toLocaleString()} waiting on you</span> : null;
  return (
    <Shell title={titleFor(tenant)} heading={heading} nav={dev ? <PageSwitch tenant={tenant} current="questions" /> : null} header={header}>
      <AreaFilesUrl.Provider value={filesUrlOf}>
        <AreaTiersProvider value={tiers}>
        <div className={s.page}>
          {state.status === 'ready'
            ? <QuestionsPanel
                questions={state.questions} triageQueue={state.triageQueue} fixQueue={fixQueue} priorityOf={priority}
                ruleUrl={ruleUrl} triageUrl={runUrl ? (ids) => runUrl(ids, 'triage') : null} selection={selection} onSelect={onSelect}
              />
            : <p className={s.note}>{state.status === 'failed' ? `Couldn't read the questions: ${state.error}` : 'Reading the questions…'}</p>}
        </div>
        </AreaTiersProvider>
      </AreaFilesUrl.Provider>
    </Shell>
  );
}
