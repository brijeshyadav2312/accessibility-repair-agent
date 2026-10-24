"use client";

import type { ScanScope, ScanJob } from "./ScanForm";

interface ScanStatusProps {
  scanJob: ScanJob | null;
  scanScope: ScanScope;
  onCancel: () => void;
}

export default function ScanStatus({
  scanJob,
  scanScope,
  onCancel,
}: ScanStatusProps) {
  const scopeMessage =
    scanScope === "site"
      ? "Discovering same-origin pages and evaluating each rendered state…"
      : scanScope === "flow"
      ? "Executing safe interaction steps and evaluating named UI states…"
      : "Opening the target in an isolated browser and evaluating the current rendered state…";

  const message = scanJob?.progress.message || scopeMessage;
  const percent = scanJob?.progress.percent ?? 0;
  const phase = scanJob?.progress.phase || "queued";

  return (
    <section
      className="status-panel"
      role="status"
      aria-live="polite"
      aria-atomic="false"
      aria-labelledby="status-title"
    >
      <span className="spinner" aria-hidden="true" />
      <div className="status-content">
        <h2 id="status-title">Running your local accessibility scan</h2>
        <p id="status-message">{message}</p>
        <progress
          className="scan-progress"
          max={100}
          value={percent}
          aria-label="Scan progress"
          aria-describedby="status-message progress-label"
        >
          {percent}%
        </progress>
        <span className="progress-label" id="progress-label" aria-live="off">
          {phase} · {percent}%
        </span>
        {/* Cancel is outside live region to avoid re-announcement on every progress tick */}
      </div>
      <button
        className="secondary-button cancel-button"
        type="button"
        onClick={onCancel}
        aria-label="Cancel the running accessibility scan"
      >
        Cancel scan
      </button>
    </section>
  );
}
