/** The refusal of a flag a command does not know: its usage after the flag, exiting 2 (CLAUDE.md, "A CLI we write"). */
export const unknownFlagError = (flag, usage) => Object.assign(new Error(`unknown flag ${flag}\n${usage}`), { exitCode: 2 });

/**
 * The first word of `args` that looks like a flag (`--x`) and is not one of `known`'s: `flags` stand alone, `values`
 * take the word after them, and `optional` take it unless it is a flag itself. Null when every flag is known.
 */
/** @param {readonly string[]} args @param {{ flags?: readonly string[], values?: readonly string[], optional?: readonly string[] }} known */
export const unknownFlagIn = (args, { flags = [], values = [], optional = [] }) => {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (!a.startsWith('--')) continue;
    if (values.includes(a)) i++;
    else if (optional.includes(a)) {
      if (args[i + 1] !== undefined && !args[i + 1].startsWith('--')) i++;
    } else if (!flags.includes(a)) return a;
  }
  return null;
};
