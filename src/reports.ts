import type { FindingOccurrence, PolicyEvaluation, ScanFinding, ScanResult } from './types.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

interface RuleGroup {
  ruleId: string;
  help: string;
  helpUrl?: string;
  description?: string;
  impact: string;
  tags: string[];
  occurrences: FindingOccurrence[];
}

/** One exported section per rule, with every affected element as evidence. */
function groupByRule(findings: readonly ScanFinding[]): RuleGroup[] {
  const groups = new Map<string, RuleGroup>();
  for (const finding of findings) {
    const group = groups.get(finding.ruleId) ?? {
      ruleId: finding.ruleId,
      help: finding.help,
      ...(finding.helpUrl === undefined ? {} : { helpUrl: finding.helpUrl }),
      ...(finding.description === undefined ? {} : { description: finding.description }),
      impact: finding.impact ?? 'unknown',
      tags: [...finding.tags],
      occurrences: [],
    };
    group.occurrences.push(...finding.occurrences);
    groups.set(finding.ruleId, group);
  }
  return [...groups.values()].sort((left, right) => left.ruleId.localeCompare(right.ruleId));
}

function wcagTags(tags: readonly string[]): string[] {
  return tags.filter((tag) => /^wcag\d/i.test(tag)).sort();
}

function occurrenceLabel(occurrence: FindingOccurrence): string {
  const state = occurrence.stateId && occurrence.stateId !== 'initial' ? ` (state: ${occurrence.stateId})` : '';
  return `${occurrence.route}${state} — ${occurrence.target.join(' → ')}`;
}

function markdownEvidence(group: RuleGroup): string[] {
  const lines = [
    `### \`${group.ruleId}\` — ${group.help}`,
    '',
    `- **Impact:** ${group.impact}`,
    ...(wcagTags(group.tags).length ? [`- **WCAG tags:** ${wcagTags(group.tags).join(', ')}`] : []),
    ...(group.helpUrl ? [`- **Documentation:** ${group.helpUrl}`] : []),
    ...(group.description ? [`- **Description:** ${group.description}`] : []),
    '',
    `**Affected elements (${group.occurrences.length})**`,
    '',
  ];
  for (const occurrence of group.occurrences) {
    lines.push(`- ${occurrenceLabel(occurrence)}`);
    if (occurrence.html) lines.push(`  - HTML: \`${occurrence.html.replace(/\s+/g, ' ').replace(/`/g, '\\`')}\``);
    if (occurrence.failureSummary) {
      lines.push('  - axe-core:');
      for (const line of occurrence.failureSummary.split(/\r?\n/)) lines.push(`    ${line}`);
    }
  }
  lines.push('');
  return lines;
}

type CoverageResult = ScanResult & {
  manifest?: {
    entries?: Array<{ url: string; status: string; reason?: string }>;
    scanned?: number;
    skipped?: number;
    failed?: number;
    partial?: boolean;
    status?: string;
    stopReasons?: string[];
    actions?: Array<{ index: number; type: string; status: string; stateId?: string; route?: string; error?: { message: string } }>;
    flowId?: string;
    flowVersion?: number;
    navigationCount?: number;
  };
  limits?: {
    pages: { limit: number; used: number; exceeded: boolean };
    depth: { limit: number; exceeded: boolean };
    duration: { limit: number; elapsedMs: number; exceeded: boolean };
  };
  checkpoints?: ScanResult[];
};

function coverageSummary(result: ScanResult): { kind: 'crawl' | 'flow' | null; manifest?: CoverageResult['manifest']; limits?: CoverageResult['limits']; checkpoints: ScanResult[] } {
  const extended = result as CoverageResult;
  const manifest = extended.manifest;
  const checkpoints = extended.checkpoints ?? [];
  if (manifest && Array.isArray(manifest.entries)) return { kind: 'crawl', manifest, ...(extended.limits ? { limits: extended.limits } : {}), checkpoints };
  if (manifest && Array.isArray(manifest.actions)) return { kind: 'flow', manifest, ...(extended.limits ? { limits: extended.limits } : {}), checkpoints };
  return { kind: null, checkpoints };
}

