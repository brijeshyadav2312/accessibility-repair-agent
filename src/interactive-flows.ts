import { chromium, firefox, webkit, type Browser, type BrowserContext, type Locator, type Page } from 'playwright';
import { scanPageInContext, type BrowserName } from './playwright-scanner.js';
import { validateUrlSafety, type SafeUrl, type UrlSafetyPolicy } from './url-safety.js';
import { sha256, stableStringify, uniqueSorted } from './stable.js';
import { applySessionStorageSetup, applyStorageStateToPage, authMetadataFields, classifyPageAuthFailure, redactLogData, redactUrl, resolveAuthState, type AuthStateOptions, type StorageStateSource } from './auth-state.js';
import type { ScanError, ScanFinding, ScanPageResult, ScanResult } from './types.js';

export const INTERACTIVE_FLOW_SCHEMA_VERSION = 1 as const;

export type LocatorSpec =
  | { role: string; name?: string; exact?: boolean }
  | { strategy: 'role' | 'label' | 'testId' | 'text' | 'css' | 'xpath'; value: string; name?: string; exact?: boolean }
  | { label: string; exact?: boolean }
  | { testId: string }
  | { text: string; exact?: boolean }
  | { css: string }
  | { xpath: string };

export type FlowAction =
  | { type: 'goto'; url: string }
  | { type: 'click'; locator: LocatorSpec }
  | { type: 'fill'; locator: LocatorSpec; value: string }
  | { type: 'press'; locator: LocatorSpec; key: string }
  | { type: 'hover'; locator: LocatorSpec }
  | { type: 'scroll'; amount: number; direction: 'up' | 'down' }
  | { type: 'waitFor'; locator: LocatorSpec; state?: 'visible' | 'attached' | 'hidden'; timeoutMs?: number }
  | { type: 'waitForUrl'; pattern: string; timeoutMs?: number }
  | { type: 'scan'; stateId: string; tags?: string[] };

export type FlowStep = FlowAction;

export interface FlowLimits {
  maxActions?: number;
  maxSteps?: number;
  maxDurationMs?: number;
  maxNavigationCount?: number;
  actionTimeoutMs?: number;
}

export interface FlowDefinition {
  id: string;
  version: number;
  schemaVersion?: 1;
  name?: string;
  startUrl: string;
  steps: FlowAction[];
  limits?: FlowLimits;
  allowedOrigins?: string[];
  sameOrigin?: boolean;
  urlPolicy?: UrlSafetyPolicy;
  authState?: AuthStateOptions;
}

export interface InteractiveFlowRunOptions {
  page?: Page;
  browser?: BrowserName;
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  tags?: string[];
  urlPolicy?: UrlSafetyPolicy;
  userAgent?: string;
  colorScheme?: 'light' | 'dark';
  reducedMotion?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: { phase: string; percent: number; message?: string }) => Promise<void> | void;
  storageState?: StorageStateSource;
  allowedLocalRoot?: string;
  role?: AuthStateOptions['role'];
  expiresAt?: string | number;
  sessionStorage?: AuthStateOptions['sessionStorage'];
  authState?: AuthStateOptions;
}

export type FlowActionStatus = 'pending' | 'running' | 'completed' | 'failed' | 'aborted' | 'skipped';

export interface FlowActionManifestEntry {
  index: number;
  type: string;
  status: FlowActionStatus;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  route?: string;
  stateId?: string;
  locatorStrategy?: string;
  error?: ScanError;
}

export interface FlowExecutionManifest {
  schemaVersion: 1;
  flowId: string;
  flowVersion: number;
  startedAt: string;
  completedAt: string;
  status: 'completed' | 'partial' | 'failed' | 'aborted';
  navigationCount: number;
  actions: FlowActionManifestEntry[];
  errors: ScanError[];
}

export interface InteractiveFlowResult extends ScanResult {
  flow: { id: string; version: number; schemaVersion: 1 };
  manifest: FlowExecutionManifest;
  checkpoints: ScanResult[];
}

export type InteractiveFlowManifest = FlowExecutionManifest;
export type FlowManifest = FlowExecutionManifest;
export type FlowRunResult = InteractiveFlowResult;

export class FlowValidationError extends Error {
  constructor(public readonly issues: string[], public readonly code = 'invalid-flow') {
    super(`Invalid interactive flow: ${issues.join(' ')}`);
    this.name = 'FlowValidationError';
  }
}

export class FlowExecutionError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'FlowExecutionError';
  }
}

