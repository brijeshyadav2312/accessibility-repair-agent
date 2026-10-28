"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CrawlManifest, CrawlResult, ScanResult } from "../../src/types";
import { conformanceLabel, type ConformanceLevel } from "../../src/wcag-levels";
import type { ScanScope } from "./ScanForm";
import IssueCard from "./IssueCard";
import Icon from "./Icon";
import {
  elementCount,
  groupFindings,
  routeLabel,
  severityCounts,
  SEVERITY_ORDER,
  type Severity,
} from "./grouping";

const SCOPE_LABELS: Record<ScanScope, string> = {
  page: "Single page",
  site: "Same-origin sample",
  flow: "Interactive flow",
};

interface FlowAction {
  index: number;
  type: string;
  status: string;
  stateId?: string;
  route?: string;
  locatorStrategy?: string;
  error?: { code?: string; message: string };
}

interface FlowManifest {
  status?: string;
  navigationCount?: number;
  flowId?: string;
  flowVersion?: number;
  actions?: FlowAction[];
  errors?: Array<{ code?: string; message: string }>;
}

type ExtendedResult = ScanResult & {
  manifest?: CrawlManifest | FlowManifest;
  checkpoints?: ScanResult[];
  limits?: CrawlResult["limits"];
};

interface ScanResultsProps {
  result: ScanResult;
  scanUrl: string;
  scanScope: ScanScope;
  scanLevel: ConformanceLevel;
  jobId?: string;
  onReset: () => void;
}

function isCrawlManifest(
  manifest: CrawlManifest | FlowManifest | undefined
): manifest is CrawlManifest {
  return Boolean(manifest && Array.isArray((manifest as CrawlManifest).entries));
}

function isFlowManifest(
  manifest: CrawlManifest | FlowManifest | undefined
): manifest is FlowManifest {
  return Boolean(manifest && Array.isArray((manifest as FlowManifest).actions));
}

