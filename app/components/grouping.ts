import type { ScanFinding } from "../../src/types";
import { wcagReferences, type WcagReference } from "./wcag";

export type Severity = "Critical" | "Serious" | "Moderate" | "Minor" | "Unknown";

export const SEVERITY_ORDER: readonly Severity[] = [
  "Critical",
  "Serious",
  "Moderate",
  "Minor",
  "Unknown",
];

const RANK: Record<Severity, number> = {
  Critical: 0,
  Serious: 1,
  Moderate: 2,
  Minor: 3,
  Unknown: 4,
};

export function severityOf(impact: string | null): Severity {
  switch (impact) {
    case "critical":
      return "Critical";
    case "serious":
      return "Serious";
    case "moderate":
      return "Moderate";
    case "minor":
      return "Minor";
    default:
      return "Unknown";
  }
}

export interface EvidenceItem {
  key: string;
  target: string;
  route: string;
  stateId: string;
  html?: string;
  failureSummary?: string;
}

export interface IssueGroup {
  ruleId: string;
  impact: string;
  severity: Severity;
  title: string;
  description: string;
  helpUrl?: string;
  wcagRefs: WcagReference[];
  elements: EvidenceItem[];
  routes: string[];
}

/** Long URLs are hard to scan in a list; show the path and keep the full URL. */
export function routeLabel(route: string): string {
  try {
    const url = new URL(route);
    const path = `${url.pathname}${url.search}`;
    return path === "" ? "/" : path;
  } catch {
    return route;
  }
}

function mergeReferences(
  existing: WcagReference[],
  incoming: WcagReference[]
): WcagReference[] {
  if (incoming.length === 0) return existing;
  const byCriterion = new Map(existing.map((reference) => [reference.criterion, reference]));
  for (const reference of incoming) {
    const current = byCriterion.get(reference.criterion);
    if (!current) {
      byCriterion.set(reference.criterion, reference);
      continue;
    }
    const levels = [...new Set([...current.levels, ...reference.levels])];
    byCriterion.set(reference.criterion, { ...current, levels });
  }
  return [...byCriterion.values()].sort((left, right) =>
    left.criterion.localeCompare(right.criterion, undefined, { numeric: true })
  );
}

/**
 * Collapse findings that share a rule into a single reviewable card.
 *
 * axe emits one finding per (rule, element, route). A page with twelve
 * low-contrast elements therefore produced twelve identical-looking cards.
 * Grouping by rule keeps the rule, WCAG mapping, and guidance in one place
 * while every affected element remains available as evidence.
 */
export function groupFindings(findings: readonly ScanFinding[]): IssueGroup[] {
  const groups = new Map<string, IssueGroup>();
  const seenElements = new Map<string, Set<string>>();

  for (const finding of findings) {
    const severity = severityOf(finding.impact);
    const occurrences = finding.occurrences.length
      ? finding.occurrences
      : [
          {
            route: finding.route,
            stateId: finding.stateId,
            target: finding.target,
          },
        ];

    let group = groups.get(finding.ruleId);
    if (!group) {
      group = {
        ruleId: finding.ruleId,
        impact: finding.impact ?? "unknown",
        severity,
        title: finding.help,
        description: finding.description || finding.help,
        ...(finding.helpUrl ? { helpUrl: finding.helpUrl } : {}),
        wcagRefs: wcagReferences(finding.tags),
        elements: [],
        routes: [],
      };
      groups.set(finding.ruleId, group);
      seenElements.set(finding.ruleId, new Set());
    }

    if (RANK[severity] < RANK[group.severity]) {
      group.severity = severity;
      group.impact = finding.impact ?? group.impact;
    }
    group.wcagRefs = mergeReferences(group.wcagRefs, wcagReferences(finding.tags));

    const seen = seenElements.get(finding.ruleId)!;
    for (const occurrence of occurrences) {
      const target = occurrence.target.join(" → ");
      const key = `${occurrence.route}|${occurrence.stateId}|${target}`;
      if (seen.has(key)) continue;
      seen.add(key);
      group.elements.push({
        key,
        target,
        route: occurrence.route,
        stateId: occurrence.stateId,
        ...(occurrence.html ? { html: occurrence.html } : {}),
        ...(occurrence.failureSummary ? { failureSummary: occurrence.failureSummary } : {}),
      });
    }
  }

  const result = [...groups.values()];
  for (const group of result) {
    group.routes = [...new Set(group.elements.map((element) => element.route))];
  }
  result.sort(
    (left, right) =>
      RANK[left.severity] - RANK[right.severity] ||
      right.elements.length - left.elements.length ||
      left.ruleId.localeCompare(right.ruleId)
  );
  return result;
}

export function severityCounts(groups: readonly IssueGroup[]): Record<Severity, number> {
  const counts: Record<Severity, number> = {
    Critical: 0,
    Serious: 0,
    Moderate: 0,
    Minor: 0,
    Unknown: 0,
  };
  for (const group of groups) counts[group.severity] += group.elements.length;
  return counts;
}

export function elementCount(groups: readonly IssueGroup[]): number {
  return groups.reduce((total, group) => total + group.elements.length, 0);
}
