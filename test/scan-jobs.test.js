import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  ScanJobOrchestrator,
  assertScanJobTransition,
  boundedPercent,
  canTransitionScanJob,
  progressBetween,
  scanFixture,
} from '../dist/index.js';

const input = { url: 'https://example.com', urlPolicy: { allowHttp: false } };
const result = () => scanFixture({ target: input.url, pages: [{ url: input.url }] });
async function tempStore() { return mkdtemp(join(tmpdir(), 'scan-job-test-')); }
async function cleanup(directory, ...workers) {
  for (const worker of workers) await worker.close();
  await rm(directory, { recursive: true, force: true });
}


test('scan job state transitions accept only valid edges', () => {
  assert.equal(canTransitionScanJob('queued', 'running'), true);
  assert.equal(canTransitionScanJob('queued', 'completed'), false);
  assert.throws(() => assertScanJobTransition('completed', 'running'), /Invalid scan job transition/);
});

test('jobs and events survive a worker reload', async () => {
  const directory = await tempStore();
  const first = new ScanJobOrchestrator({ directory, autoStart: false });
  const created = await first.create(input, { idempotencyKey: 'reload-me' });
  const reloaded = new ScanJobOrchestrator({ directory, runner: async () => result(), autoStart: false });
  assert.equal((await reloaded.get(created.id))?.status, 'queued');
  await reloaded.resume();
  await reloaded.waitForIdle();
  const final = await reloaded.get(created.id);
  assert.equal(final?.status, 'completed');
  assert.equal(final?.result?.target, input.url);
  assert.ok(final?.events.some((event) => event.type === 'completed'));
  await cleanup(directory, first, reloaded);
});

test('idempotency returns one durable job, including concurrent creates', async () => {
  const directory = await tempStore();
  const worker = new ScanJobOrchestrator({ directory, autoStart: false });
  const jobs = await Promise.all([
    worker.create(input, { idempotencyKey: 'same-request' }),
    worker.create(input, { idempotencyKey: 'same-request' }),
  ]);
  assert.equal(jobs[0].id, jobs[1].id);
  await assert.rejects(() => worker.create({ ...input, url: 'https://other.example' }, { idempotencyKey: 'same-request' }), /different scan/);
  await cleanup(directory, worker);
});

test('cancellation is durable and prevents a late runner result from completing the job', async () => {
  const directory = await tempStore();
  let observedAbort = false;
  let startedResolve;
  const started = new Promise((resolve) => { startedResolve = resolve; });
  const worker = new ScanJobOrchestrator({
    directory,
    runner: async (_input, context) => {
      startedResolve();
      await new Promise((resolve) => context.signal.addEventListener('abort', () => { observedAbort = true; resolve(); }, { once: true }));
      return result();
    },
  });
  const created = await worker.create(input);
  await started;
  const cancelled = await worker.cancel(created.id);
  await worker.waitForIdle();
  assert.equal(cancelled.status, 'cancelled');
  assert.equal((await worker.get(created.id))?.status, 'cancelled');
  assert.equal(observedAbort, true);
  await cleanup(directory, worker);
});

test('progress and terminal events are delivered and persisted', async () => {
  const directory = await tempStore();
  const worker = new ScanJobOrchestrator({ directory, runner: async (_input, context) => { await context.reportProgress({ phase: 'axe', percent: 60, message: 'axe complete' }); return result(); } });
  const created = await worker.create(input);
  const events = [];
  const unsubscribe = worker.subscribe(created.id, (event) => events.push(event));
  await worker.waitForIdle();
  unsubscribe();
  const persisted = await worker.get(created.id);
  const types = new Set(events.map((event) => event.type));
  assert.equal(persisted?.status, 'completed');
  assert.ok(types.has('started'));
  assert.ok(types.has('progress'));
  assert.ok(types.has('completed'));
  assert.ok(persisted?.events.some((event) => event.type === 'progress' && event.progress?.phase === 'axe'));
  await cleanup(directory, worker);
});