/** Playwright can include ANSI colour escapes in error text. */
function cleanMessage(value: string): string {
  return value
    .replace(/%1B\[[0-9;]*m/g, "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .trim();
}

const SEVERITY_LABELS: Record<Severity, string> = {
  Critical: "Critical",
  Serious: "Serious",
  Moderate: "Moderate",
  Minor: "Minor",
  Unknown: "Unrated",
};

const METADATA_LABELS: Record<string, string> = {
  scanner: "Scanner",
  browser: "Browser",
  axeTags: "axe rule tags",
  viewport: "Viewport",
  screenshotBytes: "Screenshot size (bytes)",
  configHash: "Configuration hash",
  scannedPages: "Pages scanned",
  skippedPages: "Pages skipped",
  failedPages: "Pages failed",
  maxPages: "Page limit",
  maxDepth: "Depth limit",
  maxDurationMs: "Duration limit (ms)",
  maxResponseBytes: "Response size limit (bytes)",
  concurrency: "Concurrency",
  flowId: "Flow",
  flowVersion: "Flow version",
  flowCheckpoints: "Flow checkpoints",
  scanStartedAt: "Scan started",
  scanCompletedAt: "Scan completed",
  scanDurationMs: "Scan duration (ms)",
};

/** Turn an arbitrary metadata key into a readable label without hiding it. */
function metadataLabel(key: string): string {
  if (METADATA_LABELS[key]) return METADATA_LABELS[key];
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (character) => character.toUpperCase());
}

export default function ScanResults({
  result,
  scanUrl,
  scanScope,
  scanLevel,
  jobId,
  onReset,
}: ScanResultsProps) {
  const extended = result as ExtendedResult;
  const [query, setQuery] = useState("");
  const [severityFilter, setSeverityFilter] = useState<"all" | Severity>("all");
  const [routeFilter, setRouteFilter] = useState("all");
  const exportMenuRef = useRef<HTMLDetailsElement>(null);

  // Native <details> does not dismiss on outside click or Escape. A menu should.
  useEffect(() => {
    const menu = exportMenuRef.current;
    if (!menu) return;
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !menu.open) return;
      menu.open = false;
      menu.querySelector("summary")?.focus();
    };
    document.addEventListener("mousedown", closeOnOutsideClick);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeOnOutsideClick);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);

  const issues = useMemo(() => groupFindings(result.violations), [result]);
  const manual = useMemo(() => groupFindings(result.incomplete), [result]);
  const counts = useMemo(() => severityCounts(issues), [issues]);
  const totalElements = elementCount(issues);
  const totalRules = issues.length;
  const pages = result.pages?.length ?? 0;
  const routes = useMemo(
    () => [...new Set(issues.flatMap((issue) => issue.routes))],
    [issues]
  );

  const filtersActive =
    query.trim().length > 0 || severityFilter !== "all" || routeFilter !== "all";

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return issues.filter((issue) => {
      if (severityFilter !== "all" && issue.severity !== severityFilter) return false;
      if (routeFilter !== "all" && !issue.routes.includes(routeFilter)) return false;
      if (!needle) return true;
      return [
        issue.ruleId,
        issue.title,
        issue.description,
        ...issue.routes,
        ...issue.elements.map((element) => element.target),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle);
    });
  }, [issues, query, severityFilter, routeFilter]);

  const crawlManifest = isCrawlManifest(extended.manifest) ? extended.manifest : undefined;
  const flowManifest = isFlowManifest(extended.manifest) ? extended.manifest : undefined;
  const checkpoints = extended.checkpoints ?? [];
  const flowActions = flowManifest?.actions ?? [];
  // The manifest repeats action failures at the flow level. Show those inline
  // and only list flow-level errors that are not already visible per action.
  const actionErrorMessages = new Set(
    flowActions.map((action) => action.error?.message).filter(Boolean)
  );
  const flowLevelErrors = (flowManifest?.errors ?? []).filter(
    (error) => !actionErrorMessages.has(error.message)
  );
  const screenshot = extended.artifacts?.screenshotDataUrl;

  const tone =
    result.status === "partial" ? "warning" : result.status === "failed" ? "danger" : "success";
  const statusLabel =
    result.status === "partial"
      ? "Partial scan"
      : result.status === "failed"
        ? "Scan failed"
        : "Scan complete";
  const statusDescription =
    result.status === "partial"
      ? "Some routes could not be scanned. Treat the coverage below as a sample, not a full-site result."
      : result.status === "failed"
        ? "The scan did not finish. Findings shown here may be incomplete."
        : null;

  const severitySummary = SEVERITY_ORDER.filter((severity) => counts[severity] > 0)
    .map((severity) => `${counts[severity]} ${SEVERITY_LABELS[severity].toLowerCase()}`)
    .join(", ");
  const barLabel = totalElements
    ? `Affected elements by impact: ${severitySummary}`
    : "No affected elements";

  const metadataEntries = Object.entries(result.metadata ?? {});
  const browser = String(result.metadata?.browser ?? "chromium");

  return (
    <section className="report" aria-labelledby="report-title">
      <header className="report-head">
        <div className="report-title-block">
          <p className="eyebrow">Accessibility report</p>
          <h2 id="report-title" tabIndex={-1}>
            {statusLabel}
          </h2>
          <p className="report-target">
            <Icon name="globe" size={15} />
            <span>{result.target || scanUrl}</span>
          </p>
          <div className="report-chips">
            <span className={`chip chip--${tone}`}>{statusLabel}</span>
            <span className="chip">{SCOPE_LABELS[scanScope]}</span>
            <span className="chip chip--level">{conformanceLabel(scanLevel)}</span>
            <span className="chip">{browser}</span>
            <span className="chip">
              {pages} page{pages === 1 ? "" : "s"}
            </span>
          </div>
        </div>

        <div className="report-actions">
          {jobId ? (
            <details className="export-menu" ref={exportMenuRef}>
              <summary className="button button--secondary">
                <Icon name="download" size={15} />
                Export
                <Icon name="chevron-down" size={13} />
              </summary>
              <div
                className="export-menu-list"
                onClick={() => {
                  if (exportMenuRef.current) exportMenuRef.current.open = false;
                }}
              >
                <a href={`/api/scans/${jobId}/report?format=markdown`} download>
                  Markdown <span>.md</span>
                </a>
                <a href={`/api/scans/${jobId}/report?format=html`} download>
                  HTML <span>.html</span>
                </a>
                <a href={`/api/scans/${jobId}/report?format=json`} download>
                  JSON <span>.json</span>
                </a>
                <a href={`/api/scans/${jobId}/report?format=sarif`} download>
                  SARIF <span>.sarif</span>
                </a>
              </div>
            </details>
          ) : null}
          <button className="button button--secondary" type="button" onClick={onReset}>
            <Icon name="scan" size={15} />
            New scan
          </button>
        </div>
      </header>

      {result.status !== "completed" || result.errors.length > 0 ? (
        <section className={`alert-panel alert-panel--${tone}`} aria-labelledby="alert-title">
          <Icon name="alert" size={18} />
          <div>
            <h3 id="alert-title">
              {statusLabel}
              {result.errors.length
                ? ` · ${result.errors.length} warning${result.errors.length === 1 ? "" : "s"}`
                : ""}
            </h3>
            {statusDescription ? <p>{statusDescription}</p> : null}
            {result.errors.length ? (
              <ul className="alert-list">
                {result.errors.map((error, index) => (
                  <li key={`${error.code}-${index}`}>
                    <strong>{error.code}</strong> {cleanMessage(error.message)}
                    {error.route ? <span className="muted"> · {error.route}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      ) : null}

      <section className="overview" aria-labelledby="overview-title">
        <h3 className="sr-only" id="overview-title">
          Findings by impact
        </h3>
        <div className="metric-grid">
          {(["Critical", "Serious", "Moderate", "Minor"] as const).map((severity) => (
            <div className={`metric-card metric-card--${severity.toLowerCase()}`} key={severity}>
              <span className="metric-label">{severity}</span>
              <strong className="metric-value">{counts[severity]}</strong>
              <span className="metric-sub">
                element{counts[severity] === 1 ? "" : "s"}
              </span>
            </div>
          ))}
          <div className="metric-card metric-card--rules">
            <span className="metric-label">Rules failed</span>
            <strong className="metric-value">{totalRules}</strong>
            <span className="metric-sub">{result.passes.length} rules passed</span>
          </div>
        </div>

        <div className="overview-bar">
          <div className="severity-bar" role="img" aria-label={barLabel}>
            {totalElements
              ? SEVERITY_ORDER.filter((severity) => counts[severity] > 0).map((severity) => (
                  <span
                    className={`sev-seg sev-seg--${severity.toLowerCase()}`}
                    key={severity}
                    style={{ flexGrow: counts[severity] }}
                  />
                ))
              : null}
          </div>
          <p className="overview-note">
            {totalElements} affected element{totalElements === 1 ? "" : "s"} across{" "}
            {totalRules} rule{totalRules === 1 ? "" : "s"} · {manual.length} manual check
            {manual.length === 1 ? "" : "s"}
          </p>
        </div>
      </section>

      <section className="issues-section" aria-labelledby="issues-title">
        <div className="section-head">
          <div>
            <h3 id="issues-title">Automated findings</h3>
            <p>One card per rule. Expand it for element evidence and fix guidance.</p>
          </div>
          <span className="count-badge">
            {totalRules} rule{totalRules === 1 ? "" : "s"}
          </span>
        </div>

        {totalRules > 0 ? (
          <div className="toolbar">
            <div className="search-field">
              <Icon name="search" size={16} />
              <label className="sr-only" htmlFor="issue-search">
                Search findings
              </label>
              <input
                id="issue-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search rule, element, or route"
                aria-controls="issue-list"
              />
              {query ? (
                <button
                  type="button"
                  className="search-clear-btn"
                  onClick={() => setQuery("")}
                  title="Clear search text"
                  aria-label="Clear search text"
                >
                  <Icon name="close" size={13} />
                </button>
              ) : null}
            </div>
            <div className="filter-field">
              <label htmlFor="severity-filter">Impact</label>
              <span className="select-wrap">
                <select
                  id="severity-filter"
                  value={severityFilter}
                  onChange={(event) =>
                    setSeverityFilter(event.target.value as "all" | Severity)
                  }
                >
                  <option value="all">All impacts</option>
                  {SEVERITY_ORDER.map((severity) => (
                    <option value={severity} key={severity}>
                      {SEVERITY_LABELS[severity]}
                    </option>
                  ))}
                </select>
                <Icon name="chevron-down" size={14} className="select-chevron" />
              </span>
            </div>
            {routes.length > 1 ? (
              <div className="filter-field filter-field--route">
                <label htmlFor="route-filter">Route</label>
                <span className="select-wrap">
                  <select
                    id="route-filter"
                    value={routeFilter}
                    onChange={(event) => setRouteFilter(event.target.value)}
                  >
                    <option value="all">All routes</option>
                    {routes.map((route) => (
                      <option value={route} key={route}>
                        {route}
                      </option>
                    ))}
                  </select>
                  <Icon name="chevron-down" size={14} className="select-chevron" />
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {totalRules > 0 ? (
          filtersActive ? (
            <div className="active-filters-bar" role="region" aria-label="Active filters">
              <div className="active-filter-tags">
                <span className="active-filters-label">
                  <Icon name="filter" size={13} />
                  <span>Active filters:</span>
                </span>
                {severityFilter !== "all" ? (
                  <button
                    type="button"
                    className={`filter-chip filter-chip--${severityFilter.toLowerCase()}`}
                    onClick={() => setSeverityFilter("all")}
                    title={`Remove ${severityFilter} impact filter`}
                    aria-label={`Remove ${severityFilter} impact filter`}
                  >
                    <span>Impact: <strong>{SEVERITY_LABELS[severityFilter]}</strong></span>
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
                {routeFilter !== "all" ? (
                  <button
                    type="button"
                    className="filter-chip"
                    onClick={() => setRouteFilter("all")}
                    title="Remove route filter"
                    aria-label={`Remove route filter ${routeFilter}`}
                  >
                    <span>Route: <strong>{routeLabel(routeFilter)}</strong></span>
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
                {query.trim().length > 0 ? (
                  <button
                    type="button"
                    className="filter-chip"
                    onClick={() => setQuery("")}
                    title="Remove search query"
                    aria-label={`Remove search filter ${query.trim()}`}
                  >
                    <span>Search: <strong>&ldquo;{query.trim()}&rdquo;</strong></span>
                    <Icon name="close" size={12} />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="clear-all-filters-btn"
                  onClick={() => {
                    setQuery("");
                    setSeverityFilter("all");
                    setRouteFilter("all");
                  }}
                >
                  Clear all
                </button>
              </div>
              <p className="result-count" role="status" aria-live="polite">
                Showing <strong>{filtered.length}</strong> of {totalRules} rules
              </p>
            </div>
          ) : (
            <div className="filter-summary-bar">
              <p className="result-count" role="status" aria-live="polite">
                Showing all <strong>{totalRules}</strong> rules · {totalElements} element{totalElements === 1 ? "" : "s"} affected
              </p>
            </div>
          )
        ) : null}

        <div className="issue-list" id="issue-list">
          {totalRules === 0 ? (
            <div className="empty-panel empty-panel--success" role="status">
              <span className="empty-panel-icon" aria-hidden="true">
                <Icon name="check" size={18} />
              </span>
              <div>
                <strong>No automated violations at this level</strong>
                <p>
                  axe-core found no definite barriers for the selected conformance
                  level. Manual checks still need a human pass.
                </p>
              </div>
            </div>
          ) : filtered.length === 0 ? (
            <div className="empty-panel" role="status">
              <span className="empty-panel-icon" aria-hidden="true">
                <Icon name="search" size={18} />
              </span>
              <div>
                <strong>No rules match these filters</strong>
                <p>Try adjusting your search query, impact, or route filter.</p>
                <button
                  type="button"
                  className="button button--secondary button--sm empty-reset-btn"
                  onClick={() => {
                    setQuery("");
                    setSeverityFilter("all");
                    setRouteFilter("all");
                  }}
                >
                  <Icon name="close" size={13} />
                  Reset all filters
                </button>
              </div>
            </div>
          ) : (
            filtered.map((issue) => <IssueCard key={issue.ruleId} issue={issue} />)
          )}
        </div>
      </section>

      <section className="panel" aria-labelledby="manual-title">
        <div className="panel-head">
          <div>
            <h3 id="manual-title">Manual review</h3>
            <p>Automated checks could not settle these. Confirm them by hand.</p>
          </div>
          <span className={`count-badge ${manual.length ? "count-badge--warn" : ""}`}>
            {manual.length} rule{manual.length === 1 ? "" : "s"}
          </span>
        </div>

        {manual.length ? (
          <ul className="manual-list">
            {manual.map((item) => (
              <li className="manual-item" key={item.ruleId}>
                <div className="manual-row">
                  <div className="manual-main">
                    <code>{item.ruleId}</code>
                    <span>{item.title}</span>
                  </div>
                  <div className="manual-meta">
                    <span>
                      {item.elements.length} element{item.elements.length === 1 ? "" : "s"}
                    </span>
                    <span>
                      {item.routes.length} route{item.routes.length === 1 ? "" : "s"}
                    </span>
                    {item.wcagRefs.length ? (
                      <span>
                        SC {item.wcagRefs.map((reference) => reference.criterion).join(", ")}
                      </span>
                    ) : null}
                    {item.helpUrl ? (
                      <a href={item.helpUrl} target="_blank" rel="noreferrer">
                        Docs
                        <Icon name="external" size={12} />
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : null}
                  </div>
                </div>

                {item.elements.length ? (
                  <details className="sub-disclosure manual-evidence">
                    <summary>
                      <Icon name="code" size={14} />
                      Element evidence
                      <span className="disclosure-badge">{item.elements.length}</span>
                    </summary>
                    <ol className="evidence-list">
                      {item.elements.map((element) => (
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
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="panel-empty">
            axe-core returned a definitive result for every rule it ran. Standing
            checks such as keyboard order and meaningful alternative text still need
            a human pass.
          </p>
        )}

        <p className="panel-note">
          Manual review is part of responsible accessibility testing, not a failed
          automated check.
        </p>
      </section>

      {result.pages.length ? (
        <section className="panel" aria-labelledby="pages-title">
          <div className="panel-head">
            <div>
              <h3 id="pages-title">Page coverage</h3>
              <p>
                Every page and UI state that contributed findings to this report,
                with its own rule counts.
              </p>
            </div>
            <span className="count-badge">
              {pages} page{pages === 1 ? "" : "s"}
            </span>
          </div>

          <details className="sub-disclosure" open={result.pages.length <= 4}>
            <summary>
              <Icon name="layers" size={14} />
              Scanned pages
              <span className="disclosure-badge">{result.pages.length}</span>
            </summary>
            <ul className="route-list page-list">
              {result.pages.map((page, index) => (
                <li key={`${page.url}-${page.stateId}-${index}`}>
                  <span
                    className={`route-status route-status--${
                      page.status !== null && page.status >= 400 ? "failed" : "scanned"
                    }`}
                  >
                    {page.status === null ? "no status" : `HTTP ${page.status}`}
                  </span>
                  <code>{page.url}</code>
                  {page.stateId !== "initial" ? (
                    <span className="mini-chip">state: {page.stateId}</span>
                  ) : null}
                  <span className="page-counts">
                    {page.violationCount} violation
                    {page.violationCount === 1 ? "" : "s"} · {page.incompleteCount}{" "}
                    manual · {page.passCount} passed
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      ) : null}

      {crawlManifest ? (
        <section className="panel" aria-labelledby="coverage-title">
          <div className="panel-head">
            <div>
              <h3 id="coverage-title">Crawl coverage</h3>
              <p>
                Bounded same-origin discovery. Skipped and failed routes stay visible
                so the sample is not mistaken for a full-site audit.
              </p>
            </div>
            <span
              className={`count-badge ${crawlManifest.partial ? "count-badge--warn" : ""}`}
            >
              {crawlManifest.partial ? "Partial" : "Complete"}
            </span>
          </div>

          <div className="stat-strip">
            <div>
              <strong>{crawlManifest.scanned}</strong>
              <span>scanned</span>
            </div>
            <div>
              <strong>{crawlManifest.skipped}</strong>
              <span>skipped</span>
            </div>
            <div className={crawlManifest.failed ? "stat--warn" : ""}>
              <strong>{crawlManifest.failed}</strong>
              <span>failed</span>
            </div>
          </div>

          {crawlManifest.entries.some((entry) => entry.status !== "scanned") ? (
            <details className="sub-disclosure">
              <summary>
                Route decisions
                <span className="disclosure-badge">
                  {crawlManifest.entries.filter((entry) => entry.status !== "scanned").length}
                </span>
              </summary>
              <ul className="route-list">
                {crawlManifest.entries
                  .filter((entry) => entry.status !== "scanned")
                  .map((entry) => (
                    <li key={`${entry.url}-${entry.status}`}>
                      <span className={`route-status route-status--${entry.status}`}>
                        {entry.status}
                      </span>
                      <code>{entry.url}</code>
                      {entry.reason ? <span className="muted"> · {entry.reason}</span> : null}
                    </li>
                  ))}
              </ul>
            </details>
          ) : null}

          {extended.limits ? (
            <p className="panel-note">
              Limits: {extended.limits.pages.used}/{extended.limits.pages.limit} pages ·
              depth {extended.limits.depth.limit} ·{" "}
              {Math.round(extended.limits.duration.elapsedMs / 1000)}s of{" "}
              {Math.round(extended.limits.duration.limit / 1000)}s
              {extended.limits.pages.exceeded ||
              extended.limits.depth.exceeded ||
              extended.limits.duration.exceeded
                ? " · a limit was reached"
                : ""}
            </p>
          ) : null}
        </section>
      ) : null}

      {flowManifest || checkpoints.length ? (
        <section className="panel" aria-labelledby="flow-title">
          <div className="panel-head">
            <div>
              <h3 id="flow-title">Interactive flow</h3>
              <p>
                {checkpoints.length} scanned state
                {checkpoints.length === 1 ? "" : "s"} ·{" "}
                {flowManifest?.navigationCount ?? 0} navigation
                {(flowManifest?.navigationCount ?? 0) === 1 ? "" : "s"}
              </p>
            </div>
            <span className="count-badge">{flowManifest?.status ?? result.status}</span>
          </div>

          {flowActions.length ? (
            <ol className="flow-list">
              {flowActions.map((action) => (
                <li key={`${action.index}-${action.type}`}>
                  <span
                    className={`flow-dot flow-dot--${action.status}`}
                    aria-hidden="true"
                  />
                  <span className="flow-type">{action.type}</span>
                  {action.stateId ? (
                    <span className="mini-chip">state: {action.stateId}</span>
                  ) : null}
                  {action.locatorStrategy ? (
                    <span className="mini-chip">{action.locatorStrategy}</span>
                  ) : null}
                  {action.route ? <span className="flow-route">{action.route}</span> : null}
                  <span className="flow-status">{action.status}</span>
                  {action.error ? (
                    <span className="flow-error">
                      {cleanMessage(action.error.message)}
                    </span>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}

          {flowLevelErrors.length ? (
            <ul className="flow-errors">
              {flowLevelErrors.map((error, index) => (
                <li key={`${error.code ?? "flow"}-${index}`}>
                  <strong>{error.code ?? "flow-error"}</strong>{" "}
                  {cleanMessage(error.message)}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="checkpoint-grid">
            {checkpoints.map((checkpoint) => (
              <article className="checkpoint-card" key={checkpoint.scanFingerprint}>
                <h4>{checkpoint.target}</h4>
                <p>
                  {checkpoint.violations.length} automated finding
                  {checkpoint.violations.length === 1 ? "" : "s"} ·{" "}
                  {checkpoint.incomplete.length} manual
                </p>
                {checkpoint.artifacts?.screenshotDataUrl ? (
                  <details className="sub-disclosure">
                    <summary>
                      <Icon name="camera" size={14} />
                      View state screenshot
                    </summary>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      className="checkpoint-shot"
                      src={checkpoint.artifacts.screenshotDataUrl}
                      alt={`Screenshot captured at ${checkpoint.target}`}
                    />
                  </details>
                ) : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <details className="panel panel--details">
        <summary>
          <Icon name="layers" size={15} />
          Run details and scan fingerprint
        </summary>
        <dl className="meta-list">
          <div>
            <dt>Target</dt>
            <dd>{result.target || scanUrl}</dd>
          </div>
          <div>
            <dt>Conformance level</dt>
            <dd>{conformanceLabel(scanLevel)}</dd>
          </div>
          <div>
            <dt>Rules passed</dt>
            <dd>{result.passes.length}</dd>
          </div>
          <div>
            <dt>Incomplete checks</dt>
            <dd>{result.incomplete.length}</dd>
          </div>
          {metadataEntries.map(([key, value]) => (
            <div key={key}>
              <dt>{metadataLabel(key)}</dt>
              <dd>{String(value)}</dd>
            </div>
          ))}
          <div>
            <dt>Scan fingerprint</dt>
            <dd>
              <code>{result.scanFingerprint}</code>
            </dd>
          </div>
        </dl>

        {screenshot ? (
          <details className="sub-disclosure">
            <summary>
              <Icon name="camera" size={14} />
              Captured screenshot
            </summary>
            {/* Data URLs are produced by the local scanner, not user input. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="run-shot"
              src={screenshot}
              alt={`Screenshot captured from ${scanUrl}`}
            />
          </details>
        ) : null}
      </details>
    </section>
  );
}
