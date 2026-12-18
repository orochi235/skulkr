/**
 * `skulkr scour scan` (docs/scour.md "Scan"): a model on LM Studio reads an area's code a few times and lists possible
 * bugs, its leads. They go to a directory of their own under `<state>/scan/`, never to a ledger.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fill, projectVars } from './brief.mjs';
import { isFinished } from './findings.mjs';
import { textsIn } from './gitTexts.mjs';
import { freezeCommitOf } from './ledger.mjs';
import { LmStudioError, complete, requireModel } from './lmstudio.mjs';
import { bundlesOf, linesIn, tokensOf } from './scanBundle.mjs';
import { checkedFindings, mergeLeads } from './scanLeads.mjs';
import { scanReport } from './scanReport.mjs';
import { requireScourAreaAt } from './scourAreas.mjs';
import { readIf } from './text.mjs';

/** One bundle read once: the reply's text, asked for again when it stops short of its closing line. Each reply is kept
 *  as it arrives, so a stopped scan has what finished. */
const readOnce = async (lm, prompt, file) => {
  let outputTokens = 0;
  let seconds = 0;
  for (const name of [`${file}.md`, `${file}-again.md`]) {
    const r = await complete(lm, prompt);
    writeFileSync(name, r.text);
    outputTokens += r.outputTokens ?? 0;
    seconds += r.seconds;
    if (isFinished(r.text)) return { text: r.text, promptTokens: r.promptTokens, outputTokens, seconds };
  }
  throw new LmStudioError('unfinished', 'two replies in a row stopped short of their closing line');
};

const rate = (tokens, seconds) => (seconds > 0 ? Math.round(tokens / seconds) : 0);

/**
 * Scans area `id` at `args.at` (else `main`'s tip), `args.passes` times (else `lmstudio.passes`). Answers what
 * `leads.json` holds, with the `dir` it is in; throws when no pass finished.
 * @param {any} cfg @param {any} runner @param {string} root @param {string} id
 * @param {{ at?: string, passes?: number }} args @param {(line: string) => void} say
 */
export const scourScan = async (cfg, runner, root, id, args, say) => {
  const lm = cfg.lmstudio;
  const commit = freezeCommitOf(cfg, root, args.at);
  const { files } = requireScourAreaAt(cfg, root, id, commit);
  await requireModel(lm);

  const passes = args.passes ?? lm.passes;
  const dir = join(cfg.state, 'scan', id, new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(dir, { recursive: true });
  const lineCounts = new Map([...textsIn(root, files.map((f) => `${commit}:${f}`))].map(([spec, text]) => [spec.slice(commit.length + 1), linesIn(text).length]));
  const bundles = bundlesOf(root, { commit, files, bundleTokens: lm.bundleTokens, say });
  const brief = fill(readIf(cfg.briefPath('scan')), projectVars(cfg, 'reviewer'));
  const prompts = bundles.map((b) => `${brief}\n\n${b.text}\n`);
  prompts.forEach((prompt, i) => writeFileSync(join(dir, `bundle-${i + 1}.md`), prompt));
  say(`scan ${id} at ${commit.slice(0, 10)}: ${files.length} files in ${bundles.length} bundles, ${passes} passes each by ${lm.model}; results in ${dir}`);

  const found = Array.from({ length: passes }, (_, i) => ({ pass: i + 1, findings: [] }));
  const dropped = [];
  const failures = [];
  let finished = 0;
  let outputTokens = 0;
  let asking = 0;
  const started = Date.now();
  const queue = found.flatMap(({ pass }) => bundles.map((_, i) => ({ pass, bundle: i + 1 })));
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { pass, bundle } = next;
      const which = `scan ${id}: pass ${pass}/${passes}, bundle ${bundle}/${bundles.length}`;
      try {
        const r = await readOnce(lm, prompts[bundle - 1], join(dir, `reply-${bundle}-${pass}`));
        const checked = checkedFindings(r.text, { files, linesOf: (f) => lineCounts.get(f) ?? 0 });
        found[pass - 1].findings.push(...checked.kept);
        dropped.push(...checked.dropped.map((d) => ({ bundle, pass, ...d })));
        finished += 1;
        outputTokens += r.outputTokens;
        asking += r.seconds;
        say(`${which}: ${checked.kept.length + checked.dropped.length} findings, ${checked.dropped.length} dropped, ${(r.seconds / 60).toFixed(1)} min, ${rate(r.outputTokens, r.seconds)} tokens/s; `
          + `prompt of ${r.promptTokens ?? 'unknown'} tokens, ${tokensOf(prompts[bundle - 1])} estimated`);
      } catch (error) {
        if (!(error instanceof LmStudioError)) throw error;
        failures.push({ bundle, pass, kind: error.kind, message: error.message });
        say(`${which}: failed, ${error.kind}: ${error.message}`);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, lm.concurrency) }, work));

  const inOrder = (a, b) => a.pass - b.pass || a.bundle - b.bundle;
  const result = {
    area: id, commit, model: lm.model, passes, files, bundles: bundles.map(({ text: _, ...b }) => b), leads: mergeLeads(found),
    dropped: dropped.sort(inOrder), failures: failures.sort(inOrder), seconds: (Date.now() - started) / 1000, outputTokens, tokensPerSecond: rate(outputTokens, asking),
  };
  writeFileSync(join(dir, 'leads.json'), `${JSON.stringify(result, null, 2)}\n`);
  writeFileSync(join(dir, 'report.md'), scanReport(result));
  if (!finished) throw new Error(`scan ${id}: every pass failed, the first on ${failures[0]?.message ?? 'nothing to read'}; see ${dir}`);
  say(`scan ${id}: ${result.leads.length} leads, ${dropped.length} dropped, ${failures.length} failed; ${join(dir, 'report.md')}`);
  return { dir, ...result };
};
