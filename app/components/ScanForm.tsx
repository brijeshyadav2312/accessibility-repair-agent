"use client";

import { Dispatch, FormEvent, SetStateAction } from "react";

export type ScanScope = "page" | "site" | "flow";
export type ScanState = "idle" | "scanning" | "complete";

export type ScanJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: { phase: string; percent: number; message?: string };
  error?: { message: string };
};

interface ScanFormProps {
  url: string;
  setUrl: Dispatch<SetStateAction<string>>;
  scope: ScanScope;
  setScope: Dispatch<SetStateAction<ScanScope>>;
  flowJson: string;
  setFlowJson: Dispatch<SetStateAction<string>>;
  flowJsonError: string;
  authStatePath: string;
  setAuthStatePath: Dispatch<SetStateAction<string>>;
  authStateRoot: string;
  setAuthStateRoot: Dispatch<SetStateAction<string>>;
  authRole: string;
  setAuthRole: Dispatch<SetStateAction<string>>;
  urlError: string;
  scanState: ScanState;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export default function ScanForm({
  url,
  setUrl,
  scope,
  setScope,
  flowJson,
  setFlowJson,
  flowJsonError,
  authStatePath,
  setAuthStatePath,
  authStateRoot,
  setAuthStateRoot,
  authRole,
  setAuthRole,
  urlError,
  scanState,
  onSubmit,
}: ScanFormProps) {
  return (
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

      <form onSubmit={onSubmit} noValidate aria-labelledby="setup-title">
        <div className="form-field">
          <label htmlFor="target-url">Website URL</label>
          <p className="field-help" id="target-url-help">
            The local scanner opens the page with Playwright and runs axe-core.
            Only HTTPS targets are allowed by default.
          </p>
          <input
            id="target-url"
            name="target-url"
            type="url"
            inputMode="url"
            autoComplete="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-describedby={
              urlError ? "target-url-help target-url-error" : "target-url-help"
            }
            aria-invalid={Boolean(urlError)}
            className={urlError ? "input-error" : ""}
            placeholder="https://example.com"
          />
          {urlError ? (
            <p
              className="error-message"
              id="target-url-error"
              role="alert"
              aria-live="assertive"
            >
              <span aria-hidden="true">!</span> {urlError}
            </p>
          ) : null}
        </div>

        <fieldset className="scope-fieldset">
          <legend>Scan scope</legend>
          <p className="field-help" id="scope-help">
            Choose a page, a bounded same-origin sample, or a safe read-only
            interactive flow.
          </p>
          <div className="scope-options" role="radiogroup" aria-describedby="scope-help">
            {(
              [
                {
                  value: "page" as ScanScope,
                  label: "Single page",
                  desc: "Run Playwright and axe-core against the entered URL",
                },
                {
                  value: "site" as ScanScope,
                  label: "Same-origin sample",
                  desc: "Scan up to 10 same-origin pages with safety limits",
                },
                {
                  value: "flow" as ScanScope,
                  label: "Interactive flow",
                  desc: "Open menus, fill safe fields, and scan named UI states",
                },
              ] as const
            ).map(({ value, label, desc }) => (
              <label
                key={value}
                className={`scope-option ${scope === value ? "selected" : ""}`}
              >
                <input
                  type="radio"
                  name="scope"
                  value={value}
                  checked={scope === value}
                  onChange={() => setScope(value)}
                />
                <span>
                  <strong>{label}</strong>
                  <small>{desc}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {scope === "flow" ? (
          <div className="form-field">
            <label htmlFor="flow-json">Flow definition</label>
            <p className="field-help" id="flow-json-help">
              Version 1 supports goto, click, fill, press, hover, scroll,
              waitFor, waitForUrl, and scan. Submissions, downloads, external
              navigation, and arbitrary code are blocked.
            </p>
            <textarea
              id="flow-json"
              name="flow-json"
              value={flowJson}
              onChange={(e) => setFlowJson(e.target.value)}
              aria-describedby={
                flowJsonError
                  ? "flow-json-help flow-json-error"
                  : "flow-json-help"
              }
              aria-invalid={Boolean(flowJsonError)}
              rows={9}
              spellCheck={false}
              className={flowJsonError ? "input-error" : ""}
            />
            {flowJsonError ? (
              <p
                className="error-message"
                id="flow-json-error"
                role="alert"
                aria-live="assertive"
              >
                <span aria-hidden="true">!</span> {flowJsonError}
              </p>
            ) : null}
          </div>
        ) : null}

        <details className="auth-details">
          <summary>Optional authenticated scan (local only)</summary>
          <p className="field-help">
            Use a Playwright storage-state JSON file already on this machine.
            Credentials are never uploaded through this form. The API must be
            started with <code>ALLOW_LOCAL_AUTH_STATE=true</code>.
          </p>
          <div className="auth-grid">
            <div className="form-field">
              <label htmlFor="auth-state-path">Storage-state file path</label>
              <input
                id="auth-state-path"
                type="text"
                autoComplete="off"
                value={authStatePath}
                onChange={(e) => setAuthStatePath(e.target.value)}
                placeholder="/trusted/auth/user.json"
              />
            </div>
            <div className="form-field">
              <label htmlFor="auth-state-root">Allowed local root</label>
              <input
                id="auth-state-root"
                type="text"
                autoComplete="off"
                value={authStateRoot}
                onChange={(e) => setAuthStateRoot(e.target.value)}
                placeholder="/trusted/auth"
              />
            </div>
            <div className="form-field">
              <label htmlFor="auth-role">Role identity</label>
              <input
                id="auth-role"
                type="text"
                autoComplete="off"
                value={authRole}
                onChange={(e) => setAuthRole(e.target.value)}
                placeholder="user or admin"
              />
            </div>
          </div>
          <p className="field-help">
            Expired sessions, login redirects, MFA, CAPTCHA, and unauthorized
            responses are reported as authentication failures and are not
            retried endlessly.
          </p>
        </details>

        <button
          className="primary-button"
          type="submit"
          disabled={scanState === "scanning"}
        >
          {scanState === "scanning"
            ? "Running accessibility scan…"
            : "Start accessibility scan"}
          <span aria-hidden="true">→</span>
        </button>
        <p className="form-footnote">
          <span aria-hidden="true">◆</span> Results include automated findings
          and checks that need human review.
        </p>
      </form>
    </div>
  );
}
