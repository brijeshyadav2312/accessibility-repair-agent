/**
 * Shared progress contract for every scan runner (page, crawl, flow).
 *
 * Percentages are deliberately capped below 100 while work is in flight: only
 * the job orchestrator may move a job to 100 when the result is persisted.
 */
export interface ScanProgressUpdate {
  phase: string;
  percent: number;
  message?: string;
}

export type ScanProgressReporter = (
  progress: ScanProgressUpdate
) => void | Promise<void>;

export interface ScanHooks {
  onProgress?: ScanProgressReporter;
  /** Optional cancellation signal owned by the scan job orchestrator. */
  signal?: AbortSignal;
}

/** Clamp arbitrary runner output into the in-flight range [0, 99]. */
export function boundedPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(99, Math.round(value)));
}

/** Map completed work onto an inclusive percentage band. */
export function progressBetween(
  completed: number,
  total: number,
  from: number,
  to: number
): number {
  const safeTotal = Math.max(1, total);
  const ratio = Math.max(0, Math.min(1, completed / safeTotal));
  return boundedPercent(from + (to - from) * ratio);
}
