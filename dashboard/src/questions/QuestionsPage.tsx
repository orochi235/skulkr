import { Shell } from '@dash/Shell';
import { AppTitle } from '@dash/AppTitle';
import { saturationUrl, tenantsUrl } from '@dash/dataSource';
import { PageSwitch } from '@dash/pageView';
import { TenantTitle } from '@dash/tenants/TenantTitle';
import { useTenantChoice, useTenants } from '@dash/tenants/useTenants';
import { titleFor } from '@dash/title';
import { useSaturation } from '@dash/saturation/useSaturation';

/** Questions: every scour defect waiting on a person, for the tenant shown, to read and rule on, or send to triage. */
export function QuestionsPage({ base = import.meta.env.BASE_URL, dev = true }: { base?: string; dev?: boolean } = {}) {
  const tenants = useTenants({ url: tenantsUrl(base), dev });
  const names = tenants.status === 'ready' ? tenants.names : [];
  const [tenant, choose] = useTenantChoice(names);
  const state = useSaturation(tenant === null ? null : saturationUrl(base, tenant));
  const heading = tenant !== null ? <TenantTitle names={names} current={tenant} error={tenants.status === 'ready' ? tenants.error : undefined} onChoose={choose} /> : <AppTitle />;
  return (
    <Shell title={titleFor(tenant)} heading={heading} nav={dev ? <PageSwitch tenant={tenant} current="questions" /> : null}>
      <p>{state.status === 'ready' ? `${state.questions.length} questions` : 'Reading the questions…'}</p>
    </Shell>
  );
}
