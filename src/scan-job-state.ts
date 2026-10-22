export type ScanJobStatus = 'queued' | 'running' | 'completed' | 'failed' | 'cancelled';

const transitions: Record<ScanJobStatus, readonly ScanJobStatus[]> = {
  queued: ['running', 'cancelled'],
  running: ['queued', 'completed', 'failed', 'cancelled'],
  completed: [],
  failed: [],
  cancelled: [],
};

export function canTransitionScanJob(from: ScanJobStatus, to: ScanJobStatus): boolean {
  return transitions[from].includes(to);
}

export function assertScanJobTransition(from: ScanJobStatus, to: ScanJobStatus): void {
  if (!canTransitionScanJob(from, to)) throw new Error(`Invalid scan job transition: ${from} -> ${to}`);
}

export function isTerminalScanJobStatus(status: ScanJobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

export function transitionScanJob(from: ScanJobStatus, to: ScanJobStatus): ScanJobStatus {
  assertScanJobTransition(from, to);
  return to;
}
