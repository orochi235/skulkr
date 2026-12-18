/** A local model's scan as `report.md` (`scourScan.mjs`): what it found, what was set aside, and what failed. */

const minutes = (seconds) => `${(seconds / 60).toFixed(1)} min`;

const leadLines = (lead, passes) => [
  `### ${lead.id}. ${lead.claim}`,
  '',
  `\`${lead.file}:${lead.line}\`, ${lead.severity || 'no'} severity, found by ${lead.passes.length} of ${passes} passes (${lead.passes.join(', ')})`,
  '',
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
  '## Leads',
  '',
  ...(r.leads.length ? r.leads.flatMap((l) => leadLines(l, r.passes)) : ['No leads.', '']),
  ...(r.dropped.length ? ['## Dropped', '', ...r.dropped.map((d) => `- pass ${d.pass}, bundle ${d.bundle}: ${d.claim} (${d.where}): ${d.why}`), ''] : []),
  ...(r.failures.length ? ['## Failed', '', ...r.failures.map((f) => `- pass ${f.pass}, bundle ${f.bundle}: ${f.kind}: ${f.message}`), ''] : []),
].join('\n');
