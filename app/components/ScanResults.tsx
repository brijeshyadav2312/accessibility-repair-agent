"use client";

import type { ScanResult } from "../../src/types";
import type { ScanScope } from "./ScanForm";
import FindingCard, { type Finding } from "./FindingCard";

const SCOPE_LABELS: Record<ScanScope, string> = {
  page: "Single page",
  site: "Same-origin sample",
  flow: "Interactive flow",
};

const MANUAL_CHECKS_FALLBACK = [
  {
    id: "keyboard-focus",
    title: "Keyboard focus order",
    description:
      "A person should be able to complete the primary task with a keyboard and see where focus is at every step.",
    reference: "WCAG 2.4.3 · Focus Order",
  },
  {
    id: "alt-text-review",
    title: "Meaningful alternative text",
    description:
      "A human needs to confirm whether the image alternative communicates the intended meaning in context.",
    reference: "WCAG 1.1.1 · Non-text Content",
  },
];

interface ScanResultsProps {
  result: ScanResult;
  scanUrl: string;
  scanScope: ScanScope;
  onReset: () => void;
}

export default function ScanResults({
  result,
  scanUrl,
  scanScope,
  onReset,
}: ScanResultsProps) {
  const findings: Finding[] = result.violations.map((v) => ({
    id: v.fingerprint,
    severity:
      v.impact === "critical" || v.impact === "serious"
        ? "High"
        : v.impact === "moderate"
        ? "Medium"
        : "Low",
    rule: v.ruleId,
    title: v.help,
    description: v.description || v.help,
    wcag:
      v.tags.filter((t) => t.startsWith("wcag")).join(" · ") ||
      "WCAG reference in rule metadata",
    target: v.target.join(" → "),
    route: v.route,
  }));

  const highCount = result.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious"
  ).length;

  const manualItems = result.incomplete.length
    ? result.incomplete.map((c) => ({
        id: c.fingerprint,
        title: c.help,
        description:
          c.description || "axe could not determine this result with confidence.",
        reference: `${c.ruleId} · ${c.route}`,
      }))
    : MANUAL_CHECKS_FALLBACK;

  return (
    <section className="results-section" aria-labelledby="results-title">
      <div className="results-header">
        <div>
          <p className="eyebrow">Scan results</p>
          <h2 id="results-title">Review findings for {scanUrl}</h2>
          <p className="results-meta">
            <span className="status-dot" aria-hidden="true" />
            Scan complete · {SCOPE_LABELS[scanScope]} ·{" "}
            {result.metadata.browser ?? "chromium"}
          </p>
        </div>
        <button
          className="secondary-button"
          type="button"
          onClick={onReset}
          aria-label="Discard current results and run another scan"
        >
          Run another scan
        </button>
      </div>

      <div className="demo-disclosure live-disclosure" id="about-demo">
        <strong>Live scan evidence.</strong> This result was produced by
        Playwright and axe-core. Automated checks cover only part of WCAG
        evaluation; incomplete results still require human review.
      </div>

      {/* Summary */}
      <div className="summary-grid" aria-label="Scan summary">
        <div className="summary-card summary-total">
          <span className="summary-label">Automated findings</span>
          <strong aria-label={`${result.violations.length} automated findings`}>
            {result.violations.length}
          </strong>
          <span>
            {result.pages.length} scanned page
            {result.pages.length === 1 ? "" : "s"}
          </span>
        </div>
        <div className="summary-card summary-high">
          <span className="summary-label">High severity</span>
          <strong aria-label={`${highCount} high severity findings`}>
            {highCount}
          </strong>
          <span>Needs prompt attention</span>
        </div>
        <div className="summary-card summary-manual">
          <span className="summary-label">Manual review</span>
          <strong
            aria-label={`${result.incomplete.length} items need manual review`}
          >
            {result.incomplete.length}
          </strong>
          <span>Not proven by automation</span>
        </div>
      </div>

      {/* Findings + manual review */}
      <div className="results-grid">
        <div>
          <div className="list-heading">
            <div>
              <h3>Automated findings</h3>
              <p>Likely barriers reported by the live axe-core scan.</p>
            </div>
            <span className="count-label" aria-live="polite">
              {findings.length} finding{findings.length === 1 ? "" : "s"}
            </span>
          </div>

          <div className="finding-list" aria-label="List of accessibility findings">
            {findings.length === 0 ? (
              <div className="no-findings" role="status">
                <span className="no-findings-icon" aria-hidden="true">✓</span>
                <div>
                  <strong>No automated violations found</strong>
                  <p>
                    axe-core detected no definite barriers on this page. Manual
                    review items still require human judgment.
                  </p>
                </div>
              </div>
            ) : (
              findings.map((f) => <FindingCard key={f.id} finding={f} />)
            )}
          </div>
        </div>

        <aside
          className="manual-review-panel"
          aria-labelledby="manual-review-title"
        >
          <div className="manual-heading">
            <span className="manual-icon" aria-hidden="true">
              ?
            </span>
            <div>
              <h3 id="manual-review-title">Needs manual review</h3>
              <p>Automation cannot establish these outcomes alone.</p>
            </div>
          </div>
          <div className="manual-list">
            {manualItems.map((item) => (
              <article className="manual-item" key={item.id}>
                <h4>{item.title}</h4>
                <p>{item.description}</p>
                <span>{item.reference}</span>
              </article>
            ))}
          </div>
          <p className="manual-footnote">
            Manual review is part of responsible accessibility testing. It is
            not a failed automated check.
          </p>
        </aside>
      </div>
    </section>
  );
}
