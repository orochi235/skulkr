/** Records the account the dashboard's server runs as, which drains follow where the agents table sets none (README "The account"). */
import { configDir, dashboardAccountPath } from './account.mjs';
import { writeJson } from './json.mjs';

/** Records this process's account as the dashboard's. */
export const recordDashboardAccount = (env = process.env) => writeJson(dashboardAccountPath(env), { account: configDir(env) });
