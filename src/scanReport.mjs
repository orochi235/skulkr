/** A local model's scan as `report.md` (`scourScan.mjs`): what it found, what was set aside, what failed, and, once
 *  judged (`scanJudge.mjs`), what was right, wrong, and missed, and what the judging cost. */

const minutes = (seconds) => `${(seconds / 60).toFixed(1)} min`;
const list = (title, items) => (items.length ? [`**${title}:**`, '', ...items.map((i) => `- ${i}`), ''] : []);

/** The ledger defects a lead matched, none for one the ledger lacks. */
const matchedOf = (lead) => (Array.isArray(lead.matched) ? lead.matched : []);
const isHit = (score, lead) => matchedOf(lead).some((id) => score.keyIds.includes(id));
/** A lead Claude rejected, or one matching a defect already dismissed and none in the key. */
const isFalse = (score, lead) => lead.verdict === 'rejected' || Boolean(score && !isHit(score, lead) && matchedOf(lead).some((id) => score.dismissedHit.includes(id)));

const scoreLines = (r) => {
  const { score } = r;
  const named = (id) => {
    const by = r.leads.filter((l) => matchedOf(l).includes(id)).map((l) => l.id);
    return `${id}: ${score.claims[id]}${by.length ? ` (${by.join(', ')})` : ''}`;
  };
  const beyond = (ids) => ids.filter((id) => !score.keyIds.includes(id)).map(named);
  const lacking = r.leads.filter((l) => l.matched === 'new');
  const ruled = ['confirmed', 'rejected', 'unresolved'].map((v) => `${lacking.filter((l) => l.verdict === v).length} ${v}`).join(', ');
  const missedUnread = score.unread.length ? `; ${score.unread.length} of the misses ${score.unread.length === 1 ? 'is' : 'are'} in a file no pass read` : '';
  return [
    `## Against ${score.ledger}`,
    '',
    `Found ${score.keyHit.length} of the ${score.keyTotal} defects known to be in this code${missedUnread}. ${lacking.length} leads match nothing in the ledger${lacking.some((l) => l.verdict) ? `: ${ruled}` : ''}.`,
    '',
    ...list('Hits', score.keyHit.map(named)),
    ...list('Misses', score.keyIds.filter((id) => !score.keyHit.includes(id)).map((id) => `${named(id)}${score.unread.includes(id) ? ' (in a file no pass read)' : ''}`)),
    ...list('Defects the ledger first saw in later code', beyond(score.confirmedHit)),
    ...list('Dismissed defects reported again', beyond(score.dismissedHit)),
    ...list('Other ledger defects', beyond([...score.unresolvedHit, ...score.duplicateHit])),
  ];
};

const judgedLines = (r) => {
  if (r.costUsd === undefined) return [];
  const confirmed = r.leads.filter((l) => l.verdict === 'confirmed').length;
  const ruled = r.leads.some((l) => l.verdict);
  const each = confirmed ? `$${(r.costUsd / confirmed).toFixed(2)} for each of ${confirmed} confirmed leads` : 'no lead confirmed';
  const rows = Array.from({ length: r.passes }, (_, i) => {
    const of = r.leads.filter((l) => l.passes.length === i + 1);
    const hits = r.score ? of.filter((l) => isHit(r.score, l)).length : '—';
    const right = ruled ? of.filter((l) => l.verdict === 'confirmed').length : '—';
    return `| ${i + 1} | ${of.length} | ${hits} | ${right} | ${of.filter((l) => isFalse(r.score, l)).length} |`;
  });
  return [
    '## Judged',
    '',
    `Claude spent $${r.costUsd.toFixed(2)}${ruled ? `, matching included: ${each}` : ''}.`,
    '',
    '| Passes that found it | Leads | Hits | Confirmed | False alarms |',
    '|---|---|---|---|---|',
    ...rows,
    '',
    ...list('Not finished', r.errors),
    ...(r.score ? scoreLines(r) : []),
  ];
};

const leadLines = (r, lead) => [
  `### ${lead.id}. ${lead.claim}`,
  '',
  `\`${lead.file}:${lead.line}\`, ${lead.severity || 'no'} severity, found by ${lead.passes.length} of ${r.passes} passes (${lead.passes.join(', ')})`,
  '',
  ...(lead.verdict ? [`${lead.verdict[0].toUpperCase()}${lead.verdict.slice(1)}${lead.proved ? ' by a test' : ''}: ${lead.why}`, ''] : []),
  ...(matchedOf(lead).length ? [`Matches ${matchedOf(lead).map((id) => `${id} (${r.score.claims[id]})`).join(', ')}`, ''] : []),
  lead.body,
  ...(lead.claims.length > 1 ? ['', `Also worded: ${lead.claims.filter((c) => c !== lead.claim).join('; ')}`] : []),
  '',
];

/** The report's text for a scan's result (`scourScan`'s). */
export const scanReport = (r) => [
  `# Scan of ${r.area}`,
  '',
  `${r.model} read ${r.files.length} files at \`${r.commit.slice(0, 10)}\` in ${r.bundles.length} bundles, ${r.passes} passes each: ${minutes(r.seconds)}, `
    + `${r.outputTokens} tokens written at ${r.tokensPerSecond} a second. ${r.leads.length} leads, ${r.dropped.length} findings dropped, ${r.failures.length} passes failed.`,
  '',
  ...(r.waiting ? [`${r.waiting} of ${r.passes * r.bundles.length} reads had not finished when this was written.`, ''] : []),
  ...(r.unread.length ? [`No pass read ${r.unread.map((f) => `\`${f}\``).join(', ')}.`, ''] : []),
  ...judgedLines(r),
  '## Leads',
  '',
  ...(r.leads.length ? r.leads.flatMap((l) => leadLines(r, l)) : ['No leads.', '']),
  ...(r.dropped.length ? ['## Dropped', '', ...r.dropped.map((d) => `- pass ${d.pass}, bundle ${d.bundle}: ${d.claim} (${d.where}): ${d.why}`), ''] : []),
  ...(r.prompts.length ? ['## Prompts', '', ...r.prompts.map((p) => `- pass ${p.pass}, bundle ${p.bundle}: ${p.read} tokens read, ${p.estimated} estimated`), ''] : []),
  ...(r.failures.length ? ['## Failed', '', ...r.failures.map((f) => `- pass ${f.pass}, bundle ${f.bundle}: ${f.kind}: ${f.message}`), ''] : []),
].join('\n');
