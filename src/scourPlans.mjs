/**
 * Delve plans (docs/scour.md "Planned delves"): the areas a live `scour run` over named areas has still to delve, kept
 * in `<state>/scour/plans/<pid>.json` while it runs, so the Scour page's queue can show them first.
 */
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { heldAlive, leaseAt } from './lease.mjs';
import { scourStateDirOf } from './scourPaths.mjs';

const plansDirOf = (cfg) => join(scourStateDirOf(cfg), 'plans');
const planFileOf = (cfg, pid = process.pid) => join(plansDirOf(cfg), `${pid}.json`);

/** Every plan file's record, live or not, oldest first. */
const plansIn = (cfg) => {
  const dir = plansDirOf(cfg);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)).map((f) => ({ file: join(dir, f), plan: leaseAt(join(dir, f)) }))
    .filter((p) => p.plan && Array.isArray(p.plan.areas)).sort((a, b) => String(a.plan.at).localeCompare(String(b.plan.at)));
};

/** Records `areas` as this process's plan, through a rename so a reader never sees half of it, and deletes the plans
 *  of processes that died without dropping theirs, which keeps the directory to one file per live run. */
export const writePlan = (cfg, areas, at) => {
  mkdirSync(plansDirOf(cfg), { recursive: true });
  for (const { file, plan } of plansIn(cfg)) if (plan.pid !== process.pid && !heldAlive(plan)) rmSync(file, { force: true });
  const tmp = `${planFileOf(cfg)}.tmp`;
  writeFileSync(tmp, `${JSON.stringify({ pid: process.pid, at, areas })}\n`);
  renameSync(tmp, planFileOf(cfg));
};

/** Deletes this process's plan. */
export const dropPlan = (cfg) => rmSync(planFileOf(cfg), { force: true });

/** The areas live plans have still to delve, the oldest plan's first, each once. */
export const plannedIn = (cfg) => [...new Set(plansIn(cfg).filter((p) => heldAlive(p.plan)).flatMap((p) => p.plan.areas))];
