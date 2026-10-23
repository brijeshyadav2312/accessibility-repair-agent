import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { applySessionStorageSetup, applyStorageStateToPage, AuthStateError, authMetadataFields, classifyPageAuthFailure, redactLogData, redactUrl, resolveAuthState, type AuthStateMetadata, type AuthStateOptions, type StorageStateSource } from './auth-state.js';
import { scanFixture } from './fixture-scanner.js';
import { validateUrlSafety, type UrlSafetyPolicy } from './url-safety.js';
import type { FixturePageInput, FixtureRuleResult, ScanResult } from './types.js';

export type BrowserName = 'chromium' | 'firefox' | 'webkit';

export interface BrowserScanOptions {
  url: string;
  browser?: BrowserName;
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  tags?: string[];
  waitFor?: { selector?: string; timeoutMs?: number };
  urlPolicy?: UrlSafetyPolicy;
  userAgent?: string;
  colorScheme?: 'light' | 'dark';
  reducedMotion?: boolean;
  /** State identifier assigned by an interactive flow checkpoint. */
  stateId?: string;
  /** For caller-owned pages already navigated by a crawler. */
  alreadyNavigated?: boolean;
  navigationStatus?: number;
  storageState?: StorageStateSource;
  allowedLocalRoot?: string;
  role?: AuthStateOptions['role'];
  expiresAt?: string | number;
  sessionStorage?: AuthStateOptions['sessionStorage'];
  authState?: AuthStateOptions;
  /** Auth metadata only; raw cookies and storage values are never included. */
  authMetadata?: AuthStateMetadata;
}

export interface PageScanOptions extends BrowserScanOptions {
  /** A caller-owned page, used by the bounded crawler to share one browser/context. */
  page: Page;
}

function browserType(name: BrowserName) {
  if (name === 'firefox') return firefox;
  if (name === 'webkit') return webkit;
  return chromium;
}

function authOptions(options: BrowserScanOptions): AuthStateOptions | undefined {
  if (options.authState) return options.authState;
  if (options.storageState === undefined && options.role === undefined && options.expiresAt === undefined && options.sessionStorage === undefined) return undefined;
  return {
    ...(options.storageState === undefined ? {} : { storageState: options.storageState }),
    ...(options.allowedLocalRoot === undefined ? {} : { allowedLocalRoot: options.allowedLocalRoot }),
    ...(options.role === undefined ? {} : { role: options.role }),
    ...(options.expiresAt === undefined ? {} : { expiresAt: options.expiresAt }),
    ...(options.sessionStorage === undefined ? {} : { sessionStorage: options.sessionStorage }),
  };
}

function authErrorResult(target: string, browser: BrowserName, code: string, message: string, route?: string, metadata: Record<string, string | number | boolean> = {}): ScanResult {
  return scanFixture({ target: redactUrl(target), pages: [], status: 'failed', errors: [{ code, message: String(redactLogData(message)), ...(route === undefined ? {} : { route: redactUrl(route) }) }], metadata: { scanner: 'playwright-axe', browser, ...metadata } });
}

function axeRuleToFixture(rule: { id: string; impact?: string | null; tags: string[]; help: string; helpUrl: string; description: string; nodes: Array<{ target: unknown; html?: string; failureSummary?: string }> }): FixtureRuleResult {
  const allowedImpacts = new Set(['critical', 'serious', 'moderate', 'minor']);
  const impact = rule.impact && allowedImpacts.has(rule.impact) ? rule.impact as 'critical' | 'serious' | 'moderate' | 'minor' : null;
  return {
    id: rule.id,
    impact,
    tags: rule.tags,
    help: rule.help,
    helpUrl: rule.helpUrl,
    description: rule.description,
    nodes: rule.nodes.map((node) => ({
      target: Array.isArray(node.target) ? node.target.map(String) : [String(node.target)],
      ...(node.html === undefined ? {} : { html: node.html }),
      ...(node.failureSummary === undefined ? {} : { failureSummary: node.failureSummary }),
    })),
  };
}

async function waitForPage(page: Page, options: BrowserScanOptions): Promise<void> {
  const selector = options.waitFor?.selector;
  const waitTimeout = options.waitFor?.timeoutMs ?? Math.min(options.timeoutMs ?? 30_000, 10_000);
  if (selector) {
    await page.locator(selector).first().waitFor({ state: 'visible', timeout: waitTimeout });
    return;
  }
  await page.waitForLoadState('domcontentloaded', { timeout: waitTimeout });
  await page.waitForTimeout(150);
}