function markdownCoverage(result: ScanResult): string[] {
  const lines: string[] = [];
  if (result.pages.length) {
    lines.push('## Page coverage', '', '| Page | State | HTTP | Violations | Manual | Passed |', '| --- | --- | --- | --- | --- | --- |');
    for (const page of result.pages) {
      lines.push(`| ${escapeMarkdownCell(page.url)} | ${escapeMarkdownCell(page.stateId)} | ${page.status ?? 'n/a'} | ${page.violationCount} | ${page.incompleteCount} | ${page.passCount} |`);
    }
    lines.push('');
  }

  const coverage = coverageSummary(result);
  if (coverage.kind === 'crawl' && coverage.manifest) {
    const manifest = coverage.manifest;
    lines.push('## Crawl coverage', '');
    lines.push(`- **Scanned:** ${manifest.scanned ?? 0}`);
    lines.push(`- **Skipped:** ${manifest.skipped ?? 0}`);
    lines.push(`- **Failed:** ${manifest.failed ?? 0}`);
    lines.push(`- **Partial:** ${manifest.partial ? 'yes' : 'no'}`);
    if (manifest.stopReasons?.length) lines.push(`- **Stop reasons:** ${manifest.stopReasons.join(', ')}`);
    if (coverage.limits) {
      const limits = coverage.limits;
      lines.push(`- **Limits:** ${limits.pages.used}/${limits.pages.limit} pages; depth ${limits.depth.limit}; ${Math.round(limits.duration.elapsedMs / 1000)}s of ${Math.round(limits.duration.limit / 1000)}s`);
    }
    lines.push('');
    if (manifest.entries?.length) {
      lines.push('### Route decisions', '');
      for (const entry of manifest.entries) {
        lines.push(`- **${entry.status}** — ${entry.url}${entry.reason ? ` (${entry.reason})` : ''}`);
      }
      lines.push('');
    }
  }

  if (coverage.kind === 'flow' && coverage.manifest) {
    const manifest = coverage.manifest;
    lines.push('## Interactive flow', '');
    lines.push(`- **Flow:** ${manifest.flowId ?? 'flow'} v${manifest.flowVersion ?? 1}`);
    lines.push(`- **Status:** ${manifest.status ?? result.status}`);
    lines.push(`- **Navigations:** ${manifest.navigationCount ?? 0}`);
    lines.push(`- **Checkpoints:** ${coverage.checkpoints.length}`);
    lines.push('');
    if (manifest.actions?.length) {
      lines.push('### Flow actions', '');
      for (const action of manifest.actions) {
        lines.push(`- ${action.index + 1}. **${action.type}** — ${action.status}${action.stateId ? ` — state: ${action.stateId}` : ''}${action.route ? ` — ${action.route}` : ''}${action.error ? ` — ${action.error.message}` : ''}`);
      }
      lines.push('');
    }
    if (coverage.checkpoints.length) {
      lines.push('### Flow checkpoints', '');
      for (const checkpoint of coverage.checkpoints) {
        lines.push(`- ${checkpoint.target} — ${checkpoint.violations.length} violation${checkpoint.violations.length === 1 ? '' : 's'}, ${checkpoint.incomplete.length} manual check${checkpoint.incomplete.length === 1 ? '' : 's'}`);
      }
      lines.push('');
    }
  }

  if (result.passes.length) {
    lines.push('## Rules passed', '', result.passes.map((pass) => `- \`${pass.ruleId}\` (${pass.count} element${pass.count === 1 ? '' : 's'} across ${pass.routes.length} route${pass.routes.length === 1 ? '' : 's'})`).join('\n'), '');
  }
  return lines;
}

export function renderMarkdownReport(result: ScanResult, policy?: PolicyEvaluation): string {
  const violations = groupByRule(result.violations);
  const manual = groupByRule(result.incomplete);
  const lines = [
    '# Accessibility scan report',
    '',
    `- **Target:** ${result.target}`,
    `- **Status:** ${result.status}`,
    `- **Pages:** ${result.pages.length}`,
    `- **Automated violations:** ${result.violations.length}`,
    `- **Manual-review items:** ${result.incomplete.length}`,
    `- **Rules passed:** ${result.passes.length}`,
    `- **Scan fingerprint:** \`${result.scanFingerprint}\``,
    '',
    '## Automated findings',
    '',
    ...(violations.length ? violations.flatMap(markdownEvidence) : ['No automated violations were reported.', '']),
    '## Needs manual review',
    '',
    ...(manual.length ? manual.flatMap(markdownEvidence) : ['No incomplete checks were reported.', '']),
    '## Scan errors',
    '',
    ...(result.errors.length ? result.errors.map((error) => `- **${error.code}** — ${error.message}${error.route ? ` (${error.route})` : ''}`) : ['No scan errors were reported.']),
    '',
    ...(Object.keys(result.metadata).length ? ['## Scan metadata', '', ...Object.entries(result.metadata).map(([key, value]) => `- **${key}:** ${String(value)}`), ''] : []),
    ...(policy ? ['## CI policy', '', `- **Status:** ${policy.status}`, `- **Exit code:** ${policy.exitCode}`, ...policy.failures.map((issue) => `- **Failure:** ${issue.message}`), ...policy.warnings.map((issue) => `- **Warning:** ${issue.message}`), ''] : []),
    ...markdownCoverage(result),
    '## Limitations',
    '',
    'Automated checks cover only a portion of accessibility evaluation. This report is not a WCAG conformance claim; keyboard, focus, screen-reader, content, and task-based review may still be required.',
    '',
  ];
  return lines.join('\n');
}

