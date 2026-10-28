import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { scanPage, type BrowserScanOptions } from './playwright-scanner.js';
import { crawlSite } from './crawler.js';
import { runInteractiveFlow, type FlowDefinition, type InteractiveFlowRunOptions } from './interactive-flows.js';
import { LocalFileStore } from './local-file-store.js';
import { redactLogData, redactPersistedAuthInput } from './auth-state.js';
import { scanFixture } from './fixture-scanner.js';
import { assertScanJobTransition, isTerminalScanJobStatus, type ScanJobStatus } from './scan-job-state.js';
import type { CrawlConfig, ScanResult } from './types.js';

export interface InteractiveFlowJobInput extends Omit<InteractiveFlowRunOptions, 'page' | 'signal' | 'onProgress'> {
  flow: FlowDefinition;
}
export type ScanJobInput = BrowserScanOptions | CrawlConfig | InteractiveFlowJobInput;
export type ScanJobProgress = { phase: string; percent: number; message?: string };
export type ScanJobError = { code: string; message: string; transient: boolean; attempt: number };
export type ScanJobEventType = 'created' | 'started' | 'progress' | 'retrying' | 'completed' | 'failed' | 'cancelled';

export interface ScanJobEvent {
  id: string;
  jobId: string;
  type: ScanJobEventType;
  status: ScanJobStatus;
  version: number;
  at: string;
  progress?: ScanJobProgress;
  message?: string;
  error?: ScanJobError;
}

export interface ScanJobRecord {
  id: string;
  idempotencyKey?: string;
  input: ScanJobInput;
  status: ScanJobStatus;
  attempt: number;
  maxAttempts: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  progress: ScanJobProgress;
  result?: ScanResult;
  error?: ScanJobError;
  events: ScanJobEvent[];
  /** True when execution needs volatile in-memory auth material that is never persisted. */
  requiresVolatileInput?: boolean;
}

export interface ScanJobRunnerContext {
  signal: AbortSignal;
  reportProgress: (progress: ScanJobProgress) => Promise<void>;
}
export type ScanJobRunner = (input: ScanJobInput, context: ScanJobRunnerContext) => Promise<ScanResult>;
export type ScanJobListener = (event: ScanJobEvent, job: ScanJobRecord) => void;
export interface CreateScanJobOptions { idempotencyKey?: string; maxAttempts?: number; }
export interface ScanJobOrchestratorOptions {
  directory?: string;
  storeDir?: string;
  rootDir?: string;
  runner?: ScanJobRunner;
  scanPage?: ScanJobRunner;
  maxAttempts?: number;
  retryDelayMs?: number;
  concurrency?: number;
  autoStart?: boolean;
}

const DEFAULT_MAX_ATTEMPTS = 2;
const DEFAULT_RETRY_DELAY_MS = 50;
const DEFAULT_DIRECTORY = join(process.cwd(), '.scan-jobs');

function copy<T>(value: T): T { return JSON.parse(JSON.stringify(value)) as T; }
function inputTarget(input: ScanJobInput): string {
  if ('startUrls' in input) return input.startUrls[0] ?? '';
  if ('flow' in input) return input.flow.startUrl;
  return input.url;
}
function transientCode(code: string): boolean {
  return ['browser-scan-failed', 'browser-launch-failed', 'request-failed', 'network-error', 'timeout', 'navigation-timeout', 'target-closed'].includes(code);
}
function isTransientError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /timeout|timed out|econnreset|econnrefused|eai_again|network|temporar|browser.*(?:launch|closed|crash)/i.test(message);
}
function resultError(result: ScanResult, attempt: number): ScanJobError {
  const first = result.errors[0];
  const code = first?.code ?? 'scan-failed';
  const message = String(redactLogData(first?.message ?? 'The scan failed'));
  return { code, message, transient: transientCode(code) || isTransientError(message), attempt };
}
function validateAttempts(value: number | undefined, fallback: number): number {
  const attempts = value ?? fallback;
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > 10) throw new Error('maxAttempts must be an integer between 1 and 10.');
  return attempts;
}
function addEvent(job: ScanJobRecord, type: ScanJobEventType, details: { progress?: ScanJobProgress; message?: string; error?: ScanJobError } = {}): ScanJobRecord {
  const at = new Date().toISOString();
  const version = job.version + 1;
  const event: ScanJobEvent = { id: `${job.id}:${version}`, jobId: job.id, type, status: job.status, version, at, ...details };
  return { ...job, version, updatedAt: at, events: [...job.events, event] };
}

