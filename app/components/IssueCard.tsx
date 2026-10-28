"use client";

import { useState } from "react";
import Icon from "./Icon";
import { fixReasons, remediationFor } from "./remediation";
import { routeLabel, type IssueGroup } from "./grouping";

const INITIAL_ELEMENTS = 4;

interface IssueCardProps {
  issue: IssueGroup;
}

export default function IssueCard({ issue }: IssueCardProps) {
  const [showAll, setShowAll] = useState(false);
  const total = issue.elements.length;
  const visible = showAll ? issue.elements : issue.elements.slice(0, INITIAL_ELEMENTS);
  const hidden = total - visible.length;
  const guidance = remediationFor(issue.ruleId);
  const reasons = fixReasons(
    issue.elements.find((element) => element.failureSummary)?.failureSummary
  );
  const routeCount = issue.routes.length;

  return (
    <article className="issue-card">
      <div className="issue-head">
        <span className={`sev sev--${issue.severity.toLowerCase()}`}>
          <span className="sev-dot" aria-hidden="true" />
          {issue.severity}
          <span className="sr-only"> impact</span>
        </span>
        <span className="issue-count">
          {total} element{total === 1 ? "" : "s"}
        </span>
        <code className="issue-rule">
          <span className="sr-only">Rule: </span>
          {issue.ruleId}
        </code>
      </div>

      <h4 className="issue-title">{issue.title}</h4>
      <p className="issue-desc">{issue.description}</p>

      {issue.wcagRefs.length ? (
        <ul className="wcag-chips">
          {issue.wcagRefs.map((reference) => (
            <li className="wcag-chip" key={reference.criterion}>
              <span className="wcag-chip-sc">SC {reference.criterion}</span>
              {reference.name ? (
                <span className="wcag-chip-name">{reference.name}</span>
              ) : null}
              {reference.levels.length ? (
                <span className="wcag-chip-level">{reference.levels.join("/")}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="issue-facts">
        <span>
          <Icon name="route" size={14} />
          {routeCount} route{routeCount === 1 ? "" : "s"}
        </span>
        <span>
          <Icon name="shield" size={14} />
          axe impact: {issue.impact}
        </span>
      </div>

      <details className="disclosure">
        <summary>
          <Icon name="code" size={15} />
          <span>Affected elements</span>
          <span className="disclosure-badge">{total}</span>
        </summary>
        <ol className="evidence-list">
          {visible.map((element) => (
            <li className="evidence-item" key={element.key}>
              <div className="evidence-head">
                <code className="evidence-selector">{element.target}</code>
                <span className="evidence-route" title={element.route}>
                  {routeLabel(element.route)}
                </span>
                {element.stateId && element.stateId !== "initial" ? (
                  <span className="mini-chip">state: {element.stateId}</span>
                ) : null}
              </div>
              {element.html ? (
                <pre className="evidence-pre" tabIndex={0}>
                  <code>{element.html}</code>
                </pre>
              ) : null}
              {element.failureSummary ? (
                <p className="evidence-note">{element.failureSummary}</p>
              ) : null}
            </li>
          ))}
        </ol>
        {hidden > 0 ? (
          <button
            className="text-button disclosure-more"
            type="button"
            onClick={() => setShowAll(true)}
          >
            Show the remaining {hidden} element{hidden === 1 ? "" : "s"}
          </button>
        ) : null}
      </details>

      <details className="disclosure">
        <summary>
          <Icon name="wrench" size={15} />
          <span>How to fix</span>
        </summary>
        <div className="fix-body">
          <p>
            {guidance ??
              "axe lists the exact conditions that failed below. Fix each one, then re-run the scan to confirm the rule passes."}
          </p>
          {reasons.length ? (
            <>
              <p className="fix-label">Reported by axe-core</p>
              <ul className="fix-list">
                {reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            </>
          ) : null}
          {issue.helpUrl ? (
            <a
              className="doc-link"
              href={issue.helpUrl}
              target="_blank"
              rel="noreferrer"
            >
              Rule documentation
              <Icon name="external" size={13} />
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          ) : null}
        </div>
      </details>
    </article>
  );
}
