import { validateUrlSafety, type UrlSafetyPolicy } from './url-safety.js';
import { createFinding } from './fingerprints.js';
import { sha256, stableStringify, uniqueSorted } from './stable.js';
import type { FixturePageInput, FixtureRuleResult, FixtureScanAsyncInput, FixtureScanInput, ScanFinding, ScanResult } from './types.js';

function mergeFinding(existing: ScanFinding, next: ScanFinding): ScanFinding {
  const occurrences = [...existing.occurrences, ...next.occurrences];
  return { ...existing, occurrences };
}

function addRules(findings: Map<string, ScanFinding>, kind: 'violation' | 'incomplete', page: FixturePageInput, rules: FixtureRuleResult[]): void {
  const route = page.url;
  const stateId = page.stateId ?? 'initial';
  for (const rule of rules) {
    for (const node of rule.nodes ?? []) {
      const finding = createFinding(kind, rule, route, stateId, node);
      const previous = findings.get(finding.fingerprint);
      findings.set(finding.fingerprint, previous ? mergeFinding(previous, finding) : finding);
    }
  }
}

function addPasses(passes: Map<string, { ruleId: string; count: number; routes: Set<string> }>, page: FixturePageInput, rules: FixtureRuleResult[]): void {
  for (const rule of rules) {
    const current = passes.get(rule.id) ?? { ruleId: rule.id, count: 0, routes: new Set<string>() };
    current.count += rule.nodes?.length ?? 1;
    current.routes.add(page.url);
    passes.set(rule.id, current);
  }
}

/** Converts axe-shaped fixture data into the stable domain result used by workers, CLIs, and tests. */
export function scanFixture(input: FixtureScanInput): ScanResult {
  const findings = new Map<string, ScanFinding>();
  const passes = new Map<string, { ruleId: string; count: number; routes: Set<string> }>();
  const pages = input.pages.map((page) => {
    const violations = page.violations ?? [];
    const incomplete = page.incomplete ?? [];
    addRules(findings, 'violation', page, violations);
    addRules(findings, 'incomplete', page, incomplete);
    addPasses(passes, page, page.passes ?? []);
    return {
      url: page.url,
      stateId: page.stateId ?? 'initial',
      status: page.status ?? 200,
      violationCount: violations.reduce((sum, rule) => sum + (rule.nodes?.length ?? 0), 0),
      incompleteCount: incomplete.reduce((sum, rule) => sum + (rule.nodes?.length ?? 0), 0),
      passCount: (page.passes ?? []).reduce((sum, rule) => sum + (rule.nodes?.length ?? 0), 0),
    };
  });
  const allFindings = [...findings.values()].sort((left, right) => left.fingerprint.localeCompare(right.fingerprint));
  const violationFindings = allFindings.filter((finding) => finding.kind === 'violation');
  const incompleteFindings = allFindings.filter((finding) => finding.kind === 'incomplete');
  const errors = [...(input.errors ?? [])];
  const metadata = { ...(input.metadata ?? {}) };
  const configHash = input.configHash ?? sha256(stableStringify(input));
  metadata.configHash = configHash;
  const status = input.status ?? (errors.length > 0 ? 'partial' : 'completed');
  return {
    schemaVersion: 1,
    scanFingerprint: `scan_${sha256(stableStringify({ target: input.target, configHash, pages })).slice(0, 32)}`,
    target: input.target,
    status,
    pages,
    findings: allFindings,
    violations: violationFindings,
    incomplete: incompleteFindings,
    passes: [...passes.values()].map((pass) => ({ ruleId: pass.ruleId, count: pass.count, routes: uniqueSorted([...pass.routes]) })).sort((left, right) => left.ruleId.localeCompare(right.ruleId)),
    errors,
    metadata,
  };
}

/** Fixture-friendly async boundary that applies the same URL admission checks as a real worker. */
export async function scanFixtureSafely(input: FixtureScanAsyncInput): Promise<ScanResult> {
  const policy: UrlSafetyPolicy = input.urlPolicy ?? { allowHttp: true, allowLocalhost: true, allowedPorts: [80, 443] };
  const errors = [...(input.errors ?? [])];
  for (const page of input.pages) {
    const result = await validateUrlSafety(page.url, policy);
    if (!result.ok) errors.push({ code: `url-${result.code}`, message: result.message, route: page.url });
  }
  return scanFixture({
    ...input,
    errors,
    ...(errors.length > 0 ? { status: 'partial' as const } : input.status === undefined ? {} : { status: input.status }),
  });
}
