/**
 * Experiment tags (README "Experiments"): `--experiment <name>` on a delve, `scour run`, fix run or guided run, or
 * `skulkr scour experiment` after the fact, marks the area's job as part of an experiment. The tag is a side file beside
 * the ledger, never a field of it, so tagging a live delve cannot race the delve's own ledger writes.
 */
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJson } from './json.mjs';
import { ledgerDirOf, ledgerOf } from './ledger.mjs';

const fileOf = (cfg, area) => join(ledgerDirOf(cfg, area), 'experiment.json');

/** Area `area`'s experiment tag, `{ name, kind, fromPass, at }`, or null. */
export const experimentOf = (cfg, area) => {
  const tag = readJson(fileOf(cfg, area));
  return tag && typeof tag.name === 'string' ? tag : null;
};

/** Tags `area`'s job `kind` (`delve` or `fix`) as part of experiment `name`, from pass `fromPass` of its ledger on. */
export const tagExperiment = (cfg, area, name, { kind, fromPass }) =>
  writeJson(fileOf(cfg, area), { name, kind, fromPass, at: new Date().toISOString() }, 1);

/** Removes `area`'s experiment tag. */
export const clearExperiment = (cfg, area) => rmSync(fileOf(cfg, area), { force: true });

const USAGE = 'usage: skulkr scour experiment <area> <name> [--from-pass N] | <area> --clear';

/**
 * `skulkr scour experiment <area> <name> [--from-pass N]` tags the area's newest pass on (or from pass N, for passes
 * already run), and `<area> --clear` removes the tag; `<area>` alone says what it carries.
 */
export const experimentCommand = (cfg, words, args, say) => {
  const [area, name, ...extra] = words;
  if (!area || extra.length || (args.clear && name)) throw new Error(USAGE);
  const ledger = ledgerOf(cfg, area);
  if (!ledger) throw new Error(`${area} has no scour ledger`);
  if (args.clear) {
    clearExperiment(cfg, area);
    say(`${area}: no experiment`);
    return null;
  }
  if (!name) {
    const tag = experimentOf(cfg, area);
    say(tag ? `${area}: experiment ${tag.name}, from pass ${tag.fromPass}` : `${area}: no experiment`);
    return tag;
  }
  const fromPass = args.fromPass === undefined ? Math.max(1, ledger.occasions.length) : Number(args.fromPass);
  if (!Number.isInteger(fromPass) || fromPass < 1) throw new Error(`--from-pass wants a pass number, not ${args.fromPass}`);
  tagExperiment(cfg, area, name, { kind: 'delve', fromPass });
  say(`${area}: experiment ${name}, from pass ${fromPass}`);
  return experimentOf(cfg, area);
};

/** Tags the areas a `scour fix` or `scour drive` starting a run names, as `--experiment` asks; a delve tags itself. */
export const tagFixRunFor = (cfg, first, rest, args) => {
  if (!args.experiment || (first !== 'fix' && first !== 'drive')) return;
  const opening = first === 'fix' ? !args.queue && !args.land && !args.dry : rest[0] !== 'ls' && rest.length === 1 && !args.take && !args.next && !args.land;
  if (!opening) throw new Error(`--experiment tags a job as it starts; \`scour ${first} ${rest.join(' ')}\` starts none`);
  for (const area of rest) tagExperiment(cfg, area, args.experiment, { kind: 'fix', fromPass: null });
};

/** The subcommands that start no job, so refuse `--experiment`; any other first word is a job's, or an area's delve. */
const NOT_JOBS = ['next', 'cut', 'split', 'carry', 'areas', 'fold', 'ingest', 'import', 'batches', 'arms', 'queue', 'lanes', 'gates', 'bump', 'halt', 'flag', 'rule', 'symptoms', 'land', 'ls', 'report', 'scan', 'rm', 'name', 'rename', 'prune', 'experiment'];

/** Refuses `--experiment` on a subcommand that starts no job, rather than ignoring it. */
export const requireExperimentJob = (first, experiment) => {
  if (experiment !== undefined && NOT_JOBS.includes(first)) throw new Error(`--experiment is for \`scour delve\`, \`run\`, \`fix\` and \`guide\`, not \`scour ${first}\``);
};