function htmlEvidence(group: RuleGroup): string {
  const evidence = group.occurrences.map((occurrence) => {
    const state = occurrence.stateId && occurrence.stateId !== 'initial' ? `<small>state: ${escapeHtml(occurrence.stateId)}</small>` : '';
    const html = occurrence.html ? `<pre><code>${escapeHtml(occurrence.html)}</code></pre>` : '';
    const failure = occurrence.failureSummary ? `<p class="failure"><strong>axe-core:</strong> ${escapeHtml(occurrence.failureSummary)}</p>` : '';
    return `<li><code>${escapeHtml(occurrence.target.join(' → '))}</code> <small>${escapeHtml(occurrence.route)}</small> ${state}${html}${failure}</li>`;
  }).join('');
  return `<section class="rule"><h3><code>${escapeHtml(group.ruleId)}</code> — ${escapeHtml(group.help)}</h3><p><strong>Impact:</strong> ${escapeHtml(group.impact)}${wcagTags(group.tags).length ? ` · <strong>WCAG tags:</strong> ${escapeHtml(wcagTags(group.tags).join(', '))}` : ''}${group.helpUrl ? ` · <a href="${escapeHtml(group.helpUrl)}">Documentation</a>` : ''}</p>${group.description ? `<p>${escapeHtml(group.description)}</p>` : ''}<p><strong>Affected elements (${group.occurrences.length})</strong></p><ul>${evidence}</ul></section>`;
}

function htmlCoverage(result: ScanResult): string {
  const coverage = coverageSummary(result);
  const pages = result.pages.length
    ? `<h2>Page coverage</h2><table><thead><tr><th>Page</th><th>State</th><th>HTTP</th><th>Violations</th><th>Manual</th><th>Passed</th></tr></thead><tbody>${result.pages.map((page) => `<tr><td>${escapeHtml(page.url)}</td><td>${escapeHtml(page.stateId)}</td><td>${page.status ?? 'n/a'}</td><td>${page.violationCount}</td><td>${page.incompleteCount}</td><td>${page.passCount}</td></tr>`).join('')}</tbody></table>`
    : '';

  let crawl = '';
  if (coverage.kind === 'crawl' && coverage.manifest) {
    const manifest = coverage.manifest;
    crawl = `<h2>Crawl coverage</h2><p>Scanned ${manifest.scanned ?? 0} · skipped ${manifest.skipped ?? 0} · failed ${manifest.failed ?? 0}${manifest.partial ? ' · partial' : ''}</p>${manifest.stopReasons?.length ? `<p><strong>Stop reasons:</strong> ${escapeHtml(manifest.stopReasons.join(', '))}</p>` : ''}<ul>${(manifest.entries ?? []).map((entry) => `<li><strong>${escapeHtml(entry.status)}</strong> ${escapeHtml(entry.url)}${entry.reason ? ` <small>${escapeHtml(entry.reason)}</small>` : ''}</li>`).join('')}</ul>`;
  }

  let flow = '';
  if (coverage.kind === 'flow' && coverage.manifest) {
    const manifest = coverage.manifest;
    flow = `<h2>Interactive flow</h2><p>${escapeHtml(manifest.flowId ?? 'flow')} v${manifest.flowVersion ?? 1} · ${escapeHtml(manifest.status ?? result.status)} · ${manifest.navigationCount ?? 0} navigation(s) · ${coverage.checkpoints.length} checkpoint(s)</p><ol>${(manifest.actions ?? []).map((action) => `<li><strong>${escapeHtml(action.type)}</strong> — ${escapeHtml(action.status)}${action.stateId ? ` · state: ${escapeHtml(action.stateId)}` : ''}${action.route ? ` · ${escapeHtml(action.route)}` : ''}${action.error ? ` · ${escapeHtml(action.error.message)}` : ''}</li>`).join('')}</ol>`;
  }

  const passes = result.passes.length
    ? `<h2>Rules passed (${result.passes.length})</h2><p>${result.passes.map((pass) => `<code>${escapeHtml(pass.ruleId)}</code>`).join(', ')}</p>`
    : '';
  return `${pages}${crawl}${flow}${passes}`;
}