export class ScanJobOrchestrator {
  private readonly jobs: LocalFileStore<ScanJobRecord>;
  private readonly idempotency: LocalFileStore<Record<string, string>>;
  private readonly runner: ScanJobRunner;
  private readonly maxAttempts: number;
  private readonly retryDelayMs: number;
  private readonly concurrency: number;
  private readonly autoStart: boolean;
  private readonly listeners = new Map<string, Set<ScanJobListener>>();
  private readonly controllers = new Map<string, AbortController>();
  private readonly pending: string[] = [];
  private readonly pendingIds = new Set<string>();
  private readonly active = new Set<string>();
  private readonly inFlight = new Set<Promise<void>>();
  private pumping = false;
  private closed = false;
  private creationTail: Promise<void> = Promise.resolve();
  private readonly volatileInputs = new Map<string, ScanJobInput>();

  constructor(options: ScanJobOrchestratorOptions = {}) {
    const directory = options.directory ?? options.storeDir ?? options.rootDir ?? DEFAULT_DIRECTORY;
    this.jobs = new LocalFileStore(join(directory, 'jobs'));
    this.idempotency = new LocalFileStore(join(directory, 'indexes'));
    this.runner = options.runner ?? options.scanPage ?? (async (input, context) => {
      const hooks = { onProgress: context.reportProgress, signal: context.signal };
      if ('startUrls' in input) return crawlSite(input, hooks);
      if ('flow' in input) return runInteractiveFlow(input.flow, { ...input, ...hooks });
      return scanPage(input, hooks);
    });
    this.maxAttempts = validateAttempts(options.maxAttempts, DEFAULT_MAX_ATTEMPTS);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
    this.concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
    this.autoStart = options.autoStart !== false;
    if (options.autoStart !== false) void this.resume();
  }

  async create(input: ScanJobInput, options: CreateScanJobOptions = {}): Promise<ScanJobRecord> {
    let result!: ScanJobRecord;
    let failure: unknown;
    const previous = this.creationTail;
    let release!: () => void;
    this.creationTail = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { result = await this.createExclusive(input, options); } catch (error) { failure = error; }
    finally { release(); }
    if (failure) throw failure;
    return result;
  }

