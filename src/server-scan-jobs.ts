import { ScanJobOrchestrator } from './scan-jobs.js';

declare global {
  // eslint-disable-next-line no-var
  var accessibilityRepairScanJobs: ScanJobOrchestrator | undefined;
}

/** Reuses the local worker across Next.js route module reloads in development. */
export function getScanJobOrchestrator(): ScanJobOrchestrator {
  if (!globalThis.accessibilityRepairScanJobs) {
    globalThis.accessibilityRepairScanJobs = new ScanJobOrchestrator({
      ...(process.env.SCAN_JOB_DIRECTORY ? { directory: process.env.SCAN_JOB_DIRECTORY } : {}),
      concurrency: 1,
      maxAttempts: 2,
    });
  }
  return globalThis.accessibilityRepairScanJobs;
}