export function renderHtmlReport(result: ScanResult, policy?: PolicyEvaluation): string {
  const violations = groupByRule(result.violations);
  const manual = groupByRule(result.incomplete);
  const policyBlock = policy ? `<p><strong>CI policy:</strong> ${escapeHtml(policy.status)} (exit ${policy.exitCode})</p>` : '';
  const errors = result.errors.length
    ? `<h2>Scan errors</h2><ul>${result.errors.map((error) => `<li><strong>${escapeHtml(error.code)}</strong> — ${escapeHtml(error.message)}${error.route ? ` <small>${escapeHtml(error.route)}</small>` : ''}</li>`).join('')}</ul>`
    : '<h2>Scan errors</h2><p>No scan errors were reported.</p>';
  const metadata = Object.keys(result.metadata).length
    ? `<h2>Scan metadata</h2><dl>${Object.entries(result.metadata).map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${escapeHtml(String(value))}</dd>`).join('')}</dl>`
    : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Accessibility scan report</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:64rem;margin:2rem auto;padding:0 1rem;color:#17242d}h2{margin-top:2rem;border-bottom:1px solid #d7e3e1;padding-bottom:.3rem}h3{margin-bottom:.3rem}code{background:#eef3f3;padding:.1rem .3rem;overflow-wrap:anywhere}pre{overflow:auto;background:#0f242b;color:#d9ecec;padding:.7rem;border-radius:6px}pre code{background:none;color:inherit}small{color:#52636c}li{margin:.65rem 0}.rule{border:1px solid #e3ecea;border-radius:8px;padding:1rem;margin:1rem 0}.failure{background:#fff7df;border-left:4px solid #996000;padding:.5rem .7rem}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d7e3e1;padding:.35rem .5rem;text-align:left;font-size:.9rem}aside{background:#fff7df;padding:1rem;border-left:4px solid #996000}</style></head><body><main><h1>Accessibility scan report</h1><p><strong>Target:</strong> ${escapeHtml(result.target)}</p><p><strong>Status:</strong> ${escapeHtml(result.status)} · <strong>Pages:</strong> ${result.pages.length} · <strong>Violations:</strong> ${result.violations.length} · <strong>Manual review:</strong> ${result.incomplete.length} · <strong>Rules passed:</strong> ${result.passes.length}</p>${policyBlock}<h2>Automated findings</h2>${violations.length ? violations.map(htmlEvidence).join('') : '<p>No automated violations were reported.</p>'}<h2>Needs manual review</h2>${manual.length ? manual.map(htmlEvidence).join('') : '<p>No incomplete checks were reported.</p>'}${errors}${metadata}${htmlCoverage(result)}<aside><strong>Limitations:</strong> Automated checks cover only a portion of accessibility evaluation. This report is not a WCAG conformance claim.</aside></main></body></html>`;
}

export function renderSarifReport(result: ScanResult): string {
  const rules = groupByRule(result.violations).map((group) => ({
    id: group.ruleId,
    name: group.ruleId,
    shortDescription: { text: group.help },
    ...(group.helpUrl ? { helpUri: group.helpUrl } : {}),
    ...(group.description ? { fullDescription: { text: group.description } } : {}),
    properties: { impact: group.impact, tags: group.tags },
  }));
  const ruleIndex = new Map(rules.map((rule, index) => [rule.id, index]));
  const results = result.violations.flatMap((finding) => finding.occurrences.map((occurrence) => ({
    ruleId: finding.ruleId,
    ...(ruleIndex.has(finding.ruleId) ? { ruleIndex: ruleIndex.get(finding.ruleId) } : {}),
    level: finding.impact === 'critical' || finding.impact === 'serious' ? 'error' : 'warning',
    message: { text: `${finding.help} at ${occurrence.route}${occurrence.stateId !== 'initial' ? ` (state: ${occurrence.stateId})` : ''}` },
    locations: [{ physicalLocation: { artifactLocation: { uri: occurrence.route }, region: { snippet: { text: occurrence.target.join(' → ') } } } }],
    properties: { impact: finding.impact ?? 'unknown', stateId: occurrence.stateId },
  })));
  return `${JSON.stringify({
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{
      tool: { driver: { name: 'Accessibility Repair Agent', informationUri: 'https://www.w3.org/WAI/test-evaluate/', rules } },
      results,
      properties: { scanFingerprint: result.scanFingerprint, target: result.target, status: result.status, pages: result.pages.length, incompleteChecks: result.incomplete.length },
    }],
  }, null, 2)}\n`;
}