const DEFAULT_LIMITS: Required<FlowLimits> = {
  maxActions: 100,
  maxSteps: 100,
  maxDurationMs: 120_000,
  maxNavigationCount: 25,
  actionTimeoutMs: 30_000,
};
const DESTRUCTIVE_WORDS = /(?:^|[\s_/#.=:?\[\]-])(delete|destroy|remove|drop|purchase|buy|pay|checkout|charge|invite|revoke|cancel-account|close-account|reset-password|change-password|submit|download)(?:$|[\s_/#.=:?\[\]-])/i;
const DOWNLOAD_URL = /\.(?:zip|tar|gz|pdf|docx?|xlsx?|pptx?|csv)(?:[?#]|$)/i;
const SAFE_KEY = /^[A-Za-z][A-Za-z0-9_:-]{0,63}$/;

function browserType(name: BrowserName) {
  if (name === 'firefox') return firefox;
  if (name === 'webkit') return webkit;
  return chromium;
}

function issueForAction(index: number, message: string): string {
  return `Action ${index}: ${message}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function locatorText(locator: LocatorSpec): string {
  if ('strategy' in locator) return `${locator.strategy} ${locator.value} ${locator.name ?? ''}`;
  if ('role' in locator) return `${locator.role} ${locator.name ?? ''}`;
  if ('label' in locator) return locator.label;
  if ('testId' in locator) return locator.testId;
  if ('text' in locator) return locator.text;
  if ('css' in locator) return locator.css;
  return locator.xpath;
}

function locatorStrategy(locator: LocatorSpec): string {
  if ('strategy' in locator) return locator.strategy;
  if ('role' in locator) return 'role';
  if ('label' in locator) return 'label';
  if ('testId' in locator) return 'testId';
  if ('text' in locator) return 'text';
  if ('css' in locator) return 'css';
  return 'xpath';
}

function validateLocator(locator: unknown, index: number): locator is LocatorSpec {
  if (!isRecord(locator)) throw new FlowValidationError([issueForAction(index, 'requires a locator object.')]);
  const keys = Object.keys(locator);
  const strategyKeys = ['role', 'label', 'testId', 'text', 'css', 'xpath'].filter((key) => key in locator);
  const hasStructuredStrategy = locator.strategy !== undefined;
  if ((hasStructuredStrategy && (typeof locator.strategy !== 'string' || typeof locator.value !== 'string')) || (!hasStructuredStrategy && strategyKeys.length !== 1) || (hasStructuredStrategy && !['role', 'label', 'testId', 'text', 'css', 'xpath'].includes(locator.strategy as string)) || keys.some((key) => !['role', 'name', 'exact', 'label', 'testId', 'text', 'css', 'xpath', 'strategy', 'value'].includes(key))) {
    throw new FlowValidationError([issueForAction(index, 'has an unsupported or ambiguous locator.')]);
  }
  const strategy = hasStructuredStrategy ? String(locator.strategy) : strategyKeys[0]!;
  const locatorValue = hasStructuredStrategy ? locator.value : locator[strategy];
  if (typeof locatorValue !== 'string' || locatorValue.trim() === '' || locatorValue.length > 512) {
    throw new FlowValidationError([issueForAction(index, 'has an empty or oversized locator.')]);
  }
  if (strategy === 'role' && !/^[a-z][a-z0-9-]*$/i.test((hasStructuredStrategy ? locator.value : locator.role) as string)) {
    throw new FlowValidationError([issueForAction(index, 'has an invalid role locator.')]);
  }
  if (strategy === 'xpath' && /(?:javascript:|evaluate|function\s*\()/i.test((hasStructuredStrategy ? locator.value : locator.xpath) as string)) {
    throw new FlowValidationError([issueForAction(index, 'contains an unsafe XPath expression.')]);
  }
  if (strategy === 'css' && /(?:javascript:|evaluate|function\s*\()/i.test((hasStructuredStrategy ? locator.value : locator.css) as string)) {
    throw new FlowValidationError([issueForAction(index, 'contains an unsafe CSS locator.')]);
  }
  if (Object.hasOwn(locator, 'exact') && typeof locator.exact !== 'boolean') {
    throw new FlowValidationError([issueForAction(index, 'has a non-boolean locator exact flag.')]);
  }
  if (DESTRUCTIVE_WORDS.test(locatorText(locator as LocatorSpec))) {
    throw new FlowValidationError([issueForAction(index, 'targets a destructive control.')]);
  }
  return true;
}

function validateFlow(flow: unknown): asserts flow is FlowDefinition {
  const issues: string[] = [];
  if (!isRecord(flow)) throw new FlowValidationError(['Flow must be an object.']);
  if (typeof flow.id !== 'string' || !SAFE_KEY.test(flow.id)) issues.push('Flow id must be a short stable identifier.');
  if (flow.version !== 1) issues.push('Only flow version 1 is supported.');
  if (flow.schemaVersion !== undefined && flow.schemaVersion !== 1) issues.push('Only schema version 1 is supported.');
  if (typeof flow.startUrl !== 'string' || flow.startUrl.trim() === '') issues.push('Flow startUrl is required.');
  if (!Array.isArray(flow.steps)) issues.push('Flow steps must be an array.');
  if (flow.allowedOrigins !== undefined && (!Array.isArray(flow.allowedOrigins) || flow.allowedOrigins.some((origin) => typeof origin !== 'string'))) issues.push('allowedOrigins must contain only strings.');
  if (flow.sameOrigin === false && (!Array.isArray(flow.allowedOrigins) || flow.allowedOrigins.length === 0)) issues.push('sameOrigin=false requires an explicit allowedOrigins list.');
  if (issues.length) throw new FlowValidationError(issues);

  const steps = flow.steps as unknown[];
  const limits = isRecord(flow.limits) ? flow.limits : {};
  const maxActions = typeof limits.maxActions === 'number' ? limits.maxActions : typeof limits.maxSteps === 'number' ? limits.maxSteps : DEFAULT_LIMITS.maxActions;
  if (!Number.isInteger(maxActions) || maxActions < 1) issues.push('maxActions must be a positive integer.');
  if (steps.length > maxActions) issues.push(`Flow has ${steps.length} actions; maxActions is ${maxActions}.`);
  for (const [index, raw] of steps.entries()) {
    if (!isRecord(raw) || typeof raw.type !== 'string') {
      issues.push(issueForAction(index, 'must have a supported type.'));
      continue;
    }
    const type = raw.type;
    const allowedKeys: Record<string, string[]> = {
      goto: ['type', 'url'], click: ['type', 'locator'], fill: ['type', 'locator', 'value'], press: ['type', 'locator', 'key'],
      hover: ['type', 'locator'], scroll: ['type', 'amount', 'direction'], waitFor: ['type', 'locator', 'state', 'timeoutMs'],
      waitForUrl: ['type', 'pattern', 'timeoutMs'], scan: ['type', 'stateId', 'tags'],
    };
    if (!['goto', 'click', 'fill', 'press', 'hover', 'scroll', 'waitFor', 'waitForUrl', 'scan'].includes(type)) {
      issues.push(issueForAction(index, `type '${type}' is unsupported; destructive and arbitrary-code actions are rejected.`));
      continue;
    }
    if (Object.keys(raw).some((key) => !allowedKeys[type]!.includes(key))) {
      issues.push(issueForAction(index, 'contains unsupported fields; arbitrary code and hidden actions are rejected.'));
    }
    if (type === 'goto') {
      if (typeof raw.url !== 'string' || raw.url.trim() === '' || /^\s*javascript:/i.test(raw.url) || DOWNLOAD_URL.test(raw.url)) issues.push(issueForAction(index, 'requires a safe, non-download HTTP(S) URL.'));
    } else if (type === 'click' || type === 'fill' || type === 'press' || type === 'hover' || type === 'waitFor') {
      try { validateLocator(raw.locator, index); } catch (error) { if (error instanceof FlowValidationError) issues.push(...error.issues); else throw error; }
      if (type === 'fill' && typeof raw.value !== 'string') issues.push(issueForAction(index, 'fill value must be a string.'));
      if (type === 'press' && (typeof raw.key !== 'string' || !/^[A-Za-z0-9_+:-]{1,40}$/.test(raw.key))) issues.push(issueForAction(index, 'press key is not supported.'));
      if (type === 'waitFor' && raw.state !== undefined && !['visible', 'attached', 'hidden'].includes(String(raw.state))) issues.push(issueForAction(index, 'waitFor state is unsupported.'));
    } else if (type === 'scroll') {
      if (typeof raw.amount !== 'number' || !Number.isFinite(raw.amount) || !Number.isInteger(raw.amount) || raw.amount <= 0 || raw.amount > 10_000 || !['up', 'down'].includes(String(raw.direction))) issues.push(issueForAction(index, 'scroll requires a positive bounded amount and up/down direction.'));
    } else if (type === 'waitForUrl') {
      if (typeof raw.pattern !== 'string' || raw.pattern.trim() === '' || /^\s*javascript:/i.test(raw.pattern)) issues.push(issueForAction(index, 'requires a safe URL pattern.'));
    } else if (type === 'scan') {
      if (typeof raw.stateId !== 'string' || !SAFE_KEY.test(raw.stateId)) issues.push(issueForAction(index, 'scan stateId must be a stable identifier.'));
      if (raw.tags !== undefined && (!Array.isArray(raw.tags) || raw.tags.some((tag) => typeof tag !== 'string'))) issues.push(issueForAction(index, 'scan tags must contain only strings.'));
    }
  }
  for (const [name, value] of Object.entries(limits)) {
    if (value !== undefined && (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)) issues.push(`${name} must be a positive number.`);
  }
  if (issues.length) throw new FlowValidationError(issues);
}

export function validateInteractiveFlow(flow: unknown): FlowDefinition {
  validateFlow(flow);
  return flow;
}

function mergedPolicy(flow: FlowDefinition, options: InteractiveFlowRunOptions): UrlSafetyPolicy {
  const policy = { ...(flow.urlPolicy ?? {}), ...(options.urlPolicy ?? {}) };
  if (flow.allowedOrigins !== undefined) policy.allowedOrigins = flow.allowedOrigins;
  return policy;
}

function flowAuthOptions(flow: FlowDefinition, options: InteractiveFlowRunOptions): AuthStateOptions | undefined {
  if (options.authState) return options.authState;
  if (flow.authState) return flow.authState;
  if (options.storageState === undefined && options.role === undefined && options.expiresAt === undefined && options.sessionStorage === undefined) return undefined;
  return {
    ...(options.storageState === undefined ? {} : { storageState: options.storageState }),
    ...(options.allowedLocalRoot === undefined ? {} : { allowedLocalRoot: options.allowedLocalRoot }),
    ...(options.role === undefined ? {} : { role: options.role }),
    ...(options.expiresAt === undefined ? {} : { expiresAt: options.expiresAt }),
    ...(options.sessionStorage === undefined ? {} : { sessionStorage: options.sessionStorage }),
  };
}

function sameOriginAllowed(candidate: SafeUrl, startOrigin: string, flow: FlowDefinition): boolean {
  if (flow.sameOrigin !== false) return candidate.origin === startOrigin;
  return flow.allowedOrigins?.some((origin) => {
    try { return new URL(origin).origin === candidate.origin; } catch { return false; }
  }) === true;
}

async function safeUrl(input: string, currentUrl: string, policy: UrlSafetyPolicy, flow: FlowDefinition, startOrigin: string): Promise<SafeUrl> {
  let resolved: string;
  try { resolved = new URL(input, currentUrl).toString(); } catch { throw new FlowExecutionError('unsafe-url', 'URL is not valid.'); }
  let parsed: URL;
  try { parsed = new URL(resolved); } catch { throw new FlowExecutionError('unsafe-url', 'URL is not valid.'); }
  if (flow.sameOrigin !== false && parsed.origin !== startOrigin) throw new FlowExecutionError('cross-origin', 'Navigation is outside the flow origin policy.');
  if (flow.sameOrigin === false && !flow.allowedOrigins?.some((origin) => { try { return new URL(origin).origin === parsed.origin; } catch { return false; } })) throw new FlowExecutionError('cross-origin', 'Navigation is outside the flow origin policy.');
  const result = await validateUrlSafety(resolved, policy);
  if (!result.ok) throw new FlowExecutionError(`url-${result.code}`, result.message);
  if (!sameOriginAllowed(result, startOrigin, flow)) throw new FlowExecutionError('cross-origin', 'Navigation is outside the flow origin policy.');
  return result;
}

function locatorFor(page: Page, spec: LocatorSpec): Locator {
  if ('strategy' in spec) {
    if (spec.strategy === 'role') return page.getByRole(spec.value as never, { ...(spec.name === undefined ? {} : { name: spec.name }), exact: spec.exact ?? true });
    if (spec.strategy === 'label') return page.getByLabel(spec.value, { exact: spec.exact ?? true });
    if (spec.strategy === 'testId') return page.getByTestId(spec.value);
    if (spec.strategy === 'text') return page.getByText(spec.value, { exact: spec.exact ?? true });
    if (spec.strategy === 'css') return page.locator(spec.value);
    return page.locator(`xpath=${spec.value}`);
  }
  if ('role' in spec) return page.getByRole(spec.role as never, { ...(spec.name === undefined ? {} : { name: spec.name }), exact: spec.exact ?? true });
  if ('label' in spec) return page.getByLabel(spec.label, { exact: spec.exact ?? true });
  if ('testId' in spec) return page.getByTestId(spec.testId);
  if ('text' in spec) return page.getByText(spec.text, { exact: spec.exact ?? true });
  if ('css' in spec) return page.locator(spec.css);
  return page.locator(`xpath=${spec.xpath}`);
}

async function guardLocatorTarget(locator: Locator, action: FlowAction, currentUrl: string, policy: UrlSafetyPolicy, flow: FlowDefinition, startOrigin: string): Promise<void> {
  if (action.type === 'click') {
    const href = await locator.getAttribute('href');
    const formaction = await locator.getAttribute('formaction');
    const target = await locator.getAttribute('target');
    if (target && target !== '_self') throw new FlowExecutionError('popup-blocked', 'Popup and new-window targets are not allowed.');
    if (await locator.getAttribute('type') === 'submit' || formaction) throw new FlowExecutionError('submit-blocked', 'Form submission is not allowed.');
    const destination = href ?? formaction;
    if (destination && /^\s*javascript:/i.test(destination)) throw new FlowExecutionError('javascript-blocked', 'JavaScript URLs are not allowed.');
    if (destination && DOWNLOAD_URL.test(destination)) throw new FlowExecutionError('download-blocked', 'Download links are not allowed.');
    if (destination) await safeUrl(destination, currentUrl, policy, flow, startOrigin);
  } else if (action.type === 'fill' && (await locator.getAttribute('type')) === 'file') {
    throw new FlowExecutionError('upload-blocked', 'File uploads are not allowed.');
  } else if (action.type === 'press' && /^(?:Enter|NumpadEnter)$/i.test(action.key)) {
    throw new FlowExecutionError('submit-blocked', 'Enter cannot be used because it may submit a form.');
  }
}

async function strictLocator(locator: Locator, action: string, allowZero = false): Promise<void> {
  const count = await locator.count();
  if (count > 1 || (!allowZero && count !== 1)) throw new FlowExecutionError('locator-ambiguous', `${action} locator resolved to ${count} elements; exactly one is required.`);
}

function abortError(): FlowExecutionError {
  return new FlowExecutionError('aborted', 'Interactive flow aborted.');
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

async function withSignal<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return promise;
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    const cleanup = () => signal.removeEventListener('abort', onAbort);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then((value) => { cleanup(); resolve(value); }, (error) => { cleanup(); reject(error); });
  });
}

function matchesUrlPattern(url: URL, pattern: string, currentUrl: string): boolean {
  let expected = pattern;
  try { expected = new URL(pattern, currentUrl).toString(); } catch { return false; }
  const escaped = expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(url.toString());
}

function mergeFinding(left: ScanFinding, right: ScanFinding): ScanFinding {
  return { ...left, occurrences: [...left.occurrences, ...right.occurrences] };
}

function mergeScanResults(target: ScanResult | undefined, next: ScanResult, flowTarget: string): ScanResult {
  if (!target) return next;
  const findings = new Map<string, ScanFinding>();
  for (const finding of [...target.findings, ...next.findings]) {
    const prior = findings.get(finding.fingerprint);
    findings.set(finding.fingerprint, prior ? mergeFinding(prior, finding) : finding);
  }
  const passes = new Map<string, { count: number; routes: Set<string> }>();
  for (const pass of [...target.passes, ...next.passes]) {
    const current = passes.get(pass.ruleId) ?? { count: 0, routes: new Set<string>() };
    current.count += pass.count;
    for (const route of pass.routes) current.routes.add(route);
    passes.set(pass.ruleId, current);
  }
  const allFindings = [...findings.values()].sort((left, right) => left.fingerprint.localeCompare(right.fingerprint));
  const pages: ScanPageResult[] = [...target.pages, ...next.pages];
  const errors = [...target.errors, ...next.errors];
  const status = target.status === 'failed' || next.status === 'failed' ? 'partial' : target.status === 'partial' || next.status === 'partial' ? 'partial' : 'completed';
  const configHash = sha256(stableStringify({ target: flowTarget, pages, findings: allFindings.map(({ fingerprint, occurrences }) => ({ fingerprint, occurrences })) }));
  return {
    ...target,
    schemaVersion: 1,
    target: flowTarget,
    scanFingerprint: `scan_${configHash.slice(0, 32)}`,
    status,
    pages,
    findings: allFindings,
    violations: allFindings.filter((finding) => finding.kind === 'violation'),
    incomplete: allFindings.filter((finding) => finding.kind === 'incomplete'),
    passes: [...passes.entries()].map(([ruleId, pass]) => ({ ruleId, count: pass.count, routes: uniqueSorted([...pass.routes]) })).sort((left, right) => left.ruleId.localeCompare(right.ruleId)),
    errors,
    metadata: { ...target.metadata, ...next.metadata, flowCheckpoints: pages.length },
    ...(next.artifacts === undefined && target.artifacts === undefined ? {} : { artifacts: next.artifacts ?? target.artifacts }),
  };
}

async function preflightActionUrls(flow: FlowDefinition, start: SafeUrl, policy: UrlSafetyPolicy): Promise<void> {
  let current = start.url;
  for (const [index, action] of flow.steps.entries()) {
    if (action.type === 'goto') {
      if (DOWNLOAD_URL.test(action.url)) throw new FlowValidationError([issueForAction(index, 'download navigation is rejected.')]);
      const destination = await safeUrl(action.url, current, policy, flow, start.origin);
      current = destination.url;
    } else if (action.type === 'waitForUrl') {
      let patternUrl: URL;
      try { patternUrl = new URL(action.pattern, current); } catch { throw new FlowValidationError([issueForAction(index, 'waitForUrl pattern is invalid.')]); }
      const checked = await validateUrlSafety(patternUrl.toString(), policy);
      if (!checked.ok) throw new FlowValidationError([issueForAction(index, `waitForUrl pattern is unsafe: ${checked.message}`)]);
      if (!sameOriginAllowed(checked, start.origin, flow)) throw new FlowValidationError([issueForAction(index, 'waitForUrl pattern is outside the flow origin policy.')]);
    }
  }
}

function errorFor(error: unknown, route: string): ScanError {
  if (error instanceof FlowExecutionError) return { code: `flow-${error.code}`, message: String(redactLogData(error.message)), route: redactUrl(route) };
  return { code: 'flow-action-failed', message: String(redactLogData(error instanceof Error ? error.message : String(error))), route: redactUrl(route) };
}

/** Executes a declarative, bounded, read-only flow against a caller-owned or new Playwright page. */
export async function runInteractiveFlow(flowInput: unknown, options: InteractiveFlowRunOptions = {}): Promise<InteractiveFlowResult> {
  const flow = validateInteractiveFlow(flowInput);
  const limits = { ...DEFAULT_LIMITS, ...(flow.limits ?? {}) };
  limits.maxActions = flow.limits?.maxActions ?? flow.limits?.maxSteps ?? DEFAULT_LIMITS.maxActions;
  const timeoutMs = Math.min(options.timeoutMs ?? limits.maxDurationMs, limits.maxDurationMs);
  const policy = mergedPolicy(flow, options);
  let resolvedAuth: Awaited<ReturnType<typeof resolveAuthState>>;
  try { resolvedAuth = await resolveAuthState(flowAuthOptions(flow, options)); }
  catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof Error && 'code' in error && typeof error.code === 'string' ? String(error.code) : 'auth-state-invalid';
    throw new FlowValidationError([`auth state (${code}): ${message}`], `auth-${code}`);
  }
  const start = await validateUrlSafety(flow.startUrl, policy);
  if (!start.ok) throw new FlowValidationError([`startUrl is unsafe: ${start.message}`]);
  if (flow.sameOrigin === false && (!flow.allowedOrigins || !flow.allowedOrigins.includes(start.origin))) throw new FlowValidationError(['startUrl origin must be included in allowedOrigins.']);
  await preflightActionUrls(flow, start, policy);

  const startedAt = new Date().toISOString();
  const manifest: FlowExecutionManifest = {
    schemaVersion: 1,
    flowId: flow.id,
    flowVersion: flow.version,
    startedAt,
    completedAt: startedAt,
    status: 'failed',
    navigationCount: 0,
    actions: flow.steps.map((step, index) => ({ index, type: step.type, status: 'pending' })),
    errors: [],
  };
  const checkpoints: ScanResult[] = [];
  let aggregate: ScanResult | undefined;
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  let page = options.page;
  const signal = options.signal;
  const flowStarted = Date.now();
  let currentUrl = start.url;
  let lastNavigationUrl = '';
  const downloads: string[] = [];
  let navigationGuard: ((route: import('playwright').Route) => Promise<void>) | undefined;

  try {
    throwIfAborted(signal);
    await options.onProgress?.({ phase: 'flow-starting', percent: 8, message: 'Starting the interactive flow.' });
    if (!page) {
      browser = await browserType(options.browser ?? 'chromium').launch({ headless: true });
      context = await browser.newContext({
        viewport: options.viewport ?? { width: 1440, height: 900 },
        ...(options.userAgent === undefined ? {} : { userAgent: options.userAgent }),
        ...(options.colorScheme === undefined ? {} : { colorScheme: options.colorScheme }),
        ...(options.reducedMotion ? { reducedMotion: 'reduce' as const } : {}),
        ...(resolvedAuth ? { storageState: resolvedAuth.storageState } : {}),
      });
      page = await context.newPage();
    }
    if (resolvedAuth) {
      await applyStorageStateToPage(page, resolvedAuth.storageState);
      await applySessionStorageSetup(context ?? page, resolvedAuth.sessionStorage);
    }
    page.setDefaultTimeout(Math.min(limits.actionTimeoutMs, timeoutMs));
    page.setDefaultNavigationTimeout(Math.min(limits.actionTimeoutMs, timeoutMs));
    page.on('download', (download) => { downloads.push(download.suggestedFilename()); void download.cancel().catch(() => undefined); });
    navigationGuard = async (route) => {
      const request = route.request();
      if (!request.isNavigationRequest()) { await route.continue(); return; }
      try { await safeUrl(request.url(), currentUrl, policy, flow, start.origin); await route.continue(); }
      catch { await route.abort(); }
    };
    await page.route('**/*', navigationGuard);
    const initialResponse = await withSignal(page.goto(start.url, { waitUntil: 'domcontentloaded', timeout: Math.min(limits.actionTimeoutMs, timeoutMs) }), signal);
    manifest.navigationCount = 1;
    currentUrl = page.url();
    lastNavigationUrl = currentUrl;
    const first = await safeUrl(currentUrl, start.url, policy, flow, start.origin);
    currentUrl = first.url;
    if (resolvedAuth) {
      const authFailure = await classifyPageAuthFailure(page, initialResponse?.status());
      if (authFailure) throw new FlowExecutionError(authFailure.code, authFailure.message);
    }

    for (const [index, action] of flow.steps.entries()) {
      throwIfAborted(signal);
      if (Date.now() - flowStarted >= timeoutMs) throw new FlowExecutionError('timeout', 'Flow duration limit exceeded.');
      if (manifest.navigationCount > limits.maxNavigationCount) throw new FlowExecutionError('navigation-limit', 'Flow navigation limit exceeded.');
      const entry = manifest.actions[index]!;
      if ('locator' in action) entry.locatorStrategy = locatorStrategy(action.locator);
      entry.status = 'running';
      entry.startedAt = new Date().toISOString();
      const actionStarted = Date.now();
      try {
        await options.onProgress?.({
          phase: `flow-${action.type}`,
          percent: Math.min(95, 10 + Math.floor((index / Math.max(flow.steps.length, 1)) * 80)),
          message: `Running flow action ${index + 1} of ${flow.steps.length}: ${action.type}.`,
        });
        const actionTimeout = Math.min(limits.actionTimeoutMs, Math.max(1, timeoutMs - (Date.now() - flowStarted)));
        page.setDefaultTimeout(actionTimeout);
        page.setDefaultNavigationTimeout(actionTimeout);
        if (action.type === 'goto') {
          const destination = await safeUrl(action.url, currentUrl, policy, flow, start.origin);
          if (manifest.navigationCount >= limits.maxNavigationCount) throw new FlowExecutionError('navigation-limit', 'Flow navigation limit exceeded.');
          await withSignal(page.goto(destination.url, { waitUntil: 'domcontentloaded', timeout: actionTimeout }), signal);
        } else if (action.type === 'click' || action.type === 'fill' || action.type === 'press' || action.type === 'hover' || action.type === 'waitFor') {
          const locator = locatorFor(page, action.locator);
          const allowZero = action.type === 'waitFor' && action.state === 'hidden';
          await withSignal(strictLocator(locator, action.type, allowZero), signal);
          await withSignal(guardLocatorTarget(locator, action, currentUrl, policy, flow, start.origin), signal);
          if (action.type === 'click') await withSignal(locator.click({ timeout: actionTimeout }), signal);
          else if (action.type === 'fill') await withSignal(locator.fill(action.value, { timeout: actionTimeout }), signal);
          else if (action.type === 'press') await withSignal(locator.press(action.key, { timeout: actionTimeout }), signal);
          else if (action.type === 'hover') await withSignal(locator.hover({ timeout: actionTimeout }), signal);
          else await withSignal(locator.waitFor({ state: action.state ?? 'visible', timeout: Math.min(action.timeoutMs ?? actionTimeout, actionTimeout) }), signal);
        } else if (action.type === 'scroll') {
          await withSignal(page.mouse.wheel(0, action.direction === 'down' ? action.amount : -action.amount), signal);
        } else if (action.type === 'waitForUrl') {
          const expectedCurrent = currentUrl;
          await withSignal(page.waitForURL((url) => matchesUrlPattern(url, action.pattern, expectedCurrent), { waitUntil: 'domcontentloaded', timeout: Math.min(action.timeoutMs ?? actionTimeout, actionTimeout) }), signal);
        } else if (action.type === 'scan') {
          const route = await safeUrl(page.url(), currentUrl, policy, flow, start.origin);
          const scan = await withSignal(scanPageInContext(page, {
            url: route.url,
            alreadyNavigated: true,
            timeoutMs: actionTimeout,
            ...(action.tags === undefined && options.tags === undefined ? {} : { tags: action.tags ?? options.tags }),
            urlPolicy: policy,
            stateId: action.stateId,
            ...(resolvedAuth ? { authMetadata: resolvedAuth.metadata } : {}),
          }), signal);
          if (scan.status === 'failed') throw new FlowExecutionError('scan-failed', scan.errors[0]?.message ?? 'Scan checkpoint failed.');
          checkpoints.push(scan);
          aggregate = mergeScanResults(aggregate, scan, start.url);
          entry.stateId = action.stateId;
        }
        if (downloads.length > 0) throw new FlowExecutionError('download-blocked', `Download '${downloads[downloads.length - 1]}' was blocked.`);
         const observed = await safeUrl(page.url(), currentUrl, policy, flow, start.origin);
         if (resolvedAuth) {
           const authFailure = await classifyPageAuthFailure(page);
           if (authFailure) throw new FlowExecutionError(authFailure.code, authFailure.message);
         }
         if (observed.url !== lastNavigationUrl) {
          manifest.navigationCount += 1;
          lastNavigationUrl = observed.url;
        }
        if (manifest.navigationCount > limits.maxNavigationCount) throw new FlowExecutionError('navigation-limit', 'Flow navigation limit exceeded.');
        currentUrl = observed.url;
        entry.route = currentUrl;
        entry.status = 'completed';
        await options.onProgress?.({
          phase: action.type === 'scan' ? 'flow-checkpoint-complete' : 'flow-action-complete',
          percent: Math.min(99, 10 + Math.floor(((index + 1) / Math.max(flow.steps.length, 1)) * 85)),
          message: action.type === 'scan' ? `Accessibility checkpoint '${action.stateId}' completed.` : `Flow action ${index + 1} completed.`,
        });
      } catch (error) {
        const route = page.url();
        entry.route = route;
        entry.status = error instanceof FlowExecutionError && error.code === 'aborted' ? 'aborted' : 'failed';
        entry.error = errorFor(error, route);
        manifest.errors.push(entry.error);
        for (const remaining of manifest.actions.slice(index + 1)) remaining.status = 'skipped';
        throw error;
      } finally {
        entry.completedAt = new Date().toISOString();
        entry.durationMs = Date.now() - actionStarted;
      }
    }
    manifest.status = 'completed';
    await options.onProgress?.({ phase: 'flow-complete', percent: 99, message: 'Interactive flow completed.' });
  } catch (error) {
    const route = page?.url() ?? start.url;
    if (manifest.errors.length === 0) manifest.errors.push(errorFor(error, route));
    manifest.status = error instanceof FlowExecutionError && error.code === 'aborted' ? 'aborted' : 'partial';
    if (aggregate) aggregate = { ...aggregate, status: 'partial', errors: [...aggregate.errors, ...manifest.errors] };
    else {
      const failure = errorFor(error, route);
      aggregate = {
        schemaVersion: 1,
        scanFingerprint: `scan_${sha256(stableStringify({ target: start.url, flow: flow.id, error: failure })).slice(0, 32)}`,
        target: start.url,
        status: 'failed',
        pages: [],
        findings: [],
        violations: [],
        incomplete: [],
        passes: [],
        errors: [...manifest.errors],
        metadata: { scanner: 'interactive-flow', flowId: flow.id, flowVersion: flow.version, ...authMetadataFields(resolvedAuth?.metadata) },
      };
    }
  } finally {
    manifest.completedAt = new Date().toISOString();
    if (page && navigationGuard) await page.unroute('**/*', navigationGuard).catch(() => undefined);
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }

  const result = aggregate!;
  return {
    ...result,
    flow: { id: flow.id, version: flow.version, schemaVersion: 1 },
    metadata: { ...result?.metadata, ...authMetadataFields(resolvedAuth?.metadata) },
    manifest,
    checkpoints,
  };
}

export const executeInteractiveFlow = runInteractiveFlow;
export const runFlow = runInteractiveFlow;
