"use client";

import { FormEvent, useState } from "react";
import type { ScanResult } from "../src/types";

type ScanScope = "page" | "site" | "flow";
type ScanState = "idle" | "scanning" | "complete";

type ScanJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: { phase: string; percent: number; message?: string };
  result?: ScanResult;
  error?: { message: string };
};

type Finding = {
  id: string;
  severity: "High" | "Medium" | "Low";
  rule: string;
  title: string;
  description: string;
  wcag: string;
  target: string;
  route: string;
};

const demoFindings: Finding[] = [
  {
    id: "button-name",
    severity: "High",
    rule: "button-name",
    title: "Buttons must have discernible text",
    description:
      "This button has no accessible name, so someone using a screen reader cannot tell what action it performs.",
    wcag: "WCAG 4.1.2 · Name, Role, Value",
    target: "button.icon-only",
    route: "/",
  },
  {
    id: "label",
    severity: "High",
    rule: "label",
    title: "Form elements must have labels",
    description:
      "The email field is missing a programmatic label. A visible hint alone does not reliably identify the field.",
    wcag: "WCAG 1.3.1 · Info and Relationships",
    target: "input#email",
    route: "/contact",
  },
  {
    id: "color-contrast",
    severity: "Medium",
    rule: "color-contrast",
    title: "Foreground and background colors do not have enough contrast",
    description:
      "The muted text is difficult to read for people with low vision or color-vision differences.",
    wcag: "WCAG 1.4.3 · Contrast (Minimum)",
    target: ".helper-text",
    route: "/contact",
  },
  {
    id: "image-alt",
    severity: "Low",
    rule: "image-alt",
    title: "Images must have alternate text",
    description:
      "This image does not provide text that communicates its purpose to non-sighted users.",
    wcag: "WCAG 1.1.1 · Non-text Content",
    target: "img.hero-image",
    route: "/about",
  },
];

const manualChecks = [
  {
    title: "Keyboard focus order",
    description:
      "A person should be able to complete the primary task with a keyboard and see where focus is at every step.",
    reference: "WCAG 2.4.3 · Focus Order",
  },
  {
    title: "Meaningful alternative text",
    description:
      "A human needs to confirm whether the image alternative communicates the intended meaning in context.",
    reference: "WCAG 1.1.1 · Non-text Content",
  },
];

const scopeLabels: Record<ScanScope, string> = {
  page: "Single page",
  site: "Same-origin sample",
  flow: "Interactive flow",
};

