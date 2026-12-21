/**
 * The queues' grammar (docs/scour.md "Queues"): `skulkr scour <delve|fix|split|triage> <run|add|drop|ls|drain> [areas…]`
 * (and `scour delve new`), the
 * verb also taken first (`scour run delve a`). Each reads as the form its queue's handler takes; the forms that came
 * before it (`scour cut`, `scour queue …`, `scour split cut`, `run --cut`, `fix --queue`, `split --queue`) still work.
 */

export const QUEUE_KINDS = ['delve', 'fix', 'split', 'triage'];
export const QUEUE_VERBS = ['run', 'add', 'drop', 'ls', 'drain', 'new'];

/** Where `argv`'s words sit, skipping each flag and the value of one in `valueFlags`. */
const wordsAt = (argv, valueFlags) => {
  const at = [];
  for (let i = 0; i < argv.length; i++) {
    if (valueFlags.includes(argv[i])) i++;
    else if (!argv[i].startsWith('--')) at.push(i);
  }
  return at;
};

/** The handler's words for `verb` on queue `kind`, with `ids` after them, and the flags it needs. */
const handlerFor = (kind, verb, ids) => {
  const none = ids.length === 0;
  if (verb === 'new') {
    if (kind !== 'delve') throw new Error(`only the delve queue takes \`new\`: \`scour delve new\` delves every area with no ledger yet`);
    if (!none) throw new Error('scour delve new takes no areas: it takes every area with no ledger yet');
    return { words: ['new'], flags: [] };
  }
  if ((verb === 'ls' || verb === 'drain') && !none) throw new Error(`scour ${kind} ${verb} takes no areas`);
  if (kind === 'triage') {
    if (verb === 'add' || verb === 'drop') throw new Error('the triage queue holds every area with something to triage: `scour triage run <area>…` sets those above its cut');
    return { words: ['triage', verb], flags: [] };
  }
  if (kind === 'fix') return verb === 'drain' ? { words: ['fix'], flags: ['--queue'] } : { words: ['queue', verb], flags: [] };
  if (verb === 'add' || verb === 'drop') {
    throw new Error(kind === 'delve'
      ? `every area is on the delve queue: \`scour delve run <area>…\` sets those above its cut, \`scour bump\` moves one up`
      : `the split queue is the delved parents over their target size: \`scour split run <parent>…\` sets those above its cut`);
  }
  const lead = kind === 'delve' ? [] : ['split'];
  if (verb === 'drain') return { words: kind === 'delve' ? ['run'] : ['split'], flags: [kind === 'delve' ? '--cut' : '--queue'] };
  if (verb === 'ls') return { words: kind === 'delve' ? ['cut'] : ['split', 'ls'], flags: [] };
  return { words: [...lead, 'cut'], flags: none ? ['--clear'] : [] };
};

/** `argv` with a queue command in the queues' grammar, either order, rewritten as its handler takes it; any other
 *  `argv` as it was. `valueFlags` are the flags that take the word after them. */
export const queueArgvOf = (argv, valueFlags) => {
  const at = wordsAt(argv, valueFlags);
  if (at.length < 2) return argv;
  const [a, b] = [argv[at[0]], argv[at[1]]];
  const pair = QUEUE_KINDS.includes(a) && QUEUE_VERBS.includes(b) ? [a, b] : QUEUE_VERBS.includes(a) && QUEUE_KINDS.includes(b) ? [b, a] : null;
  if (!pair) return argv;
  const ids = at.slice(2).map((i) => argv[i]);
  const { words, flags } = handlerFor(pair[0], pair[1], ids);
  return [...words, ...argv.filter((_, i) => i !== at[0] && i !== at[1]), ...flags];
};

/** The queues' grammar for `argv` in a form that came before it, to tell its user; null for any other `argv`. */
export const queueSpellingOf = (argv, valueFlags) => {
  const words = wordsAt(argv, valueFlags).map((i) => argv[i]);
  const has = (flag) => argv.includes(flag);
  const [first, second] = words;
  if (first === 'cut') return words.length > 1 || has('--clear') ? 'scour delve run [areas…]' : 'scour delve ls';
  if (first === 'run' && has('--cut')) return 'scour delve drain';
  if (first === 'queue' && QUEUE_VERBS.includes(second)) return `scour fix ${second}`;
  if (first === 'fix' && has('--queue')) return 'scour fix drain';
  if (first === 'split' && second === 'cut') return 'scour split run [parents…]';
  if (first === 'split' && has('--queue')) return 'scour split drain';
  return null;
};
