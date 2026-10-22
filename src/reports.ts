import type { PolicyEvaluation, ScanFinding, ScanResult } from './types.js';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character] ?? character);
}

function findingLine(finding: ScanFinding): string {
  return `- **${finding.impact ?? 'unknown'}** \`${finding.ruleId}\` — ${finding.help} (${finding.route})`;
}

export function renderMarkdownReport(result: ScanResult, policy?: PolicyEvaluation): string {
  const lines = [
    '# Accessibility scan report',
    '',
    `- **Target:** ${result.target}`,
    `- **Status:** ${result.status}`,
    `- **Pages:** ${result.pages.length}`,
    `- **Automated violations:** ${result.violations.length}`,
    `- **Manual-review items:** ${result.incomplete.length}`,
    `- **Scan fingerprint:** \`${result.scanFingerprint}\``,
    '',
    '## Automated findings',
    '',
    ...(result.violations.length ? result.violations.map(findingLine) : ['No automated violations were reported.']),
    '',
    '## Needs manual review',
    '',
    ...(result.incomplete.length ? result.incomplete.map(findingLine) : ['No incomplete checks were reported.']),
    '',
    '## Scan errors',
    '',
    ...(result.errors.length ? result.errors.map((error) => `- **${error.code}** — ${error.message}`) : ['No scan errors were reported.']),
    '',
    ...(policy ? ['## CI policy', '', `- **Status:** ${policy.status}`, `- **Exit code:** ${policy.exitCode}`, ...policy.failures.map((issue) => `- **Failure:** ${issue.message}`), ...policy.warnings.map((issue) => `- **Warning:** ${issue.message}`), ''] : []),
    '## Limitations',
    '',
    'Automated checks cover only a portion of accessibility evaluation. This report is not a WCAG conformance claim; keyboard, focus, screen-reader, content, and task-based review may still be required.',
    '',
  ];
  return lines.join('\n');
}

export function renderHtmlReport(result: ScanResult, policy?: PolicyEvaluation): string {
  const findings = result.violations.map((finding) => `<li><strong>${escapeHtml(finding.impact ?? 'unknown')}</strong> <code>${escapeHtml(finding.ruleId)}</code> — ${escapeHtml(finding.help)} <small>${escapeHtml(finding.route)}</small></li>`).join('');
  const incomplete = result.incomplete.map((finding) => `<li><code>${escapeHtml(finding.ruleId)}</code> — ${escapeHtml(finding.help)} <small>${escapeHtml(finding.route)}</small></li>`).join('');
  const policyBlock = policy ? `<p><strong>CI policy:</strong> ${escapeHtml(policy.status)} (exit ${policy.exitCode})</p>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Accessibility scan report</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:56rem;margin:2rem auto;padding:0 1rem;color:#17242d}li{margin:.65rem 0}code{background:#eef3f3;padding:.1rem .3rem}small{color:#52636c}aside{background:#fff7df;padding:1rem;border-left:4px solid #996000}</style></head><body><main><h1>Accessibility scan report</h1><p><strong>Target:</strong> ${escapeHtml(result.target)}</p><p><strong>Status:</strong> ${escapeHtml(result.status)} · <strong>Pages:</strong> ${result.pages.length} · <strong>Violations:</strong> ${result.violations.length} · <strong>Manual review:</strong> ${result.incomplete.length}</p>${policyBlock}<h2>Automated findings</h2><ul>${findings || '<li>No automated violations were reported.</li>'}</ul><h2>Needs manual review</h2><ul>${incomplete || '<li>No incomplete checks were reported.</li>'}</ul><aside><strong>Limitations:</strong> Automated checks cover only a portion of accessibility evaluation. This report is not a WCAG conformance claim.</aside></main></body></html>`;
}

export function renderSarifReport(result: ScanResult): string {
  const results = result.violations.map((finding) => ({
    ruleId: finding.ruleId,
    level: finding.impact === 'critical' || finding.impact === 'serious' ? 'error' : 'warning',
    message: { text: `${finding.help} at ${finding.route}` },
    locations: [{ physicalLocation: { artifactLocation: { uri: finding.route }, region: { snippet: { text: finding.target.join(' → ') } } } }],
  }));
  return `${JSON.stringify({
    version: '2.1.0',
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    runs: [{ tool: { driver: { name: 'Accessibility Repair Agent', informationUri: 'https://www.w3.org/WAI/test-evaluate/' } }, results }],
  }, null, 2)}\n`;
}
