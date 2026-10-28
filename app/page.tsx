"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { ScanResult } from "../src/types";
import { conformanceLabel, type ConformanceLevel } from "../src/wcag-levels";
import ScanForm, {
  type BrowserEngine,
  type ScanJob,
  type ScanScope,
  type ScanState,
} from "./components/ScanForm";
import ScanStatus from "./components/ScanStatus";
import ScanResults from "./components/ScanResults";
import ErrorBoundary from "./components/ErrorBoundary";
import Icon from "./components/Icon";

const DEFAULT_FLOW_JSON = `{
  "id": "initial-state-flow",
  "version": 1,
  "steps": [
    { "type": "scan", "stateId": "initial" }
  ]
}`;

type FeedbackKind = "failed" | "cancelled";

/** Playwright can include ANSI colour escapes in error text. */
function cleanMessage(value: string): string {
  return value
    .replace(/%1B\[[0-9;]*m/g, "")
    .replace(/\u001b\[[0-9;]*m/g, "")
    .trim();
}

function errorHint(message: string): string | null {
  const text = message.toLowerCase();
  if (/flow|interactive/.test(text)) {
    return "Review the flow definition. Unsupported, destructive, and arbitrary-code actions are rejected.";
  }
  if (/auth|storage-state|session|login|expired/.test(text)) {
    return "Check the local auth-state path, allowed root, and session expiry.";
  }
  if (/rate|too many|quota/.test(text)) {
    return "Wait for the rate limit to reset, then start a new scan.";
  }
  if (/https|http|localhost|private|origin|port|dns|reach|host|url/.test(text)) {
    return "Check that the target is reachable and allowed by the configured URL policy.";
  }
  return null;
}

// ─── Empty workspace ──────────────────────────────────────────────────────

interface EmptyStateProps {
  level: ConformanceLevel;
  scope: ScanScope;
  url: string;
  onStartScan: () => void;
  scanning?: boolean;
}

const SCOPE_SUMMARY: Record<ScanScope, string> = {
  page: "One rendered URL",
  site: "Up to 10 same-origin pages",
  flow: "Scripted UI states",
};

function EmptyState({
  level,
  scope,
  url,
  onStartScan,
  scanning = false,
}: EmptyStateProps) {
  if (scanning) {
    return (
      <section className="empty-workspace" aria-labelledby="empty-title" aria-busy="true">
        <div className="empty-hero">
          <span className="empty-mark empty-mark--busy" aria-hidden="true">
            <Icon name="scan" size={22} />
          </span>
          <div>
            <p className="eyebrow">Report workspace</p>
            <h2 id="empty-title">Scan in progress</h2>
            <p>
              Evaluating <strong>{url}</strong> against {conformanceLabel(level)}.
              Findings appear here the moment the run completes.
            </p>
          </div>
        </div>

        <div className="scan-preview" aria-hidden="true">
          <span />
        </div>

        <dl className="empty-config">
          <div>
            <dt>Target</dt>
            <dd>{url}</dd>
          </div>
          <div>
            <dt>Conformance</dt>
            <dd>{conformanceLabel(level)}</dd>
          </div>
          <div>
            <dt>Scope</dt>
            <dd>{SCOPE_SUMMARY[scope]}</dd>
          </div>
        </dl>

        <p className="empty-footnote">
          Progress and the cancel control are in the scan rail. The report stays
          empty until the job finishes.
        </p>
      </section>
    );
  }

  return (
    <section className="empty-workspace" aria-labelledby="empty-title">
      <div className="empty-hero">
        <span className="empty-mark" aria-hidden="true">
          <Icon name="scan" size={22} />
        </span>
        <div>
          <p className="eyebrow">Report workspace</p>
          <h2 id="empty-title">No scan results yet</h2>
          <p>
            Choose a target and conformance level in the scan rail, then run the
            audit. Findings will appear here, grouped by rule.
          </p>
          <button className="button button--primary empty-cta" type="button" onClick={onStartScan}>
            <Icon name="sliders" size={15} />
            Set up a scan
          </button>
        </div>
      </div>

      <dl className="empty-config">
        <div>
          <dt>Target</dt>
          <dd>{url.trim() || "Not set"}</dd>
        </div>
        <div>
          <dt>Conformance</dt>
          <dd>{conformanceLabel(level)}</dd>
        </div>
        <div>
          <dt>Scope</dt>
          <dd>{SCOPE_SUMMARY[scope]}</dd>
        </div>
      </dl>

      <div className="empty-grid">
        <article className="empty-card">
          <span className="empty-card-icon" aria-hidden="true">
            <Icon name="list" size={16} />
          </span>
          <h3>Grouped by rule</h3>
          <p>
            Each failing rule gets one card with every affected element inside a
            collapsible evidence list — no repeated duplicates.
          </p>
        </article>
        <article className="empty-card">
          <span className="empty-card-icon" aria-hidden="true">
            <Icon name="wrench" size={16} />
          </span>
          <h3>Fix guidance</h3>
          <p>
            Every card explains how to repair the issue, what axe reported, and
            links to the rule documentation.
          </p>
        </article>
        <article className="empty-card">
          <span className="empty-card-icon" aria-hidden="true">
            <Icon name="shield" size={16} />
          </span>
          <h3>Honest boundaries</h3>
          <p>
            Automated findings and checks that need a human decision stay
            clearly separated, with crawl coverage on record.
          </p>
        </article>
      </div>

      <p className="empty-footnote">
        Scans run locally with Playwright and axe-core. Page content never leaves
        this machine.
      </p>
    </section>
  );
}

// ─── Main page ─────────────────────────────────────────────────────────────

export default function HomePage() {
  // Form state
  const [url, setUrl] = useState("");
  const [level, setLevel] = useState<ConformanceLevel>("AA");
  const [scope, setScope] = useState<ScanScope>("page");
  const [browser, setBrowser] = useState<BrowserEngine>("chromium");
  const [flowJson, setFlowJson] = useState(DEFAULT_FLOW_JSON);
  const [authStatePath, setAuthStatePath] = useState("");
  const [authStateRoot, setAuthStateRoot] = useState("");
  const [authRole, setAuthRole] = useState("");

  // Scan state
  const [urlError, setUrlError] = useState("");
  const [flowJsonError, setFlowJsonError] = useState("");
  const [scanError, setScanError] = useState("");
  const [scanOutcome, setScanOutcome] = useState<FeedbackKind | null>(null);
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [scanUrl, setScanUrl] = useState("");
  const [scanScope, setScanScope] = useState<ScanScope>("page");
  const [scanLevel, setScanLevel] = useState<ConformanceLevel>("AA");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);

  const focusSetup = useCallback(() => {
    setSidebarOpen(true);
    requestAnimationFrame(() => {
      document.getElementById("target-url")?.focus({ preventScroll: true });
      document
        .getElementById("scan-rail")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, []);

  // Keep a ref to the live EventSource so we can clean it up on unmount
  const eventsRef = useRef<EventSource | null>(null);
  const pollRef = useRef<number | null>(null);
  // Guards async callbacks from a previous scan from writing into a newer one.
  const scanSessionRef = useRef(0);
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);

  const stopPolling = useCallback(() => {
    if (pollRef.current !== null) {
      window.clearTimeout(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  // The rail is a persistent sidebar on desktop and a disclosure on small
  // screens. Start collapsed on mobile so the report keeps the first screen.
  useEffect(() => {
    if (window.matchMedia("(max-width: 899px)").matches) setSidebarOpen(false);
  }, []);

  // Clean up SSE and polling on component unmount
  useEffect(() => {
    return () => {
      eventsRef.current?.close();
      if (pollRef.current !== null) window.clearTimeout(pollRef.current);
    };
  }, []);

  // Bring the progress panel into view when a run starts, and keep the report
  // heading reachable when it finishes.
  useEffect(() => {
    if (scanState === "scanning") {
      requestAnimationFrame(() => {
        document
          .querySelector(".scan-status")
          ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
      });
      return;
    }
    if (scanState !== "complete") return;
    const heading = document.getElementById("report-title");
    heading?.focus({ preventScroll: true });
    document
      .querySelector(".report-head")
      ?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (window.matchMedia("(max-width: 899px)").matches) setSidebarOpen(false);
  }, [scanState]);

  const resetScan = useCallback(() => {
    scanSessionRef.current += 1;
    eventsRef.current?.close();
    eventsRef.current = null;
    stopPolling();
    setScanState("idle");
    setResult(null);
    setScanError("");
    setScanOutcome(null);
    setScanJob(null);
    setFlowJsonError("");
    setUrlError("");
    setSidebarOpen(true);
    requestAnimationFrame(() => {
      document.getElementById("target-url")?.focus({ preventScroll: true });
      document
        .getElementById("scan-rail")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [stopPolling]);

  async function cancelScan() {
    if (!scanJob?.id) return;
    try {
      const response = await fetch(`/api/scans/${scanJob.id}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Cancellation failed.");
      const job = (await response.json()) as ScanJob;
      setScanJob(job);
      if (job.status === "cancelled") {
        setScanState("idle");
        setScanOutcome("cancelled");
        setScanError("");
      }
    } catch {
      setScanOutcome("failed");
      setScanError(
        "The cancellation request could not be sent. The job may still be running."
      );
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    // Validate URL
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      setUrlError("Enter a complete URL beginning with https:// or http://.");
      requestAnimationFrame(() => document.getElementById("target-url")?.focus());
      return;
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (!/^https?:$/.test(parsed.protocol)) {
        throw new Error("Use an HTTP or HTTPS URL.");
      }
    } catch {
      setUrlError("Enter a complete URL beginning with https:// or http://.");
      requestAnimationFrame(() => document.getElementById("target-url")?.focus());
      return;
    }

    // Validate flow JSON if applicable
    let flow: Record<string, unknown> | undefined;
    if (scope === "flow") {
      try {
        const parsed = JSON.parse(flowJson) as unknown;
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          throw new Error("The flow must be a JSON object.");
        }
        flow = {
          ...(parsed as Record<string, unknown>),
          startUrl: trimmedUrl,
        };
        setFlowJsonError("");
      } catch (flowError) {
        setFlowJsonError(
          flowError instanceof Error
            ? flowError.message
            : "Enter a valid interactive flow JSON object."
        );
        requestAnimationFrame(() => document.getElementById("flow-json")?.focus());
        return;
      }
    }

    const session = scanSessionRef.current + 1;
    scanSessionRef.current = session;

    setUrlError("");
    setScanError("");
    setScanOutcome(null);
    setScanUrl(trimmedUrl);
    setScanScope(scope);
    setScanLevel(level);
    setScanState("scanning");
    setScanJob(null);

    // Close any prior SSE connection or poll loop
    eventsRef.current?.close();
    eventsRef.current = null;
    stopPolling();

    const applyJob = (job: ScanJob & { result?: ScanResult }): boolean => {
      if (session !== scanSessionRef.current) return true;
      setScanJob(job);

      if (job.status === "completed" && job.result) {
        setResult(job.result);
        setScanState("complete");
        setScanOutcome(null);
        setScanError("");
        return true;
      }
      if (job.status === "cancelled") {
        setScanState("idle");
        setScanOutcome("cancelled");
        setScanError("");
        return true;
      }
      if (job.status === "failed") {
        setScanState("idle");
        setScanOutcome("failed");
        setScanError(
          cleanMessage(
            job.error?.message || "The scan failed before it could finish."
          )
        );
        return true;
      }
      return false;
    };

    try {
      const authPayload =
        authStatePath.trim() || authRole.trim()
          ? {
              authStatePath: authStatePath.trim() || undefined,
              authStateRoot: authStateRoot.trim() || undefined,
              role: authRole.trim() || undefined,
            }
          : {};

      const response = await fetch("/api/scans", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          url: trimmedUrl,
          scope,
          level,
          browser,
          ...authPayload,
          ...(flow ? { flow } : {}),
        }),
      });

      const payload = (await response.json()) as ScanJob & { error?: string };
      if (!response.ok || !payload.id) {
        throw new Error(payload.error || "The scan job could not be created.");
      }

      if (session !== scanSessionRef.current) return;
      setScanJob(payload);

      // Open SSE stream
      const events = new EventSource(`/api/scans/${payload.id}/events`);
      eventsRef.current = events;

      const handleScanEvent = (message: MessageEvent<string>) => {
        let update: { job?: ScanJob & { result?: ScanResult } };
        try {
          update = JSON.parse(message.data) as {
            job?: ScanJob & { result?: ScanResult };
          };
        } catch {
          return;
        }
        if (!update.job) return;
        if (applyJob(update.job)) {
          events.close();
          eventsRef.current = null;
        }
      };

      events.addEventListener("scan", handleScanEvent as EventListener);

      // SSE fallback: keep polling until the job reaches a terminal state.
      const startPolling = () => {
        const poll = async () => {
          if (session !== scanSessionRef.current) return;
          try {
            const latestResponse = await fetch(
              `/api/scans/${payload.id}`,
              { cache: "no-store" }
            );
            if (!latestResponse.ok) throw new Error("Job lookup failed.");
            const latest = (await latestResponse.json()) as ScanJob & {
              result?: ScanResult;
            };
            if (applyJob(latest)) return;
            pollRef.current = window.setTimeout(poll, 2000);
          } catch {
            if (session !== scanSessionRef.current) return;
            setScanState("idle");
            setScanOutcome("failed");
            setScanError(
              "The scan connection was lost. The job may still be running; refresh to check its status."
            );
          }
        };
        pollRef.current = window.setTimeout(poll, 1500);
      };

      events.onerror = () => {
        events.close();
        eventsRef.current = null;
        if (session !== scanSessionRef.current) return;
        startPolling();
      };
    } catch (requestError) {
      if (session !== scanSessionRef.current) return;
      setScanState("idle");
      setScanOutcome("failed");
      setScanError(
        cleanMessage(
          requestError instanceof Error
            ? requestError.message
            : "The scan could not be completed."
        )
      );
    }
  }

  const hint =
    scanOutcome === "failed" && scanError ? errorHint(scanError) : null;

  const status =
    scanState === "scanning"
      ? { tone: "busy", label: "Scanning" }
      : scanState === "complete"
        ? { tone: "ready", label: "Report ready" }
        : { tone: "idle", label: "Ready" };

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to report
      </a>

      <div className="app-shell">
        <header className="topbar">
          <div className="topbar-brand">
            <img
              src="/logo.webp"
              alt="Accessible Audit Shield logo"
              className="brand-logo"
              width={40}
              height={40}
            />
            <div className="topbar-title">
              <h1>Accessibility Repair Agent</h1>
              <p>Playwright + axe-core audit console</p>
            </div>
          </div>

          <div className="topbar-actions">
            <a href="/help" className="topbar-link" title="Help center and Q&A documentation" aria-label="Help & Documentation">
              <Icon name="help" size={16} />
              <span className="topbar-link-text">Help & Q&A</span>
            </a>
            <span className={`status-chip status-chip--${status.tone}`}>
              <span className="status-dot" aria-hidden="true" />
              {status.label}
              {scanState === "complete" ? (
                <span className="status-chip-level">{conformanceLabel(scanLevel)}</span>
              ) : null}
            </span>
            <button
              ref={sidebarToggleRef}
              className="rail-toggle"
              type="button"
              aria-expanded={sidebarOpen}
              aria-controls="scan-rail"
              aria-label={sidebarOpen ? "Hide scan setup" : "Open scan setup"}
              onClick={() => setSidebarOpen((open) => !open)}
            >
              <Icon name={sidebarOpen ? "close" : "sliders"} size={16} />
              <span className="rail-toggle-text">{sidebarOpen ? "Hide setup" : "Scan setup"}</span>
            </button>
          </div>
        </header>

        <div className="shell-body">
          <aside
            id="scan-rail"
            className={`scan-rail ${sidebarOpen ? "scan-rail--open" : ""}`}
            aria-labelledby="scan-setup-title"
          >
            <div className="rail-head">
              <p className="rail-eyebrow">Scan setup</p>
              <h2 id="scan-setup-title">New audit</h2>
              <p className="rail-sub">
                Configure one run, then review the report on the right.
              </p>
            </div>

            <ErrorBoundary>
              <ScanForm
                url={url}
                setUrl={setUrl}
                level={level}
                setLevel={setLevel}
                scope={scope}
                setScope={setScope}
                flowJson={flowJson}
                setFlowJson={setFlowJson}
                flowJsonError={flowJsonError}
                browser={browser}
                setBrowser={setBrowser}
                authStatePath={authStatePath}
                setAuthStatePath={setAuthStatePath}
                authStateRoot={authStateRoot}
                setAuthStateRoot={setAuthStateRoot}
                authRole={authRole}
                setAuthRole={setAuthRole}
                urlError={urlError}
                scanState={scanState}
                onSubmit={handleSubmit}
              />
            </ErrorBoundary>

            {scanState === "scanning" ? (
              <ScanStatus
                scanJob={scanJob}
                scanScope={scanScope}
                onCancel={cancelScan}
              />
            ) : null}

            {scanOutcome ? (
              <section
                className={`status-panel ${
                  scanOutcome === "cancelled" ? "status-cancelled" : "status-error"
                }`}
                role={scanOutcome === "cancelled" ? "status" : "alert"}
                aria-labelledby="scan-error-title"
                aria-live={scanOutcome === "cancelled" ? "polite" : "assertive"}
              >
                <span className="status-icon" aria-hidden="true">
                  <Icon
                    name={scanOutcome === "cancelled" ? "info" : "alert"}
                    size={18}
                  />
                </span>
                <div>
                  <p className="error-heading" id="scan-error-title">
                    {scanOutcome === "cancelled"
                      ? "Scan cancelled"
                      : "The scan could not be completed"}
                  </p>
                  <p>
                    {scanError ||
                      (scanOutcome === "cancelled"
                        ? "No findings were saved for this run. You can start a new scan whenever you are ready."
                        : "An unexpected error occurred.")}
                  </p>
                  {hint ? <p className="field-help">{hint}</p> : null}
                </div>
              </section>
            ) : null}
          </aside>

          <main id="main-content" className="workspace" tabIndex={-1}>
            {scanState === "complete" && result !== null ? (
              <ErrorBoundary>
                <ScanResults
                  result={result}
                  scanUrl={scanUrl}
                  scanScope={scanScope}
                  scanLevel={scanLevel}
                  jobId={scanJob?.id}
                  onReset={resetScan}
                />
              </ErrorBoundary>
            ) : scanState === "scanning" ? (
              <EmptyState
                scanning
                level={scanLevel}
                scope={scanScope}
                url={scanUrl}
                onStartScan={focusSetup}
              />
            ) : (
              <EmptyState
                level={level}
                scope={scope}
                url={url}
                onStartScan={focusSetup}
              />
            )}
          </main>
        </div>
      </div>
    </>
  );
}