test('runner progress advances through phases and never moves backwards', async () => {
  const directory = await tempStore();
  const worker = new ScanJobOrchestrator({
    directory,
    runner: async (_input, context) => {
      await context.reportProgress({ phase: 'launching', percent: 20 });
      await context.reportProgress({ phase: 'analyzing', percent: 68, message: 'axe-core running' });
      // A concurrent worker finishing late must not rewind the bar.
      await context.reportProgress({ phase: 'stale-worker', percent: 40 });
      return result();
    },
  });
  const created = await worker.create(input);
  await worker.waitForIdle();
  const final = await worker.get(created.id);
  const percents = final.events
    .filter((event) => event.type === 'progress')
    .map((event) => event.progress.percent);
  assert.deepEqual(percents, [6, 20, 68, 68]);
  assert.ok(final.events.some((event) => event.progress?.phase === 'analyzing'));
  assert.equal(final.progress.percent, 100);
  assert.match(String(final.result.metadata.scanStartedAt), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(typeof final.result.metadata.scanDurationMs, 'number');
  await cleanup(directory, worker);
});

test('progress percentages stay inside the in-flight range', () => {
  assert.equal(progressBetween(0, 10, 20, 94), 20);
  assert.equal(progressBetween(5, 10, 20, 94), 57);
  assert.equal(progressBetween(10, 10, 20, 94), 94);
  assert.equal(progressBetween(0, 0, 20, 94), 20);
  assert.equal(boundedPercent(-12), 0);
  assert.equal(boundedPercent(120), 99);
});

test('only transient failures are retried', async () => {
  const directory = await tempStore();
  let calls = 0;
  const worker = new ScanJobOrchestrator({ directory, retryDelayMs: 0, runner: async () => { calls += 1; if (calls === 1) return scanFixture({ target: input.url, pages: [], status: 'failed', errors: [{ code: 'browser-scan-failed', message: 'browser crashed' }] }); return result(); } });
  const created = await worker.create(input, { maxAttempts: 2 });
  await worker.waitForIdle();
  const final = await worker.get(created.id);
  assert.equal(calls, 2);
  assert.equal(final?.status, 'completed');
  assert.ok(final?.events.some((event) => event.type === 'retrying'));
  await cleanup(directory, worker);
});

test('in-memory auth state is used only by the live worker and never persisted', async () => {
  const directory = await tempStore();
  const authInput = {
    url: 'https://example.com',
    storageState: { cookies: [{ name: 'session', value: 'secret', domain: 'example.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' }], origins: [] },
    role: 'user',
  };
  let sawSecret = false;
  const worker = new ScanJobOrchestrator({ directory, runner: async (received) => { sawSecret = received.storageState?.cookies?.[0]?.value === 'secret'; return result(); } });
  const created = await worker.create(authInput);
  assert.equal(created.input.storageState, undefined);
  assert.doesNotMatch(JSON.stringify(created), /secret/);
  await worker.waitForIdle();
  assert.equal(sawSecret, true);
  assert.equal((await worker.get(created.id))?.status, 'completed');
  await cleanup(directory, worker);
});

test('a worker reload cannot silently downgrade an in-memory authenticated job to anonymous scanning', async () => {
  const directory = await tempStore();
  const authInput = {
    url: 'https://example.com',
    storageState: { cookies: [{ name: 'session', value: 'secret', domain: 'example.com', path: '/', expires: -1, httpOnly: true, secure: true, sameSite: 'Lax' }], origins: [] },
    role: 'admin',
  };
  const first = new ScanJobOrchestrator({ directory, autoStart: false });
  const created = await first.create(authInput);
  const reloaded = new ScanJobOrchestrator({ directory, autoStart: false, runner: async () => result() });
  await reloaded.resume();
  await reloaded.waitForIdle();
  const final = await reloaded.get(created.id);
  assert.equal(final?.status, 'failed');
  assert.equal(final?.error?.code, 'auth-state-unavailable');
  assert.equal(final?.result?.errors[0]?.code, 'auth-state-unavailable');
  await cleanup(directory, first, reloaded);
});

test('sessionStorage values are volatile and never persisted in job records', async () => {
  const directory = await tempStore();
  const authInput = {
    url: 'https://example.com',
    sessionStorage: [{ origin: 'https://example.com', entries: [{ name: 'session-token', value: 'secret-session-value' }] }],
    role: 'user',
  };
  let sawSecret = false;
  const worker = new ScanJobOrchestrator({ directory, runner: async (received) => {
    sawSecret = received.sessionStorage?.[0]?.entries?.[0]?.value === 'secret-session-value';
    return result();
  } });
  const created = await worker.create(authInput);
  assert.doesNotMatch(JSON.stringify(created), /secret-session-value/);
  await worker.waitForIdle();
  assert.equal(sawSecret, true);
  await cleanup(directory, worker);
});