/** Scans an already navigated page without launching or closing its browser. */
export async function scanPageInContext(page: Page, options: BrowserScanOptions): Promise<ScanResult> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const safety = await validateUrlSafety(options.url, options.urlPolicy ?? { allowHttp: false });
  if (!safety.ok) {
    return scanFixture({
      target: options.url,
      pages: [],
      status: 'failed',
      errors: [{ code: `url-${safety.code}`, message: safety.message, route: options.url }],
      metadata: { scanner: 'playwright-axe', browser: options.browser ?? 'chromium', ...authMetadataFields(options.authMetadata) },
    });
  }

  try {
    const resolvedAuth = options.authMetadata ? undefined : await resolveAuthState(authOptions(options));
    const authMetadata = options.authMetadata ?? resolvedAuth?.metadata;
    if (resolvedAuth) {
      await applyStorageStateToPage(page, resolvedAuth.storageState);
      await applySessionStorageSetup(page, resolvedAuth.sessionStorage);
    }
    page.setDefaultTimeout(timeoutMs);
    page.setDefaultNavigationTimeout(timeoutMs);
    const errors: Array<{ code: string; message: string; route?: string }> = [];
    page.on('pageerror', (error) => errors.push({ code: 'page-error', message: String(redactLogData(error.message)), route: redactUrl(safety.url) }));
    page.on('requestfailed', (request) => {
      const failure = request.failure()?.errorText ?? 'request failed';
      errors.push({ code: 'request-failed', message: `${redactUrl(request.url())}: ${String(redactLogData(failure))}`, route: redactUrl(safety.url) });
    });

    const response = options.alreadyNavigated ? null : await page.goto(safety.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await waitForPage(page, options);
    if (authMetadata) {
      const authFailure = await classifyPageAuthFailure(page, options.navigationStatus ?? response?.status());
      if (authFailure) return authErrorResult(options.url, options.browser ?? 'chromium', authFailure.code, authFailure.message, authFailure.url, authMetadataFields(authMetadata));
    }
    const axe = new AxeBuilder({ page });
    if (options.tags?.length) axe.withTags(options.tags);
    const results = await axe.analyze();
    const screenshot = await page.screenshot({ type: 'png', fullPage: true }).catch(() => undefined);
    const pageInput: FixturePageInput = {
      url: safety.url,
      ...(options.stateId === undefined ? {} : { stateId: options.stateId }),
      ...(options.navigationStatus !== undefined ? { status: options.navigationStatus } : response === null ? {} : { status: response.status() }),
      violations: results.violations.map(axeRuleToFixture),
      incomplete: results.incomplete.map(axeRuleToFixture),
      passes: results.passes.map(axeRuleToFixture),
    };
    const scan = scanFixture({
      target: safety.url,
      pages: [pageInput],
      status: errors.length > 0 ? 'partial' : 'completed',
      errors,
      metadata: {
        scanner: 'playwright-axe',
        browser: options.browser ?? 'chromium',
        ...authMetadataFields(authMetadata),
        axeTags: (options.tags ?? []).join(','),
        viewport: `${options.viewport?.width ?? 1440}x${options.viewport?.height ?? 900}`,
        ...(screenshot ? { screenshotBytes: screenshot.byteLength } : {}),
      },
    });
    if (screenshot && screenshot.byteLength <= 1_500_000) {
      scan.artifacts = { screenshotDataUrl: `data:image/png;base64,${screenshot.toString('base64')}` };
    }
    return scan;
  } catch (error) {
    if (error instanceof AuthStateError) {
      return authErrorResult(options.url, options.browser ?? 'chromium', `auth-${error.code}`, error.message, options.url, authMetadataFields(options.authMetadata));
    }
    return scanFixture({
      target: options.url,
      pages: [],
      status: 'failed',
       errors: [{ code: 'browser-scan-failed', message: String(redactLogData(error instanceof Error ? error.message : String(error))), route: redactUrl(options.url) }],
      metadata: { scanner: 'playwright-axe', browser: options.browser ?? 'chromium', ...authMetadataFields(options.authMetadata) },
    });
  }
}

/** Runs a real Playwright + axe-core scan against one authorized page. */
export async function scanPage(options: BrowserScanOptions): Promise<ScanResult> {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const safety = await validateUrlSafety(options.url, options.urlPolicy ?? { allowHttp: false });
  if (!safety.ok) return scanFixture({ target: options.url, pages: [], status: 'failed', errors: [{ code: `url-${safety.code}`, message: safety.message, route: options.url }], metadata: { scanner: 'playwright-axe', browser: options.browser ?? 'chromium' } });
  let resolvedAuth: Awaited<ReturnType<typeof resolveAuthState>>;
  try {
    resolvedAuth = await resolveAuthState(authOptions(options));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const code = error instanceof Error && 'code' in error && typeof error.code === 'string' ? String(error.code) : 'auth-state-invalid';
    return authErrorResult(options.url, options.browser ?? 'chromium', `auth-${code}`, message, options.url);
  }
  let browser: Browser | undefined;
  let context: BrowserContext | undefined;
  try {
    browser = await browserType(options.browser ?? 'chromium').launch({ headless: true });
    context = await browser.newContext({
      viewport: options.viewport ?? { width: 1440, height: 900 },
      ...(options.userAgent === undefined ? {} : { userAgent: options.userAgent }),
      ...(options.colorScheme === undefined ? {} : { colorScheme: options.colorScheme }),
      ...(options.reducedMotion ? { reducedMotion: 'reduce' as const } : {}),
      ...(resolvedAuth ? { storageState: resolvedAuth.storageState } : {}),
    });
    if (resolvedAuth) await applySessionStorageSetup(context, resolvedAuth.sessionStorage);
    const page = await context.newPage();
    return await scanPageInContext(page, { ...options, ...(resolvedAuth ? { authMetadata: resolvedAuth.metadata } : {}) });
  } catch (error) {
    return scanFixture({
      target: options.url,
      pages: [],
      status: 'failed',
       errors: [{ code: 'browser-scan-failed', message: String(redactLogData(error instanceof Error ? error.message : String(error))), route: redactUrl(options.url) }],
      metadata: { scanner: 'playwright-axe', browser: options.browser ?? 'chromium', ...authMetadataFields(resolvedAuth?.metadata) },
    });
  } finally {
    await context?.close().catch(() => undefined);
    await browser?.close().catch(() => undefined);
  }
}
