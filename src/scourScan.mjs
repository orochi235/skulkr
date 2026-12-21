/**
 * `skulkr scour scan` (docs/scour.md "Scan"): a model on LM Studio reads an area's code a few times and lists possible
 * bugs, its leads. They go to a directory of their own under `<state>/scan/`, never to a ledger.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { candidatesUnder } from './answerKey.mjs';
import { fill, projectVars } from './brief.mjs';
import { isFinished } from './findings.mjs';
import { textsIn } from './gitTexts.mjs';
import { freezeCommitOf } from './ledger.mjs';
import { LmStudioError, complete, contextOf, requireModel } from './lmstudio.mjs';
import { bundlesOf, linesIn, tokensOf } from './scanBundle.mjs';
import { judgeLeads, requireJudges } from './scanJudge.mjs';
import { checkedFindings, mergeLeads } from './scanLeads.mjs';
import { scanReport } from './scanReport.mjs';
import { requireScourAreaAt } from './scourAreas.mjs';
import { resolvedFile } from './scourFixPlan.mjs';
import { readIf } from './text.mjs';

/** One bundle read once: the reply's text, asked for again when it stops short of its closing line. Each reply is kept
 *  as it arrives, so a stopped scan has what finished. */
const readOnce = async (lm, prompt, file) => {
  let outputTokens = 0;
  let seconds = 0;
  for (const name of [`${file}.md`, `${file}-again.md`]) {
    const r = await complete(lm, prompt);
    writeFileSync(name, r.text);
    outputTokens += r.outputTokens;
    seconds += r.seconds;
    if (isFinished(r.text)) return { text: r.text, promptTokens: r.promptTokens, outputTokens, seconds };
  }
  throw new LmStudioError('unfinished', 'two replies in a row stopped short of their closing line');
};

const rate = (tokens, seconds) => (seconds > 0 ? Math.round(tokens / seconds) : 0);

/**
 * The landed ledger `--score` grades area `id` against: the one at `at`, else the one with the most passes, the defects
 * in `key` added to its own.
 */
const candidateFor = (cfg, root, id, { at, key = [] }) => {
  const commit = at && freezeCommitOf(cfg, root, at);
  const c = candidatesUnder(cfg, root).filter((x) => (x.ledger.area === id || x.key.startsWith(`${id}@`)) && (!commit || x.ledger.commit === commit))
    .sort((x, y) => y.ledger.occasions.length - x.ledger.occasions.length)[0];
  if (!c) throw new Error(`${id} has no landed ledger${commit ? ` at ${commit.slice(0, 10)}` : ''} to score against`);
  const lacking = key.filter((d) => !c.defects.has(d));
  if (lacking.length) throw new Error(`--key names ${lacking.join(', ')}, which ${c.key} does not hold`);
  return { ...c, keyIds: [...new Set([...c.keyIds, ...key])] };
};

/**
 * Scans area `id` at `args.at` (else `main`'s tip), `args.passes` times (else `lmstudio.passes`). Answers what
 * `leads.json` holds, with the `dir` it is in; throws when no pass finished. With `args.score` it reads the files and
 * commit of a landed ledger and grades the leads against it; with `args.verify` and `args.prove` Claude judges them
 * (`scanJudge.mjs`), each lead then carrying its `matched`, `verdict`, and `why`.
 * @param {any} cfg @param {any} runner @param {string} root @param {string} id
 * @param {{ at?: string, passes?: number, score?: boolean, key?: string[], verify?: boolean, prove?: boolean, metered?: boolean }} args @param {(line: string) => void} say
 * @returns {Promise<any>}
 */