  private async createExclusive(input: ScanJobInput, options: CreateScanJobOptions): Promise<ScanJobRecord> {
    if (!inputTarget(input).trim()) throw new Error('A URL is required to create a scan job.');
    const idempotencyKey = options.idempotencyKey?.trim();
    if (options.idempotencyKey !== undefined && !idempotencyKey) throw new Error('idempotencyKey cannot be empty.');
    const maxAttempts = validateAttempts(options.maxAttempts, this.maxAttempts);
    if (idempotencyKey) {
      const index = await this.idempotency.get('scan-jobs');
      const existingId = index?.[idempotencyKey];
      if (existingId) {
        const existing = await this.get(existingId);
        if (!existing) throw new Error('The idempotency index points to a missing scan job.');
        if (JSON.stringify(existing.input) !== JSON.stringify(redactPersistedAuthInput(input))) throw new Error('The idempotency key is already used for a different scan.');
        return existing;
      }
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const persistedInput = redactPersistedAuthInput(copy(input));
    const requiresVolatileInput = JSON.stringify(persistedInput) !== JSON.stringify(input);
    const initial: ScanJobRecord = { id, ...(idempotencyKey ? { idempotencyKey } : {}), input: persistedInput, ...(requiresVolatileInput ? { requiresVolatileInput: true } : {}), status: 'queued', attempt: 0, maxAttempts, version: 0, createdAt: now, updatedAt: now, progress: { phase: 'queued', percent: 0 }, events: [] };
    if (requiresVolatileInput) this.volatileInputs.set(id, copy(input));
    const job = addEvent(initial, 'created', { progress: initial.progress, message: 'Scan job created.' });
    await this.jobs.set(id, job);
    if (idempotencyKey) await this.idempotency.update('scan-jobs', (index = {}) => ({ ...index, [idempotencyKey]: id }));
    this.enqueue(id);
    this.dispatch(job.events[0]!, job);
    if (this.autoStart) void this.pump();
    return copy(job);
  }

  async get(id: string): Promise<ScanJobRecord | undefined> {
    const job = await this.jobs.get(id);
    return job ? copy(job) : undefined;
  }

  async cancel(id: string): Promise<ScanJobRecord> {
    this.controllers.get(id)?.abort();
    return this.mutate(id, (job) => {
      if (isTerminalScanJobStatus(job.status)) return { job };
      assertScanJobTransition(job.status, 'cancelled');
      const next = { ...job, status: 'cancelled' as const, progress: { phase: 'cancelled', percent: 100 } };
      return { job: next, event: { type: 'cancelled' as const, message: 'Scan job cancelled.' } };
    });
  }

  subscribe(id: string, listener: ScanJobListener, options: { replay?: boolean } = {}): () => void {
    const listeners = this.listeners.get(id) ?? new Set<ScanJobListener>();
    this.listeners.set(id, listeners);
    const seen = new Set<string>();
    const wrapped: ScanJobListener = (event, job) => {
      if (seen.has(event.id)) return;
      seen.add(event.id);
      listener(event, job);
    };
    listeners.add(wrapped);
    if (options.replay !== false) void this.get(id).then((job) => {
      if (!job || !listeners.has(wrapped)) return;
      for (const event of job.events) wrapped(copy(event), copy(job));
    }).catch(() => undefined);
    return () => { listeners.delete(wrapped); if (listeners.size === 0) this.listeners.delete(id); };
  }

  async waitForIdle(): Promise<void> {
    while (this.pending.length > 0 || this.active.size > 0 || this.pumping || this.inFlight.size > 0) await new Promise((resolve) => setTimeout(resolve, 5));
  }
  async close(): Promise<void> {
    this.closed = true;
    this.pending.length = 0;
    this.pendingIds.clear();
    for (const controller of this.controllers.values()) controller.abort();
    await this.waitForIdle();
  }
  async resume(): Promise<void> {
    await mkdir(this.jobs.directory, { recursive: true });
    for (const id of await this.jobs.list()) {
      const job = await this.get(id);
      if (job?.status === 'running' && !this.active.has(id)) {
        await this.mutate(id, (current) => {
          if (current.status !== 'running') return { job: current };
          const next = { ...current, status: 'queued' as const, progress: { phase: 'recovering', percent: 0 } };
          return { job: next, event: { type: 'retrying' as const, message: 'Recovered queued job after worker restart.' } };
        });
      }
      const recovered = await this.get(id);
      if (recovered?.status === 'queued') this.enqueue(id);
    }
    void this.pump();
  }
  createJob(input: ScanJobInput, options?: CreateScanJobOptions): Promise<ScanJobRecord> { return this.create(input, options); }
  getJob(id: string): Promise<ScanJobRecord | undefined> { return this.get(id); }
  cancelJob(id: string): Promise<ScanJobRecord> { return this.cancel(id); }

  private async mutate(id: string, change: (job: ScanJobRecord) => { job: ScanJobRecord; event?: { type: ScanJobEventType; progress?: ScanJobProgress; message?: string; error?: ScanJobError } }): Promise<ScanJobRecord> {
    let emitted: ScanJobEvent | undefined;
    const updated = await this.jobs.update(id, (current) => {
      if (!current) throw new Error(`Scan job not found: ${id}`);
      const result = change(current);
      if (!result.event) return result.job;
      const next = addEvent(result.job, result.event.type, result.event);
      emitted = next.events[next.events.length - 1];
      return next;
    });
    if (emitted) this.dispatch(emitted, updated);
    return copy(updated);
  }
  private enqueue(id: string): void {
    if (this.closed || this.pendingIds.has(id) || this.active.has(id)) return;
    this.pendingIds.add(id);
    this.pending.push(id);
  }
  private dispatch(event: ScanJobEvent, job: ScanJobRecord): void {
    for (const listener of this.listeners.get(job.id) ?? []) try { listener(copy(event), copy(job)); } catch { /* listener errors are isolated */ }
  }
  private async pump(): Promise<void> {
    if (this.pumping || this.closed) return;
    this.pumping = true;
    try {
      while (!this.closed && (this.pending.length > 0 || this.active.size > 0)) {
        while (!this.closed && this.active.size < this.concurrency && this.pending.length > 0) {
          const id = this.pending.shift()!;
          this.pendingIds.delete(id);
          if (this.active.has(id)) continue;
          this.active.add(id);
          const task = this.run(id).finally(async () => {
            this.active.delete(id);
            const latest = await this.get(id);
            if (latest?.status === 'queued') this.enqueue(id);
            void this.pump();
          });
          this.inFlight.add(task);
          void task.then(() => this.inFlight.delete(task), () => this.inFlight.delete(task));
        }
        if (this.active.size > 0) await new Promise((resolve) => setTimeout(resolve, 1));
      }
    } finally { this.pumping = false; }
  }
  private async run(id: string): Promise<void> {
    const queued = await this.get(id);
    if (!queued || queued.status !== 'queued') return;
    const started = await this.mutate(id, (current) => {
      if (current.status !== 'queued') return { job: current };
      assertScanJobTransition(current.status, 'running');
      const next = { ...current, status: 'running' as const, attempt: current.attempt + 1, progress: { phase: 'starting', percent: 5 } };
      return { job: next, event: { type: 'started' as const, progress: next.progress, message: 'Scan started.' } };
    });
    if (started.status !== 'running') return;
    const controller = new AbortController();
    this.controllers.set(id, controller);
    const context: ScanJobRunnerContext = {
      signal: controller.signal,
      reportProgress: async (progress) => this.mutate(id, (current) => {
        if (current.status !== 'running') return { job: current };
        // Concurrent crawler workers can finish out of order; a progress bar must
        // never move backwards, so keep the highest percentage reported so far.
        const percent = Math.max(current.progress.percent, Math.max(0, Math.min(99, Math.round(progress.percent))));
        const bounded = { ...progress, percent };
        return { job: { ...current, progress: bounded }, event: { type: 'progress' as const, progress: bounded, ...(progress.message === undefined ? {} : { message: progress.message }) } };
      }).then(() => undefined),
    };
    try {
      await context.reportProgress({ phase: 'preparing', percent: 6, message: 'Preparing the scan worker.' });
      const executionInput = this.volatileInputs.get(id);
      if (started.requiresVolatileInput && !executionInput) {
        const result = scanFixture({
          target: inputTarget(started.input),
          pages: [],
          status: 'failed',
          errors: [{ code: 'auth-state-unavailable', message: 'This job requires local in-memory authentication state that is no longer available after worker restart.', route: inputTarget(started.input) }],
          metadata: { scanner: 'scan-job' },
        });
        await this.mutate(id, (latest) => ({ job: { ...latest, status: 'failed' as const, progress: { phase: 'failed', percent: 100 }, result, error: { code: 'auth-state-unavailable', message: result.errors[0]!.message, transient: false, attempt: latest.attempt } }, event: { type: 'failed' as const, message: result.errors[0]!.message, error: { code: 'auth-state-unavailable', message: result.errors[0]!.message, transient: false, attempt: latest.attempt } } }));
        return;
      }
      const runStartedAt = Date.now();
      const result = await this.runner(executionInput ?? started.input, context);
      // Every report records when the run actually executed, independent of
      // when the job was queued or persisted.
      result.metadata = {
        ...result.metadata,
        scanStartedAt: new Date(runStartedAt).toISOString(),
        scanCompletedAt: new Date().toISOString(),
        scanDurationMs: Date.now() - runStartedAt,
      };
      const current = await this.get(id);
      if (!current || current.status !== 'running') return;
      const error = result.status === 'failed' ? resultError(result, current.attempt) : undefined;
      if (error?.transient && current.attempt < current.maxAttempts) {
        const retrying = await this.mutate(id, (latest) => ({ job: { ...latest, status: 'queued' as const, progress: { phase: 'retrying', percent: 0 }, error }, event: { type: 'retrying' as const, error, message: `Transient failure; retry ${current.attempt + 1} of ${current.maxAttempts}.` } }));
        if (retrying.status === 'queued') await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
        return;
      }
      await this.mutate(id, (latest) => {
        if (latest.status !== 'running') return { job: latest };
        if (error) return { job: { ...latest, status: 'failed' as const, progress: { phase: 'failed', percent: 100 }, result, error }, event: { type: 'failed' as const, error, message: error.message } };
        return { job: { ...latest, status: 'completed' as const, progress: { phase: 'completed', percent: 100 }, result }, event: { type: 'completed' as const, message: 'Scan completed.' } };
      });
    } catch (caught) {
      const latest = await this.get(id);
      if (!latest || latest.status !== 'running') return;
       const caughtCode = caught instanceof Error && 'code' in caught && typeof caught.code === 'string' ? String(caught.code) : 'worker-error';
        const message = String(redactLogData(caught instanceof Error ? caught.message : String(caught)));
        const error: ScanJobError = { code: caughtCode, message, transient: isTransientError(message), attempt: latest.attempt };
      if (error.transient && latest.attempt < latest.maxAttempts) {
        await this.mutate(id, (current) => ({ job: { ...current, status: 'queued' as const, progress: { phase: 'retrying', percent: 0 }, error }, event: { type: 'retrying' as const, error, message: `Transient failure; retry ${latest.attempt + 1} of ${latest.maxAttempts}.` } }));
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs));
      } else await this.mutate(id, (current) => {
        if (current.status !== 'running') return { job: current };
        return { job: { ...current, status: 'failed' as const, progress: { phase: 'failed', percent: 100 }, error }, event: { type: 'failed' as const, error, message: error.message } };
      });
    } finally {
      this.controllers.delete(id);
      const latest = await this.get(id);
      if (latest && isTerminalScanJobStatus(latest.status)) this.volatileInputs.delete(id);
    }
  }
}

export function createScanJobOrchestrator(options?: ScanJobOrchestratorOptions): ScanJobOrchestrator { return new ScanJobOrchestrator(options); }
export { assertScanJobTransition, canTransitionScanJob, isTerminalScanJobStatus, transitionScanJob } from './scan-job-state.js';
export type { ScanJobStatus } from './scan-job-state.js';
