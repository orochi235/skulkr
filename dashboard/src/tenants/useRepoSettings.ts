import { useLayoutEffect } from 'react';
import { setProjectColors } from '@dash/audits/projectRamp';
import { bindRepo } from '@dash/audits/repoStorage';
import type { TenantsState } from './useTenants';

/** Draws the page in `tenant`'s own map settings and its project ramp, before it paints. */
export function useRepoSettings(tenants: TenantsState, tenant: string | null): void {
  const colors = (tenants.status === 'ready' && tenant !== null && tenants.colors?.[tenant]) || null;
  useLayoutEffect(() => bindRepo(tenant), [tenant]);
  useLayoutEffect(() => setProjectColors(colors), [colors]);
}