export const scourScan = async (cfg, runner, root, id, args, say) => {
  const lm = cfg.lmstudio;
  requireJudges(cfg, args);
  const candidate = args.score ? candidateFor(cfg, root, id, args) : null;
  const commit = candidate?.ledger.commit ?? freezeCommitOf(cfg, root, args.at);
  const listed = candidate?.ledger.files ?? requireScourAreaAt(cfg, root, id, commit).files;
  await requireModel(lm);
  const context = await contextOf(lm);

  const passes = args.passes ?? lm.passes;
  const dir = join(cfg.state, 'scan', id, new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(dir, { recursive: true });
  const lineCounts = new Map([...textsIn(root, listed.map((f) => `${commit}:${f}`))].map(([spec, text]) => [spec.slice(commit.length + 1), linesIn(text).length]));
  const files = [...lineCounts.keys()];
  const bundles = bundlesOf(root, { commit, files: listed, bundleTokens: lm.bundleTokens, say });
  const brief = fill(readIf(cfg.briefPath('scan')), projectVars(cfg, 'reviewer'));
  const prompts = bundles.map((b) => `${brief}\n\n${b.text}\n`);
  prompts.forEach((prompt, i) => writeFileSync(join(dir, `bundle-${i + 1}.md`), prompt));
  say(`scan ${id} at ${commit.slice(0, 10)}: ${files.length} files in ${bundles.length} bundles, ${passes} passes each by ${lm.model}; results in ${dir}`);

  const found = Array.from({ length: passes }, (_, i) => ({ pass: i + 1, findings: [] }));
  const dropped = [];
  const failures = [];
  const read = [];
  let outputTokens = 0;
  let asking = 0;
  const started = Date.now();
  const queue = found.flatMap(({ pass }) => bundles.map((_, i) => ({ pass, bundle: i + 1 })));
  const inOrder = (a, b) => a.pass - b.pass || a.bundle - b.bundle;
  const judging = {};
  const resultOf = () => {
    const readBundles = new Set(read.map((r) => r.bundle - 1));
    return {
      area: id, commit, model: lm.model, passes, files, bundles: bundles.map(({ text: _, ...b }) => b), leads: mergeLeads(found),
      dropped: dropped.sort(inOrder), failures: failures.sort(inOrder), prompts: read.sort(inOrder),
      unread: bundles.flatMap((b, i) => (readBundles.has(i) ? [] : b.files)), waiting: passes * bundles.length - read.length - failures.length,
      seconds: (Date.now() - started) / 1000, outputTokens, tokensPerSecond: rate(outputTokens, asking), ...judging,
    };
  };
  // Written after every read, so a scan stopped partway leaves what it found merged.
  const save = () => {
    const result = resultOf();
    writeFileSync(join(dir, 'leads.json'), `${JSON.stringify(result, null, 2)}\n`);
    writeFileSync(join(dir, 'report.md'), scanReport(result));
    return result;
  };
  const work = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const { pass, bundle } = next;
      const which = `scan ${id}: pass ${pass}/${passes}, bundle ${bundle}/${bundles.length}`;
      const estimated = tokensOf(prompts[bundle - 1]);
      // A prompt that did not fit once will not fit again; a reply that ran long may come out shorter.
      const misfit = failures.find((f) => f.bundle === bundle && f.kind === 'context');
      try {
        if (misfit) throw new LmStudioError('context', `not sent again: ${misfit.message.replace(/^not sent again: /, '')}`);
        if (context && estimated > context) {
          throw new LmStudioError('context', `not sent: about ${estimated} tokens, over the loaded context of ${context} tokens; load the model with a longer context, or lower lmstudio.bundleTokens`);
        }
        const r = await readOnce(lm, prompts[bundle - 1], join(dir, `reply-${bundle}-${pass}`));
        const checked = checkedFindings(r.text, { files, linesOf: (f) => lineCounts.get(f) ?? 0 });
        found[pass - 1].findings.push(...checked.kept);
        dropped.push(...checked.dropped.map((d) => ({ bundle, pass, ...d })));
        read.push({ bundle, pass, read: r.promptTokens, estimated });
        outputTokens += r.outputTokens;
        asking += r.seconds;
        say(`${which}: ${checked.kept.length + checked.dropped.length} findings, ${checked.dropped.length} dropped, ${(r.seconds / 60).toFixed(1)} min, ${rate(r.outputTokens, r.seconds)} tokens/s; `
          + `prompt of ${r.promptTokens} tokens, ${estimated} estimated`);
      } catch (error) {
        if (!(error instanceof LmStudioError)) throw error;
        failures.push({ bundle, pass, kind: error.kind, message: error.message });
        say(`${which}: failed, ${error.kind}: ${error.message}`);
      }
      save();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, lm.concurrency) }, work));

  const result = save();
  if (!read.length) throw new Error(`scan ${id}: every pass failed, the first on ${failures[0]?.message ?? 'nothing to read'}; see ${dir}`);
  say(`scan ${id}: ${result.leads.length} leads, ${dropped.length} dropped, ${failures.length} failed; ${join(dir, 'report.md')}`);
  if (candidate || args.verify) {
    const { matchOfLead, verdicts, ...judged } = await judgeLeads(cfg, runner, root, { area: { id, files }, commit, leads: result.leads, candidate, args, dir, say });
    const { score } = judged;
    if (score) {
      const whereOf = new Map(candidate.ledger.defects.map((d) => [d.id, d.where]));
      score.unread = score.keyIds.filter((d) => !score.keyHit.includes(d) && result.unread.includes(resolvedFile(whereOf.get(d), files)));
    }
    Object.assign(judging, judged, {
      seconds: result.seconds,
      leads: result.leads.map((l) => ({ ...l, ...(matchOfLead ? { matched: matchOfLead.get(l.id) } : {}), ...verdicts?.get(l.id) })),
    });
    writeFileSync(join(dir, 'verdicts.json'), `${JSON.stringify({ ...judged, matched: Object.fromEntries(matchOfLead ?? []), verdicts: Object.fromEntries(verdicts ?? []) }, null, 2)}\n`);
    Object.assign(result, save());
    say(`scan ${id}: judged for $${judged.costUsd.toFixed(2)}; ${join(dir, 'report.md')}`);
  }
  return { dir, ...result };
};
