"use client";

import { Dispatch, FormEvent, SetStateAction } from "react";
import Icon, { type IconName } from "./Icon";
import {
  CONFORMANCE_LEVELS,
  type ConformanceLevel,
} from "../../src/wcag-levels";

export type ScanScope = "page" | "site" | "flow";
export type ScanState = "idle" | "scanning" | "complete";
export type BrowserEngine = "chromium" | "firefox" | "webkit";

export type ScanJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: { phase: string; percent: number; message?: string };
  error?: { message: string };
};

interface ScanFormProps {
  url: string;
  setUrl: Dispatch<SetStateAction<string>>;
  level: ConformanceLevel;
  setLevel: Dispatch<SetStateAction<ConformanceLevel>>;
  scope: ScanScope;
  setScope: Dispatch<SetStateAction<ScanScope>>;
  flowJson: string;
  setFlowJson: Dispatch<SetStateAction<string>>;
  flowJsonError: string;
  browser: BrowserEngine;
  setBrowser: Dispatch<SetStateAction<BrowserEngine>>;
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

const LEVEL_HELP: Record<ConformanceLevel, string> = {
  A: "Essential barriers only. Fastest pass, but contrast and other AA criteria are skipped.",
  AA: "Recommended. Every A criterion plus contrast, resize, and target size.",
  AAA: "Strictest automated set. Adds enhanced contrast; some AAA criteria still need human review.",
};

const SCOPES: Array<{
  value: ScanScope;
  label: string;
  desc: string;
  icon: IconName;
}> = [
  {
    value: "page",
    label: "Single page",
    desc: "One rendered URL",
    icon: "scan",
  },
  {
    value: "site",
    label: "Site sample",
    desc: "Up to 10 same-origin pages",
    icon: "layers",
  },
  {
    value: "flow",
    label: "Interactive flow",
    desc: "Click and scan UI states",
    icon: "route",
  },
];

export default function ScanForm({
  url,
  setUrl,
  level,
  setLevel,
  scope,
  setScope,
  flowJson,
  setFlowJson,
  flowJsonError,
  browser,
  setBrowser,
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
  const scanning = scanState === "scanning";

  return (
    <form
      className="scan-form"
      onSubmit={onSubmit}
      noValidate
      aria-labelledby="scan-setup-title"
    >
      <div className="field">
        <label htmlFor="target-url">Target URL</label>
        <input
          id="target-url"
          name="target-url"
          type="url"
          inputMode="url"
          autoComplete="url"
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          aria-describedby={urlError ? "target-url-help target-url-error" : "target-url-help"}
          aria-invalid={Boolean(urlError)}
          className={urlError ? "input-error" : ""}
          placeholder="https://example.com"
        />
        {urlError ? (
          <p className="error-message" id="target-url-error" role="alert" aria-live="assertive">
            <Icon name="alert" size={14} /> {urlError}
          </p>
        ) : (
          <p className="field-help" id="target-url-help">
            HTTPS by default. Local HTTP is allowed only when the server enables it.
          </p>
        )}
      </div>

      <fieldset className="field">
        <legend>Conformance level</legend>
        <div className="segmented">
          {CONFORMANCE_LEVELS.map((option) => (
            <label className="segment" key={option}>
              <input
                type="radio"
                name="level"
                value={option}
                checked={level === option}
                onChange={() => setLevel(option)}
              />
              <span>{option}</span>
            </label>
          ))}
        </div>
        <p className="field-help" id="level-help">
          {LEVEL_HELP[level]}
        </p>
      </fieldset>

      <fieldset className="field">
        <legend>Scope</legend>
        <div className="scope-list">
          {SCOPES.map((option) => (
            <label
              className={`scope-option ${scope === option.value ? "is-selected" : ""}`}
              key={option.value}
            >
              <input
                type="radio"
                name="scope"
                value={option.value}
                checked={scope === option.value}
                onChange={() => setScope(option.value)}
              />
              <span className="scope-icon" aria-hidden="true">
                <Icon name={option.icon} size={16} />
              </span>
              <span className="scope-body">
                <strong>{option.label}</strong>
                <small>{option.desc}</small>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {scope === "flow" ? (
        <div className="field">
          <label htmlFor="flow-json">Flow definition</label>
          <textarea
            id="flow-json"
            name="flow-json"
            value={flowJson}
            onChange={(event) => setFlowJson(event.target.value)}
            aria-describedby={flowJsonError ? "flow-json-help flow-json-error" : "flow-json-help"}
            aria-invalid={Boolean(flowJsonError)}
            rows={8}
            spellCheck={false}
            className={flowJsonError ? "input-error" : ""}
          />
          {flowJsonError ? (
            <p className="error-message" id="flow-json-error" role="alert" aria-live="assertive">
              <Icon name="alert" size={14} /> {flowJsonError}
            </p>
          ) : (
            <p className="field-help" id="flow-json-help">
              Version 1 supports goto, click, fill, press, hover, scroll, waitFor,
              waitForUrl, and scan. Destructive actions are rejected.
            </p>
          )}
        </div>
      ) : null}

      <details className="advanced">
        <summary>
          <Icon name="sliders" size={15} />
          Advanced options
        </summary>
        <div className="advanced-body">
          <div className="field">
            <label htmlFor="browser-engine">Browser engine</label>
            <span className="select-wrap">
              <select
                id="browser-engine"
                value={browser}
                onChange={(event) => setBrowser(event.target.value as BrowserEngine)}
              >
                <option value="chromium">Chromium</option>
                <option value="firefox">Firefox</option>
                <option value="webkit">WebKit</option>
              </select>
              <Icon name="chevron-down" size={14} className="select-chevron" />
            </span>
          </div>

          <div className="advanced-auth-section">
            <p className="field-help auth-section-note">
              Authenticated scans use a Playwright storage-state file already on this
              machine. Credentials never pass through this form.
            </p>

            <div className="field">
              <label htmlFor="auth-state-path">Storage-state path</label>
              <input
                id="auth-state-path"
                type="text"
                autoComplete="off"
                value={authStatePath}
                onChange={(event) => setAuthStatePath(event.target.value)}
                placeholder="/trusted/auth/user.json"
              />
            </div>
            <div className="field">
              <label htmlFor="auth-state-root">Allowed root</label>
              <input
                id="auth-state-root"
                type="text"
                autoComplete="off"
                value={authStateRoot}
                onChange={(event) => setAuthStateRoot(event.target.value)}
                placeholder="/trusted/auth"
              />
            </div>
            <div className="field">
              <label htmlFor="auth-role">Role identity</label>
              <input
                id="auth-role"
                type="text"
                autoComplete="off"
                value={authRole}
                onChange={(event) => setAuthRole(event.target.value)}
                placeholder="user or admin"
                aria-describedby="auth-role-help"
              />
              <p className="field-help" id="auth-role-help">
                Requires <code>ALLOW_LOCAL_AUTH_STATE=true</code>. Expired sessions and
                login redirects are reported as authentication failures.
              </p>
            </div>
          </div>
        </div>
      </details>

      <button className="cta-button" type="submit" disabled={scanning}>
        <Icon name="play" size={16} />
        {scanning ? "Scanning…" : "Run accessibility scan"}
      </button>
      <p className="form-note">
        <Icon name="shield" size={13} />
        Local-only. Page content never leaves this machine.
      </p>
    </form>
  );
}
