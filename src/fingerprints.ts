import { normalizeUrl } from './url-safety.js';
import { sha256, stableStringify } from './stable.js';
import type { FindingKind, FixtureNode, FixtureRuleResult, ScanFinding } from './types.js';

function normalizeTarget(target: string): string {
  return target
    .replace(/\s+/g, ' ')
    .replace(/\[\s+/g, '[')
    .replace(/\s+\]/g, ']')
    .trim();
}

export function normalizeTargets(targets: readonly string[]): string[] {
  return [...new Set(targets.map(normalizeTarget))].sort((left, right) => left.localeCompare(right));
}

export function findingIdentity(input: {
  kind: FindingKind;
  ruleId: string;
  route: string;
  stateId?: string;
  target: readonly string[];
  componentHint?: string;
}): string {
  const semanticIdentity = {
    kind: input.kind,
    ruleId: input.ruleId.trim().toLowerCase(),
    route: normalizeUrl(input.route),
    stateId: (input.stateId ?? 'initial').trim() || 'initial',
    target: normalizeTargets(input.target),
    componentHint: input.componentHint?.trim() || undefined,
  };
  return `fnd_${sha256(stableStringify(semanticIdentity)).slice(0, 32)}`;
}

export function nodeTarget(node: FixtureNode): string[] {
  return Array.isArray(node.target) ? node.target : [node.target];
}

export function createFinding(kind: FindingKind, rule: FixtureRuleResult, route: string, stateId: string, node: FixtureNode): ScanFinding {
  const target = normalizeTargets(nodeTarget(node));
  const fingerprint = findingIdentity({
    kind,
    ruleId: rule.id,
    route,
    stateId,
    target,
    ...(rule.componentHint === undefined ? {} : { componentHint: rule.componentHint }),
  });
  return {
    fingerprint,
    kind,
    ruleId: rule.id,
    impact: rule.impact ?? null,
    tags: [...new Set(rule.tags ?? [])].sort(),
    help: rule.help ?? rule.id,
    ...(rule.helpUrl === undefined ? {} : { helpUrl: rule.helpUrl }),
    ...(rule.description === undefined ? {} : { description: rule.description }),
    route,
    stateId,
    target,
    ...(rule.componentHint === undefined ? {} : { componentHint: rule.componentHint }),
    occurrences: [{
      route,
      stateId,
      target,
      ...(node.html === undefined ? {} : { html: node.html }),
      ...(node.failureSummary === undefined ? {} : { failureSummary: node.failureSummary }),
    }],
  };
}
