"use client";

import type { ScanJob, ScanScope } from "./ScanForm";
import Icon from "./Icon";

interface ScanStatusProps {
  scanJob: ScanJob | null;
  scanScope: ScanScope;
  onCancel: () => void;
}

export default function ScanStatus({ scanJob, scanScope, onCancel }: ScanStatusProps) {
  const scopeMessage =
    scanScope === "site"
      ? "Discovering same-origin pages and evaluating each rendered state…"
      : scanScope === "flow"
        ? "Executing safe interaction steps and evaluating named UI states…"
        : "Opening the target in an isolated browser and evaluating the rendered DOM…";

  const message = scanJob?.progress.message || scopeMessage;
  const percent = scanJob?.progress.percent ?? 0;
  const phase = scanJob?.progress.phase || "queued";
  const phaseLabel = phase.replace(/-/g, " ");

  return (
    <section className="scan-status" aria-labelledby="scan-status-title">
      <div className="scan-status-head">
        <span className="spinner" aria-hidden="true" />
        <strong id="scan-status-title">Scan progress</strong>
        <span className="scan-percent">{percent}%</span>
      </div>

      <div
        className="progress-track"
        role="progressbar"
        aria-label="Scan progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-valuetext={`${phaseLabel}, ${percent}%`}
      >
        <span className="progress-fill" style={{ width: `${percent}%` }} />
      </div>

      <p className="scan-phase" role="status" aria-live="polite">
        {message}
      </p>
      <p className="scan-phase-sub">
        {phaseLabel} · {percent}%
      </p>

      <button className="button button--ghost-light" type="button" onClick={onCancel}>
        <Icon name="close" size={14} />
        Cancel scan
      </button>
    </section>
  );
}