export default function HomePage() {
  const [url, setUrl] = useState("https://example.com");
  const [scope, setScope] = useState<ScanScope>("page");
  const [flowJson, setFlowJson] = useState(`{
  "id": "initial-state-flow",
  "version": 1,
  "steps": [
    { "type": "scan", "stateId": "initial" }
  ]
}`);
  const [authStatePath, setAuthStatePath] = useState("");
  const [authStateRoot, setAuthStateRoot] = useState("");
  const [authRole, setAuthRole] = useState("");
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [scanUrl, setScanUrl] = useState("");
  const [scanScope, setScanScope] = useState<ScanScope>("page");
  const [error, setError] = useState("");
  const [scanError, setScanError] = useState("");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = url.trim();

    try {
      const parsedUrl = new URL(trimmedUrl);
      if (!/^https?:$/.test(parsedUrl.protocol)) {
        throw new Error("Use an HTTP or HTTPS URL.");
      }
    } catch {
      setError("Enter a complete URL beginning with https:// or http://.");
      return;
    }

    setError("");
    setScanError("");
    setScanUrl(trimmedUrl);
    setScanScope(scope);
    setScanState("scanning");

    try {
      let flow: Record<string, unknown> | undefined;
      if (scope === "flow") {
        try {
          const parsed = JSON.parse(flowJson) as unknown;
          if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("The flow must be a JSON object.");
          flow = { ...(parsed as Record<string, unknown>), startUrl: trimmedUrl };
        } catch (flowError) {
          setScanState("idle");
          setScanError(flowError instanceof Error ? flowError.message : "Enter a valid interactive flow JSON object.");
          return;
        }
      }

      const authPayload = authStatePath.trim() || authRole.trim()
        ? {
            authStatePath: authStatePath.trim() || undefined,
            authStateRoot: authStateRoot.trim() || undefined,
            role: authRole.trim() || undefined,
          }
        : {};

      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: trimmedUrl, scope, ...authPayload, ...(flow ? { flow } : {}), browser: "chromium", tags: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] }),
      });
      const payload = await response.json() as ScanJob & { error?: string };
      if (!response.ok || !payload.id) {
        throw new Error(payload.error || "The scan job could not be created.");
      }
      setScanJob(payload);
      const events = new EventSource(`/api/scans/${payload.id}/events`);
      const handleScanEvent = (message: MessageEvent<string>) => {
        const update = JSON.parse(message.data) as { job?: ScanJob; type?: string };
        if (!update.job) return;
        setScanJob(update.job);
        if (update.job.status === "completed" && update.job.result) {
          setResult(update.job.result);
          setScanState("complete");
          events.close();
        } else if (update.job.status === "failed" || update.job.status === "cancelled") {
          setScanState("idle");
          setScanError(update.job.error?.message || `Scan ${update.job.status}.`);
          events.close();
        }
      };
      events.addEventListener("scan", handleScanEvent as EventListener);
      events.onerror = () => {
        events.close();
        fetch(`/api/scans/${payload.id}`).then((jobResponse) => jobResponse.json() as Promise<ScanJob>).then((latest) => {
          setScanJob(latest);
          if (latest.status === "completed" && latest.result) {
            setResult(latest.result);
            setScanState("complete");
          } else if (latest.status === "failed" || latest.status === "cancelled") {
            setScanState("idle");
            setScanError(latest.error?.message || `Scan ${latest.status}.`);
          }
        }).catch(() => setScanError("The scan connection was lost. Refresh to inspect the saved job."));
      };
    } catch (requestError) {
      setScanState("idle");
      setScanError(requestError instanceof Error ? requestError.message : "The scan could not be completed.");
    }
  }

  const hasResults = scanState === "complete" && result !== null;
  const visibleFindings = result?.violations.map((finding) => ({
    id: finding.fingerprint,
    severity: finding.impact === "critical" || finding.impact === "serious" ? "High" : finding.impact === "moderate" ? "Medium" : "Low",
    rule: finding.ruleId,
    title: finding.help,
    description: finding.description || finding.help,
    wcag: finding.tags.filter((tag) => tag.startsWith("wcag")).join(" · ") || "WCAG reference in rule metadata",
    target: finding.target.join(" → "),
    route: finding.route,
  } satisfies Finding)) ?? [];

  async function cancelScan() {
    if (!scanJob?.id) return;
    try {
      await fetch(`/api/scans/${scanJob.id}`, { method: "DELETE" });
    } catch {
      setScanError("The cancellation request could not be sent. The job may still be running.");
    }
  }

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <header className="site-header">
        <div className="header-inner">
          <a className="brand" href="/">
            <span className="brand-mark" aria-hidden="true">
              AR
            </span>
            <span>Accessibility Repair Agent</span>
          </a>
          <nav aria-label="Primary navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#about-demo">About this demo</a>
          </nav>
        </div>
      </header>

      <main id="main-content">
        <section className="hero" aria-labelledby="page-title">
          <div className="container hero-grid">
            <div>
              <p className="eyebrow">Accessible by design</p>
              <h1 id="page-title">Find barriers. Understand them. Repair with confidence.</h1>
              <p className="hero-copy">
                Start with a focused accessibility scan and get findings that are clear about severity,
                WCAG guidance, and where human review is still needed.
              </p>
            </div>
            <aside className="hero-note" aria-label="Scan boundary">
              <span className="note-icon" aria-hidden="true">
                i
              </span>
              <div>
                <strong>Automated checks are one part of an audit</strong>
                <p>
                  A scan can surface likely barriers, but it cannot establish full WCAG conformance on its own.
                </p>
              </div>
            </aside>
          </div>
        </section>

        <div className="container content-stack">
          <section className="setup-layout" aria-labelledby="setup-title">
            <div className="card setup-card">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">Start a scan</p>
                  <h2 id="setup-title">What would you like to review?</h2>
                </div>
                <span className="demo-badge live-badge">
                  <span aria-hidden="true">●</span> Live local scan
                </span>
              </div>

              <form onSubmit={handleSubmit} noValidate>
                <div className="form-field">
                  <label htmlFor="target-url">Website URL</label>
                  <p className="field-help" id="target-url-help">
                    The local scanner opens the page with Playwright and runs axe-core. Only HTTPS targets are allowed by default.
                  </p>
                  <input
                    id="target-url"
                    name="target-url"
                    type="url"
                    inputMode="url"
                    autoComplete="url"
                    value={url}
                    onChange={(event) => setUrl(event.target.value)}
                    aria-describedby={error ? "target-url-help target-url-error" : "target-url-help"}
                    aria-invalid={Boolean(error)}
                    className={error ? "input-error" : ""}
                  />
                  {error ? (
                    <p className="error-message" id="target-url-error" role="alert">
                      <span aria-hidden="true">!</span> {error}
                    </p>
                  ) : null}
                </div>

                <fieldset className="scope-fieldset">
                  <legend>Scan scope</legend>
                   <p className="field-help">Choose a page, a bounded same-origin sample, or a safe read-only interactive flow.</p>
                  <div className="scope-options">
                    <label className={`scope-option ${scope === "page" ? "selected" : ""}`}>
                      <input
                        type="radio"
                        name="scope"
                        value="page"
                        checked={scope === "page"}
                        onChange={() => setScope("page")}
                      />
                      <span>
                        <strong>Single page</strong>
                        <small>Run Playwright and axe-core against the entered URL</small>
                      </span>
                    </label>
                    <label className={`scope-option ${scope === "site" ? "selected" : ""}`}>
                      <input
                        type="radio"
                        name="scope"
                        value="site"
                        checked={scope === "site"}
                        onChange={() => setScope("site")}
                      />
                      <span>
                        <strong>Same-origin sample</strong>
                        <small>Scan up to 10 same-origin pages with safety limits</small>
                      </span>
                    </label>
                    <label className={`scope-option ${scope === "flow" ? "selected" : ""}`}>
                      <input
                        type="radio"
                        name="scope"
                        value="flow"
                        checked={scope === "flow"}
                        onChange={() => setScope("flow")}
                      />
                      <span>
                        <strong>Interactive flow</strong>
                        <small>Open menus, fill safe fields, and scan named UI states</small>
                      </span>
                    </label>
                  </div>
                </fieldset>

                {scope === "flow" ? (
                  <div className="form-field">
                    <label htmlFor="flow-json">Flow definition</label>
                    <p className="field-help" id="flow-json-help">
                      Version 1 supports goto, click, fill, press, hover, scroll, waitFor, waitForUrl, and scan. Submissions, downloads, external navigation, and arbitrary code are blocked.
                    </p>
                    <textarea
                      id="flow-json"
                      name="flow-json"
                      value={flowJson}
                      onChange={(event) => setFlowJson(event.target.value)}
                      aria-describedby="flow-json-help"
                      rows={9}
                      spellCheck={false}
                    />
                  </div>
                ) : null}

                <details className="auth-details">
                  <summary>Optional authenticated scan (local only)</summary>
                  <p className="field-help">
                    Use a Playwright storage-state JSON file already on this machine. Credentials are never uploaded through this form. The API must be started with <code>ALLOW_LOCAL_AUTH_STATE=true</code>.
                  </p>
                  <div className="auth-grid">
                    <div className="form-field">
                      <label htmlFor="auth-state-path">Storage-state file path</label>
                      <input id="auth-state-path" type="text" value={authStatePath} onChange={(event) => setAuthStatePath(event.target.value)} placeholder="/trusted/auth/user.json" />
                    </div>
                    <div className="form-field">
                      <label htmlFor="auth-state-root">Allowed local root</label>
                      <input id="auth-state-root" type="text" value={authStateRoot} onChange={(event) => setAuthStateRoot(event.target.value)} placeholder="/trusted/auth" />
                    </div>
                    <div className="form-field">
                      <label htmlFor="auth-role">Role identity</label>
                      <input id="auth-role" type="text" value={authRole} onChange={(event) => setAuthRole(event.target.value)} placeholder="user or admin" />
                    </div>
                  </div>
                  <p className="field-help">Expired sessions, login redirects, MFA, CAPTCHA, and unauthorized responses are reported as authentication failures and are not retried endlessly.</p>
                </details>

                <button className="primary-button" type="submit" disabled={scanState === "scanning"}>
                  {scanState === "scanning" ? "Running accessibility scan…" : "Start accessibility scan"}
                  <span aria-hidden="true">→</span>
                </button>
                <p className="form-footnote">
                  <span aria-hidden="true">◆</span> Results include automated findings and checks that need human review.
                </p>
              </form>
            </div>

            <section className="card steps-card" id="how-it-works" aria-labelledby="steps-title">
              <p className="eyebrow">The flow</p>
              <h2 id="steps-title">From signal to next step</h2>
              <ol className="steps-list">
                <li>
                  <span className="step-number" aria-hidden="true">1</span>
                  <div>
                    <strong>Set your scope</strong>
                    <p>Choose one page or a bounded same-origin sample.</p>
                  </div>
                </li>
                <li>
                  <span className="step-number" aria-hidden="true">2</span>
                  <div>
                    <strong>Review evidence</strong>
                    <p>See the rule, affected target, severity, and WCAG reference together.</p>
                  </div>
                </li>
                <li>
                  <span className="step-number" aria-hidden="true">3</span>
                  <div>
                    <strong>Make the right call</strong>
                    <p>Separate automated findings from checks that need a human judgment.</p>
                  </div>
                </li>
              </ol>
            </section>
          </section>

          {scanState === "scanning" ? (
            <section className="status-panel" role="status" aria-live="polite" aria-labelledby="status-title">
              <span className="spinner" aria-hidden="true" />
               <div className="status-content">
                 <h2 id="status-title">Running your local accessibility scan</h2>
                   <p>{scanJob?.progress.message || (scanScope === "site" ? "Discovering same-origin pages and evaluating each rendered state…" : scanScope === "flow" ? "Executing safe interaction steps and evaluating named UI states…" : "Opening the target in an isolated browser and evaluating the current rendered state…")}</p>
                 <progress className="scan-progress" max="100" value={scanJob?.progress.percent ?? 0}>{scanJob?.progress.percent ?? 0}%</progress>
                 <span className="progress-label">{scanJob?.progress.phase || "queued"} · {scanJob?.progress.percent ?? 0}%</span>
                 <button className="secondary-button cancel-button" type="button" onClick={cancelScan}>Cancel scan</button>
               </div>
            </section>
          ) : null}

          {scanError ? (
            <section className="status-panel status-error" role="alert" aria-labelledby="scan-error-title">
              <span className="manual-icon" aria-hidden="true">!</span>
              <div>
                <h2 id="scan-error-title">The scan could not be completed</h2>
                <p>{scanError}</p>
                <p className="field-help">Check that the target is reachable over HTTPS and try again. Local or private network targets are blocked by default.</p>
              </div>
            </section>
          ) : null}

          {hasResults ? (
            <section className="results-section" aria-labelledby="results-title">
              <div className="results-header">
                <div>
                  <p className="eyebrow">Scan results</p>
                  <h2 id="results-title">Review findings for {scanUrl}</h2>
                  <p className="results-meta">
                     <span className="status-dot" aria-hidden="true" /> Scan complete · {scopeLabels[scanScope]} · {result?.metadata.browser ?? "chromium"}
                  </p>
                </div>
                 <button className="secondary-button" type="button" onClick={() => { setScanState("idle"); setResult(null); setScanError(""); }}>
                  Run another scan
                </button>
              </div>

               <div className="demo-disclosure live-disclosure" id="about-demo">
                 <strong>Live scan evidence.</strong> This result was produced by Playwright and axe-core. Automated checks
                 cover only part of WCAG evaluation; incomplete results still require human review.
              </div>

              <div className="summary-grid" aria-label="Scan summary">
                <div className="summary-card summary-total">
                  <span className="summary-label">Automated findings</span>
                   <strong>{result?.violations.length ?? 0}</strong>
                   <span>{result?.pages.length ?? 0} scanned page{result?.pages.length === 1 ? "" : "s"}</span>
                </div>
                <div className="summary-card summary-high">
                  <span className="summary-label">High severity</span>
                   <strong>{result?.violations.filter((finding) => finding.impact === "critical" || finding.impact === "serious").length ?? 0}</strong>
                  <span>Needs prompt attention</span>
                </div>
                <div className="summary-card summary-manual">
                  <span className="summary-label">Manual review</span>
                   <strong>{result?.incomplete.length ?? 0}</strong>
                  <span>Not proven by automation</span>
                </div>
              </div>

              <div className="results-grid">
                <div>
                  <div className="list-heading">
                    <div>
                      <h3>Automated findings</h3>
                       <p>Likely barriers reported by the live axe-core scan.</p>
                    </div>
                     <span className="count-label">{visibleFindings.length} findings</span>
                  </div>
                  <div className="finding-list">
                     {visibleFindings.map((finding) => (
                      <article className="finding-card" key={finding.id}>
                        <div className="finding-topline">
                          <span className={`severity severity-${finding.severity.toLowerCase()}`}>
                            <span aria-hidden="true">{finding.severity === "High" ? "▲" : finding.severity === "Medium" ? "■" : "●"}</span>{" "}
                            {finding.severity} severity
                          </span>
                          <code>{finding.rule}</code>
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
                              <code>{finding.target}</code> <span className="muted">on {finding.route}</span>
                            </dd>
                          </div>
                        </dl>
                      </article>
                    ))}
                  </div>
                </div>

                <aside className="manual-review-panel" aria-labelledby="manual-review-title">
                  <div className="manual-heading">
                    <span className="manual-icon" aria-hidden="true">?</span>
                    <div>
                      <h3 id="manual-review-title">Needs manual review</h3>
                      <p>Automation cannot establish these outcomes alone.</p>
                    </div>
                  </div>
                  <div className="manual-list">
                     {(result?.incomplete.length ? result.incomplete.map((check) => ({
                       title: check.help,
                       description: check.description || "axe could not determine this result with confidence.",
                       reference: `${check.ruleId} · ${check.route}`,
                       id: check.fingerprint,
                     })) : manualChecks.map((check) => ({ ...check, id: check.title }))).map((check) => (
                       <article className="manual-item" key={check.id}>
                        <h4>{check.title}</h4>
                        <p>{check.description}</p>
                        <span>{check.reference}</span>
                      </article>
                    ))}
                  </div>
                  <p className="manual-footnote">
                    Manual review is part of responsible accessibility testing. It is not a failed automated check.
                  </p>
                </aside>
              </div>
            </section>
          ) : null}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>Accessibility Repair Agent · Initial interface scaffold</span>
          <span>Automated results are evidence, not a conformance claim.</span>
        </div>
      </footer>
    </>
  );
}
