"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import type { ScanResult } from "../src/types";
import ScanForm, { type ScanScope, type ScanState, type ScanJob } from "./components/ScanForm";
import ScanStatus from "./components/ScanStatus";
import ScanResults from "./components/ScanResults";
import ErrorBoundary from "./components/ErrorBoundary";

const DEFAULT_FLOW_JSON = `{
  "id": "initial-state-flow",
  "version": 1,
  "steps": [
    { "type": "scan", "stateId": "initial" }
  ]
}`;

// ─── Mobile nav state ──────────────────────────────────────────────────────

function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);
  const navRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);

  // Close on Escape
  useEffect(() => {
    if (!menuOpen) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [menuOpen]);

  // Close when clicking outside
  useEffect(() => {
    if (!menuOpen) return;
    function handleClick(e: MouseEvent) {
      if (
        navRef.current &&
        !navRef.current.contains(e.target as Node) &&
        !toggleRef.current?.contains(e.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [menuOpen]);

  return (
    <header className="site-header">
      <div className="header-inner">
        <a className="brand" href="/">
          <span className="brand-mark" aria-hidden="true">
            AR
          </span>
          <span>Accessibility Repair Agent</span>
        </a>

        {/* Desktop nav */}
        <nav className="desktop-nav" aria-label="Primary navigation">
          <a href="#how-it-works">How it works</a>
          <a href="#about-demo">About this demo</a>
        </nav>

        {/* Mobile hamburger */}
        <button
          ref={toggleRef}
          className="nav-toggle"
          type="button"
          aria-controls="mobile-nav"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <span aria-hidden="true">{menuOpen ? "✕" : "☰"}</span>
        </button>
      </div>

      {/* Mobile nav drawer */}
      <nav
        id="mobile-nav"
        ref={navRef}
        className={`mobile-nav ${menuOpen ? "mobile-nav--open" : ""}`}
        aria-label="Mobile navigation"
        hidden={!menuOpen}
      >
        <a href="#how-it-works" onClick={() => setMenuOpen(false)}>
          How it works
        </a>
        <a href="#about-demo" onClick={() => setMenuOpen(false)}>
          About this demo
        </a>
      </nav>
    </header>
  );
}

// ─── Main page ─────────────────────────────────────────────────────────────

export default function HomePage() {
  // Form state
  const [url, setUrl] = useState("");
  const [scope, setScope] = useState<ScanScope>("page");
  const [flowJson, setFlowJson] = useState(DEFAULT_FLOW_JSON);
  const [authStatePath, setAuthStatePath] = useState("");
  const [authStateRoot, setAuthStateRoot] = useState("");
  const [authRole, setAuthRole] = useState("");

  // Scan state
  const [urlError, setUrlError] = useState("");
  const [flowJsonError, setFlowJsonError] = useState("");
  const [scanError, setScanError] = useState("");
  const [scanState, setScanState] = useState<ScanState>("idle");
  const [scanUrl, setScanUrl] = useState("");
  const [scanScope, setScanScope] = useState<ScanScope>("page");
  const [result, setResult] = useState<ScanResult | null>(null);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);

  // Keep a ref to the live EventSource so we can clean it up on unmount
  const eventsRef = useRef<EventSource | null>(null);

  // Clean up SSE on component unmount (fixes the EventSource leak)
  useEffect(() => {
    return () => {
      eventsRef.current?.close();
    };
  }, []);

  const resetScan = useCallback(() => {
    eventsRef.current?.close();
    eventsRef.current = null;
    setScanState("idle");
    setResult(null);
    setScanError("");
    setScanJob(null);
    setFlowJsonError("");
    setUrlError("");
  }, []);

  async function cancelScan() {
    if (!scanJob?.id) return;
    try {
      await fetch(`/api/scans/${scanJob.id}`, { method: "DELETE" });
    } catch {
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
      return;
    }
    try {
      const parsed = new URL(trimmedUrl);
      if (!/^https?:$/.test(parsed.protocol)) {
        throw new Error("Use an HTTP or HTTPS URL.");
      }
    } catch {
      setUrlError("Enter a complete URL beginning with https:// or http://.");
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
        return;
      }
    }

    setUrlError("");
    setScanError("");
    setScanUrl(trimmedUrl);
    setScanScope(scope);
    setScanState("scanning");
    setScanJob(null);

    // Close any prior SSE connection
    eventsRef.current?.close();
    eventsRef.current = null;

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
          ...authPayload,
          ...(flow ? { flow } : {}),
          browser: "chromium",
          tags: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
        }),
      });

      const payload = (await response.json()) as ScanJob & { error?: string };
      if (!response.ok || !payload.id) {
        throw new Error(payload.error || "The scan job could not be created.");
      }

      setScanJob(payload);

      // Open SSE stream
      const events = new EventSource(`/api/scans/${payload.id}/events`);
      eventsRef.current = events;

      const handleScanEvent = (message: MessageEvent<string>) => {
        const update = JSON.parse(message.data) as {
          job?: ScanJob & { result?: ScanResult };
          type?: string;
        };
        if (!update.job) return;
        setScanJob(update.job);

        if (update.job.status === "completed" && update.job.result) {
          setResult(update.job.result);
          setScanState("complete");
          events.close();
          eventsRef.current = null;
        } else if (
          update.job.status === "failed" ||
          update.job.status === "cancelled"
        ) {
          setScanState("idle");
          setScanError(
            update.job.error?.message || `Scan ${update.job.status}.`
          );
          events.close();
          eventsRef.current = null;
        }
      }

      events.addEventListener("scan", handleScanEvent as EventListener);

      // SSE error fallback — poll the REST endpoint once
      events.onerror = () => {
        events.close();
        eventsRef.current = null;
        fetch(`/api/scans/${payload.id}`)
          .then((r) => r.json() as Promise<ScanJob & { result?: ScanResult }>)
          .then((latest) => {
            setScanJob(latest);
            if (latest.status === "completed" && latest.result) {
              setResult(latest.result);
              setScanState("complete");
            } else if (
              latest.status === "failed" ||
              latest.status === "cancelled"
            ) {
              setScanState("idle");
              setScanError(
                latest.error?.message || `Scan ${latest.status}.`
              );
            }
          })
          .catch(() =>
            setScanError(
              "The scan connection was lost. Refresh to inspect the saved job."
            )
          );
      };
    } catch (requestError) {
      setScanState("idle");
      setScanError(
        requestError instanceof Error
          ? requestError.message
          : "The scan could not be completed."
      );
    }
  }

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <SiteHeader />

      <main id="main-content">
        {/* Hero */}
        <section className="hero" aria-labelledby="page-title">
          <div className="container hero-grid">
            <div>
              <p className="eyebrow">Accessible by design</p>
              <h1 id="page-title">
                Find barriers. Understand them. Repair with confidence.
              </h1>
              <p className="hero-copy">
                Start with a focused accessibility scan and get findings that
                are clear about severity, WCAG guidance, and where human review
                is still needed.
              </p>
            </div>
            <aside className="hero-note" aria-label="Scan boundary note">
              <span className="note-icon" aria-hidden="true">
                i
              </span>
              <div>
                <strong>Automated checks are one part of an audit</strong>
                <p>
                  A scan can surface likely barriers, but it cannot establish
                  full WCAG conformance on its own.
                </p>
              </div>
            </aside>
          </div>
        </section>

        {/* Main content area */}
        <div className="container content-stack">
          <section className="setup-layout" aria-labelledby="setup-title">
            <ErrorBoundary>
              <ScanForm
                url={url}
                setUrl={setUrl}
                scope={scope}
                setScope={setScope}
                flowJson={flowJson}
                setFlowJson={setFlowJson}
                flowJsonError={flowJsonError}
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

            <section
              className="card steps-card"
              id="how-it-works"
              aria-labelledby="steps-title"
            >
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
                    <p>
                      See the rule, affected target, severity, and WCAG
                      reference together.
                    </p>
                  </div>
                </li>
                <li>
                  <span className="step-number" aria-hidden="true">3</span>
                  <div>
                    <strong>Make the right call</strong>
                    <p>
                      Separate automated findings from checks that need a human
                      judgment.
                    </p>
                  </div>
                </li>
              </ol>
            </section>
          </section>

          {/* Scan progress */}
          {scanState === "scanning" ? (
            <ScanStatus
              scanJob={scanJob}
              scanScope={scanScope}
              onCancel={cancelScan}
            />
          ) : null}

          {/* Scan error */}
          {scanError ? (
            <section
              className="status-panel status-error"
              role="alert"
              aria-labelledby="scan-error-title"
              aria-live="assertive"
            >
              <span className="manual-icon" aria-hidden="true">!</span>
              <div>
                <p className="error-heading" id="scan-error-title">
                  The scan could not be completed
                </p>
                <p>{scanError}</p>
                <p className="field-help">
                  Check that the target is reachable over HTTPS and try again.
                  Local or private network targets are blocked by default.
                </p>
              </div>
            </section>
          ) : null}

          {/* Results */}
          {scanState === "complete" && result !== null ? (
            <ErrorBoundary>
              <ScanResults
                result={result}
                scanUrl={scanUrl}
                scanScope={scanScope}
                onReset={resetScan}
              />
            </ErrorBoundary>
          ) : null}
        </div>
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>Accessibility Repair Agent · Initial interface scaffold</span>
          <span>
            Automated results are evidence, not a conformance claim.
          </span>
        </div>
      </footer>
    </>
  );
}
