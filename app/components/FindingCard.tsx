"use client";

export type Finding = {
  id: string;
  severity: "High" | "Medium" | "Low";
  rule: string;
  title: string;
  description: string;
  wcag: string;
  target: string;
  route: string;
};

const SEVERITY_ICONS: Record<Finding["severity"], string> = {
  High: "▲",
  Medium: "■",
  Low: "●",
};

interface FindingCardProps {
  finding: Finding;
}

export default function FindingCard({ finding }: FindingCardProps) {
  return (
    <article className="finding-card">
      <div className="finding-topline">
        <span
          className={`severity severity-${finding.severity.toLowerCase()}`}
          aria-label={`${finding.severity} severity`}
        >
          <span aria-hidden="true">{SEVERITY_ICONS[finding.severity]}</span>{" "}
          {finding.severity} severity
        </span>
        <code aria-label={`Rule: ${finding.rule}`}>{finding.rule}</code>
      </div>
      <h4>{finding.title}</h4>
      <p>{finding.description}</p>
      <dl className="finding-details">
        <div>
          <dt>WCAG reference</dt>
          <dd>{finding.wcag}</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>
            <code>{finding.target}</code>{" "}
            <span className="muted">on {finding.route}</span>
          </dd>
        </div>
      </dl>
    </article>
  );
}
