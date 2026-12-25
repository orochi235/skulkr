/**
 * Each `skulkr` command's usage, printed by `skulkr <command> --help` (or `-h`) before anything else runs, and the
 * flags it takes, any other refused with that usage. README.md says what each flag does.
 */
import { unknownFlagError, unknownFlagIn } from './cliFlags.mjs';
import { SATURATE_FLAGS, SATURATE_USAGE } from './saturate.mjs';
import { AGENTS_USAGE } from './agentsCommand.mjs';
import { GATES_USAGE, GATE_FLAGS } from './gatesCommand.mjs';
import { QUOTA_USAGE } from './quotaCommand.mjs';

const CONFIG = '[--config <file> | --tenant <name>] [--root <dir>]';

export const USAGE = `usage: skulkr <init|beside|grant|night|partition|map|fetch|defects|registry|q|tier|pin|unpin|scour|trial|service|config|tenants|agents|gates|quota|menu|jams|loc|categorize|causes> ${CONFIG} [--local] …
       skulkr <command> --help`;

const COMMANDS = {
  init: 'usage: skulkr init — write .skulkr/config.mjs, guessed from the repository, and grant its Codex permissions',
  beside: `usage: skulkr beside ${CONFIG} — list each source file beside a folder of its name, and the areas that read the two once the project has a config`,
  grant: `usage: skulkr grant ${CONFIG} — grant the project's Codex permissions in Codex's config, so a session driving skulkr on it never stops to ask`,
  night: `usage: skulkr night ${CONFIG} [--areas K] [--only a,b] [--nodes a,b] [--dry] [--no-merge] [--trial preload] [--anyway] [--sweep] [--scheduled] [--fix-only [a,b]] [--local] [--local-fix] [--resume N] [--cap-usd N] [--budget-review N] [--budget-match N] [--budget-fix N]`,
  partition: `usage: skulkr partition ${CONFIG} [--ref R] [--write] — write .skulkr/partition.json, once it is committed only with --write`,
  map: `usage: skulkr map ${CONFIG} [--out FILE] [--cached-jobs] — print the dashboard's map as JSON`,
  fetch: `usage: skulkr fetch ${CONFIG} [--every S] — keep the fleet listings \`map --cached-jobs\` reads fresh, until stdin closes`,
  defects: `usage: skulkr defects <area> ${CONFIG} — an area's defects as JSON`,
  registry: `usage: skulkr registry ${CONFIG} — write .skulkr/defects/ from the rounds and landed ledgers`,
  q: `usage: skulkr q <sql> [--json] ${CONFIG} — query the record's SQLite index`,
  tier: `usage: skulkr tier [ls | <area or prefix> <1|2|3|4|5|off|on>] ${CONFIG} — an area's priority, 1 highest, 3 the default (pin, normal and low are 1, 3 and 5); off ignores it and on takes that back, each keeping its priority`,
  pin: `usage: skulkr pin <area> ${CONFIG} — pick the area first until it settles`,
  unpin: `usage: skulkr unpin <area> ${CONFIG}`,
  scour: SATURATE_USAGE,
  trial: `usage: skulkr trial ${CONFIG}`,
  service: `usage: skulkr service ${CONFIG} — run the schedule, the dashboard's server, and every registered tenant's rounds`,
  config: `usage: skulkr config ${CONFIG} — print the resolved config as JSON`,
  tenants: 'usage: skulkr tenants ls [--json] | add <config> [--name n] [--read-only] | rm <name>',
  agents: `${AGENTS_USAGE}, with [--tenant <name>] — the agents table, which harness runs each stage on which model and effort, and which Claude account jobs on this machine run under, for every project on this machine; --tenant reads and sets one repository's own rows over it, and unset clears them`,
  gates: `${GATES_USAGE}, with [--tenant <name>] — the gates table, what stops a delve, for every project on this machine; --tenant reads and sets one repository's own rows over it, and --unset clears them`,
  quota: `${QUOTA_USAGE} — each Claude account's 5-hour and weekly limits and what is held near one, and the ChatGPT account's, never held; resume clears a weekly or overage hold, and limit sets the percentages work is held at, 80 where not set`,
  categorize: `usage: skulkr categorize [--dry] [--limit <n>] [--json] ${CONFIG} — names the kind of bug each registry defect is, by a cheap model, for the dashboard's Dredge page`,
  causes: `usage: skulkr causes [<cause>] [--json] | --read [--limit <n>] [--again] [--dry] | --file [--dry] | --done <cause> --in <sha>, with ${CONFIG} — what keeps making the project's defects, over every area: lists the causes that recur, or one's defects; --read puts new defects under a cause by a model, at a cost; --file writes each recurring cause to the project's to-do file; --done records its structural fix, so defects that come back are counted`,
  jams: `usage: skulkr jams [--json] ${CONFIG} — landings deadlocked on each other's locks, and locks held past saturate.jamHoldMin minutes; exits 1 on any`,
  loc: `usage: skulkr loc [--by area|partition|language|file] [--prefix <area>] [--ref <commit>] [--json] ${CONFIG} — the project's lines by area, split into blank, comment and code`,
  menu: 'usage: skulkr menu — the menu bar app\'s status, as JSON',
};
COMMANDS.saturate = COMMANDS.scour;
COMMANDS.sat = COMMANDS.scour;

/** Each command's flags beyond `--config`, `--tenant`, `--root` and `--local`, which every command takes (`unknownFlagIn`). */
const FLAGS = {
  night: {
    flags: ['--dry', '--no-merge', '--sweep', '--anyway', '--scheduled', '--local-fix'],
    values: ['--areas', '--only', '--nodes', '--resume', '--trial', '--cap-usd', '--budget-review', '--budget-match', '--budget-fix'],
    optional: ['--fix-only'],
  },
  partition: { flags: ['--write'], values: ['--ref'] },
  map: { flags: ['--cached-jobs'], values: ['--out'] },
  fetch: { values: ['--every'] },
  q: { flags: ['--json'] },
  categorize: { flags: ['--dry', '--json'], values: ['--limit'] },
  causes: { flags: ['--read', '--again', '--file', '--dry', '--json'], values: ['--limit', '--done', '--in'] },
  jams: { flags: ['--json'] },
  loc: { flags: ['--json'], values: ['--by', '--prefix', '--ref'] },
  scour: SATURATE_FLAGS,
  tenants: { flags: ['--json', '--read-only'], values: ['--name'] },
  agents: { flags: ['--json'], values: ['--harness', '--model', '--effort'] },
  gates: { flags: ['--json'], values: GATE_FLAGS },
  quota: { flags: ['--json'], values: ['--5h', '--week'] },
};
FLAGS.saturate = FLAGS.scour;
FLAGS.sat = FLAGS.scour;

/** Throws, exiting 2 with the command's usage, when `args` (less the options every command takes) hold a flag
 *  `command` does not know. */
export const requireKnownFlags = (command, args) => {
  const flag = unknownFlagIn(args, FLAGS[command] ?? {});
  if (flag) throw unknownFlagError(flag, helpFor(command));
};

/** Whether `args` ask for help rather than a run. */
export const asksHelp = (args) => args.includes('--help') || args.includes('-h');

/** The usage `skulkr <command> --help` prints: the command's own, or the whole CLI's for one it doesn't know. */
export const helpFor = (command) => COMMANDS[command] ?? USAGE;
