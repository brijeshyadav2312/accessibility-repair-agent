import type { PolicyDefinition, PolicyEvaluation, PolicyIssue, ScanFinding, ScanResult } from './types.js';

export interface PolicyContext {
  changedRoutes?: readonly string[];
  changedComponents?: readonly string[];
}

function baselineFingerprints(policy: PolicyDefinition): Set<string> {
  const baseline = policy.baseline;
  if (!baseline) return new Set();
  return new Set(Array.isArray(baseline) ? baseline : baseline.fingerprints);
}

function inScope(finding: ScanFinding, policy: PolicyDefinition, context: PolicyContext): boolean {
  if (policy.changedScope === 'changed-routes') return context.changedRoutes?.includes(finding.route) ?? true;
  if (policy.changedScope === 'changed-components') return finding.componentHint === undefined || context.changedComponents?.includes(finding.componentHint) === true;
  return true;
}

/** Applies conservative defaults: scan errors and new critical/serious violations fail CI. */
export function evaluatePolicy(result: ScanResult, policy: PolicyDefinition = {}, context: PolicyContext = {}): PolicyEvaluation {
  const failOn = policy.failOn ?? {};
  const impacts = new Set(failOn.impacts ?? ['critical', 'serious']);
  const rules = failOn.rules ? new Set(failOn.rules) : undefined;
  const baseline = baselineFingerprints(policy);
  const failures: PolicyIssue[] = [];
  const warnings: PolicyIssue[] = [];
  const consideredFindings: string[] = [];

  if (policy.maxPages !== undefined && result.pages.length > policy.maxPages) {
    failures.push({ type: 'limit', message: `Scan visited ${result.pages.length} pages; policy allows ${policy.maxPages}.` });
  }
  const shouldFailErrors = failOn.scanErrors ?? true;
  for (const error of result.errors) {
    const issue: PolicyIssue = { type: 'scan-error', message: `${error.code}: ${error.message}`, ...(error.route === undefined ? {} : { route: error.route }) };
    (shouldFailErrors ? failures : warnings).push(issue);
  }
  if ((result.status === 'failed' || result.status === 'partial') && result.errors.length === 0) {
    failures.push({ type: 'scan-error', message: result.status === 'failed' ? 'Scan failed without a recorded error.' : 'Scan completed only partially without a recorded error.' });
  }

  for (const finding of result.violations) {
    if (!inScope(finding, policy, context)) continue;
    consideredFindings.push(finding.fingerprint);
    const isNew = !baseline.has(finding.fingerprint);
    if ((failOn.newOnly || policy.baseline !== undefined) && !isNew) continue;
    if (rules && !rules.has(finding.ruleId)) continue;
    if (!impacts.has(finding.impact ?? 'minor')) continue;
    const issue: PolicyIssue = {
      type: 'finding',
      message: `${finding.ruleId} (${finding.impact ?? 'unknown'}) at ${finding.route}`,
      fingerprint: finding.fingerprint,
      ruleId: finding.ruleId,
      route: finding.route,
    };
    failures.push(issue);
  }
  for (const finding of result.incomplete) {
    if (!inScope(finding, policy, context)) continue;
    const issue: PolicyIssue = { type: 'incomplete', message: `${finding.ruleId} requires manual review at ${finding.route}.`, fingerprint: finding.fingerprint, ruleId: finding.ruleId, route: finding.route };
    (failOn.incomplete ? failures : warnings).push(issue);
  }

  const hasScanError = failures.some((issue) => issue.type === 'scan-error' || issue.type === 'limit');
  const status = hasScanError ? 'error' : failures.length > 0 ? 'fail' : warnings.some((issue) => issue.type === 'incomplete') ? 'manual-review' : 'pass';
  return { status, exitCode: hasScanError ? 2 : failures.length > 0 ? 1 : 0, failures, warnings, consideredFindings };
}
