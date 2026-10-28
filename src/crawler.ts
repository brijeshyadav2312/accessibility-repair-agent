import { chromium, firefox, webkit, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import net from 'node:net';
import { scanFixture } from './fixture-scanner.js';
import { applySessionStorageSetup, authMetadataFields, redactLogData, redactPersistedAuthInput, redactUrl, resolveAuthState } from './auth-state.js';
import { scanPageInContext, type BrowserName, type BrowserScanOptions } from './playwright-scanner.js';
import { progressBetween, type ScanHooks } from './progress.js';
import { isPrivateIp, normalizeUrl, validateRedirectChain, validateUrlSafety, type UrlSafetyPolicy } from './url-safety.js';
import type {
  CrawlConfig, CrawlDiscoverySource, CrawlManifest, CrawlManifestEntry, CrawlResult, CrawlSkipReason,
  FixturePageInput, ScanError, ScanResult,
} from './types.js';

const DEFAULTS = { maxPages: 25, maxDepth: 3, maxDurationMs: 600_000, maxResponseBytes: 5 * 1024 * 1024, concurrency: 2, maxSitemapUrls: 50, maxSitemapEntries: 500, maxSitemapDepth: 2 } as const;

export interface SitemapParseResult { kind: 'urlset' | 'sitemapindex' | 'unknown'; urls: string[]; sitemaps: string[]; }

export interface RobotsRules {
  disallow: string[];
  allow: string[];
}

/** Parses the small, path-based subset of robots.txt needed for bounded crawling. */
export function parseRobotsTxt(text: string): RobotsRules {
  let applies = false;
  let sawUserAgent = false;
  const disallow: string[] = [];
  const allow: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line || !line.includes(':')) continue;
    const separator = line.indexOf(':');
    const field = line.slice(0, separator).trim().toLowerCase();
    const value = line.slice(separator + 1).trim();
    if (field === 'user-agent') {
      sawUserAgent = true;
      applies = value === '*';
      continue;
    }
    if (!sawUserAgent || !applies || !value) continue;
    if (field === 'disallow') disallow.push(value);
    if (field === 'allow') allow.push(value);
  }
  return { disallow, allow };
}

function robotsAllows(url: string, rules: RobotsRules): boolean {
  const pathname = new URL(url).pathname || '/';
  const matchingAllow = rules.allow.filter((path) => pathname.startsWith(path)).sort((a, b) => b.length - a.length)[0];
  const matchingDisallow = rules.disallow.filter((path) => pathname.startsWith(path)).sort((a, b) => b.length - a.length)[0];
  return !matchingDisallow || Boolean(matchingAllow && matchingAllow.length >= matchingDisallow.length);
}

function decodeXml(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|apos);/g, (_, entity: string) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[entity] ?? _).trim();
}

/** Parses a sitemap URL set or index without making network requests. */
export function parseSitemapXml(xml: string, baseUrl?: string): SitemapParseResult {
  const kind = /<\s*sitemapindex(?:\s|>)/i.test(xml) ? 'sitemapindex' : /<\s*urlset(?:\s|>)/i.test(xml) ? 'urlset' : 'unknown';
  const balanced = (tag: string) => (xml.match(new RegExp(`<\\s*${tag}(?:\\s|>)`, 'gi')) ?? []).length === (xml.match(new RegExp(`<\\s*\\/\\s*${tag}\\s*>`, 'gi')) ?? []).length;
  if ((kind === 'urlset' && (!balanced('urlset') || !balanced('url') || !balanced('loc'))) || (kind === 'sitemapindex' && (!balanced('sitemapindex') || !balanced('sitemap') || !balanced('loc')))) return { kind: 'unknown', urls: [], sitemaps: [] };
  const values = (tag: string): string[] => Array.from(xml.matchAll(new RegExp(`<\\s*${tag}\\b[^>]*>([\\s\\S]*?)<\\s*\\/\\s*${tag}\\s*>`, 'gi'))).map((match) => decodeXml(match[1] ?? '')).filter(Boolean).map((value) => {
    try { return baseUrl ? new URL(value, baseUrl).toString() : value; } catch { return value; }
  });
  return { kind, urls: kind === 'urlset' ? values('loc') : [], sitemaps: kind === 'sitemapindex' ? values('loc') : [] };
}

export interface SitemapDiscoveryOptions {
  url: string;
  allowedOrigins?: string[];
  urlPolicy?: UrlSafetyPolicy;
  maxSitemaps?: number;
  maxUrls?: number;
  maxResponseBytes?: number;
}

export interface SitemapDiscoveryResult {
  urls: string[];
  skipped: Array<{ url: string; reason: string }>;
  evidence: Array<{ url: string; kind: SitemapParseResult['kind'] }>;
  errors: ScanError[];
}

/** Fetches a bounded sitemap or sitemap-index tree. */
export async function parseSitemap(input: SitemapDiscoveryOptions): Promise<SitemapDiscoveryResult>;
export function parseSitemap(input: string, baseUrl?: string): SitemapParseResult;
export function parseSitemap(input: SitemapDiscoveryOptions | string, baseUrl?: string): SitemapParseResult | Promise<SitemapDiscoveryResult> {
  if (typeof input === 'string') return parseSitemapXml(input, baseUrl);
  return (async () => {
    const policy = input.urlPolicy ?? { allowHttp: false };
    const origins = new Set(input.allowedOrigins ?? []);
    const maxSitemaps = Math.max(1, input.maxSitemaps ?? 10);
    const maxUrls = Math.max(1, input.maxUrls ?? 1_000);
    const maxResponseBytes = Math.max(1, input.maxResponseBytes ?? 5 * 1024 * 1024);
    const urls: string[] = [];
    const skipped: SitemapDiscoveryResult['skipped'] = [];
    const evidence: SitemapDiscoveryResult['evidence'] = [];
    const errors: ScanError[] = [];
    const queue = [input.url]; const visited = new Set<string>();
    while (queue.length && visited.size < maxSitemaps && urls.length < maxUrls) {
      const sitemapUrl = queue.shift()!;
      let key: string;
      try { key = normalizeUrl(sitemapUrl); } catch { skipped.push({ url: sitemapUrl, reason: 'invalid-url' }); continue; }
      if (visited.has(key)) continue;
      visited.add(key);
      if (origins.size && !origins.has(origin(key))) { skipped.push({ url: sitemapUrl, reason: 'external-origin' }); continue; }
      const loaded = await fetchSitemap(key, policy, maxResponseBytes, origins);
      if (loaded.error) {
        if (loaded.error.code.includes('origin-not-allowed') || loaded.error.code.includes('cross-origin')) skipped.push({ url: sitemapUrl, reason: 'external-origin' });
        else errors.push(loaded.error);
        continue;
      }
      const parsed = loaded.parsed!;
      evidence.push({ url: key, kind: parsed.kind });
      if (parsed.kind === 'unknown') { errors.push(error('sitemap-malformed', 'Sitemap XML did not contain a recognized urlset or sitemapindex.', key)); continue; }
      for (const url of parsed.urls) {
        if (urls.length >= maxUrls) { skipped.push({ url, reason: 'url-limit' }); break; }
        if (origins.size && !origins.has(origin(url))) skipped.push({ url, reason: 'external-origin' });
        else urls.push(url);
      }
      for (const child of parsed.sitemaps) {
        if (origins.size && !origins.has(origin(child))) skipped.push({ url: child, reason: 'external-origin' });
        else if (visited.size + queue.length >= maxSitemaps) skipped.push({ url: child, reason: 'sitemap-limit' });
        else queue.push(child);
      }
    }
    if (queue.length || visited.size >= maxSitemaps) errors.push(error('sitemap-limit', 'Sitemap discovery reached its configured limit.'));
    return { urls, skipped, evidence, errors };
  })();
}

function patternRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '.*').replace(/\*/g, '[^?#]*').replace(/\?/g, '[^#]');
  return new RegExp(`^${escaped}$`);
}

export function matchesCrawlPattern(url: string, pattern: string): boolean {
  try {
    const parsed = new URL(url);
    return [url, parsed.pathname, `${parsed.pathname}${parsed.search}`].some((value) => patternRegex(pattern).test(value));
  } catch { return false; }
}

export interface DiscoveredLink { href: string; reason?: CrawlSkipReason; }

/** Classifies a rendered anchor; generic crawling never submits forms or activates controls. */
export function classifyDiscoveredLink(href: string, options: { download?: boolean } = {}): DiscoveredLink {
  if (options.download) return { href, reason: 'download' };
  try {
    const protocol = new URL(href).protocol;
    if (!['http:', 'https:'].includes(protocol)) return { href, reason: 'unsupported-scheme' };
    return { href };
  } catch { return { href, reason: 'invalid-url' }; }
}

function browserType(name: BrowserName) { return name === 'firefox' ? firefox : name === 'webkit' ? webkit : chromium; }
function error(code: string, message: string, route?: string): ScanError { return { code, message: String(redactLogData(message)), ...(route === undefined ? {} : { route: redactUrl(route) }) }; }
function origin(url: string): string { return new URL(url).origin; }
function sameOrigin(url: string, origins: Set<string>): boolean { try { return origins.has(origin(url)); } catch { return false; } }
function hasPattern(url: string, patterns: readonly string[] | undefined): boolean { return Boolean(patterns?.some((pattern) => matchesCrawlPattern(url, pattern))); }

function limitsFor(config: CrawlConfig) {
  return {
    maxPages: Math.max(1, Math.floor(config.maxPages ?? DEFAULTS.maxPages)),
    maxDepth: Math.max(0, Math.floor(config.maxDepth ?? DEFAULTS.maxDepth)),
    maxDurationMs: Math.max(1, config.maxDurationMs ?? DEFAULTS.maxDurationMs),
    maxResponseBytes: Math.max(1, config.maxResponseBytes ?? DEFAULTS.maxResponseBytes),
    concurrency: Math.max(1, Math.floor(config.concurrency ?? DEFAULTS.concurrency)),
    maxSitemapUrls: Math.max(1, Math.floor(config.maxSitemapUrls ?? DEFAULTS.maxSitemapUrls)),
    maxSitemapEntries: Math.max(1, Math.floor(config.maxSitemapEntries ?? DEFAULTS.maxSitemapEntries)),
    maxSitemapDepth: Math.max(0, Math.floor(config.maxSitemapDepth ?? DEFAULTS.maxSitemapDepth)),
  };
}

function redirectChain(response: Response | null): string[] {
  if (!response) return [];
  const urls: string[] = [];
  let request = response.request();
  while (request) { urls.unshift(request.url()); const previous = request.redirectedFrom(); if (!previous) break; request = previous; }
  return urls;
}

function findingPage(result: ScanResult, url: string): FixturePageInput {
  const rule = (finding: ScanResult['findings'][number]) => ({
    id: finding.ruleId, impact: finding.impact, tags: finding.tags, help: finding.help,
    ...(finding.helpUrl === undefined ? {} : { helpUrl: finding.helpUrl }),
    ...(finding.description === undefined ? {} : { description: finding.description }),
    ...(finding.componentHint === undefined ? {} : { componentHint: finding.componentHint }),
    nodes: finding.occurrences.filter((occurrence) => occurrence.route === url).map((occurrence) => ({ target: occurrence.target, ...(occurrence.html === undefined ? {} : { html: occurrence.html }), ...(occurrence.failureSummary === undefined ? {} : { failureSummary: occurrence.failureSummary }) })),
  });
  const status = result.pages[0]?.status;
  return {
    url, stateId: 'initial', ...(status === undefined || status === null ? {} : { status }),
    violations: result.violations.filter((finding) => finding.occurrences.some((occurrence) => occurrence.route === url)).map(rule),
    incomplete: result.incomplete.filter((finding) => finding.occurrences.some((occurrence) => occurrence.route === url)).map(rule),
    passes: result.passes.map((pass) => ({ id: pass.ruleId, nodes: [{ target: [] }] })),
  };
}

async function fetchSitemap(url: string, policy: UrlSafetyPolicy, maxBytes: number, origins: Set<string>, deadline = Date.now() + 30_000): Promise<{ parsed?: SitemapParseResult; error?: ScanError }> {
  const chain = [url];
  let current = url;
  for (let i = 0; i < 5; i += 1) {
    const safety = await validateUrlSafety(current, { ...policy, allowedOrigins: [...origins] });
    if (!safety.ok) return { error: error(`sitemap-url-${safety.code}`, safety.message, current) };
    if (!sameOrigin(safety.url, origins)) return { error: error('sitemap-cross-origin', 'Sitemap is outside the allowed crawl origins.', current) };
    let response: globalThis.Response;
    try { response = await fetch(safety.url, { redirect: 'manual', signal: AbortSignal.timeout(Math.max(1, Math.min(30_000, deadline - Date.now()))) }); } catch (caught) { return { error: error('sitemap-fetch-failed', caught instanceof Error ? caught.message : String(caught), current) }; }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) return { error: error('sitemap-redirect-missing', 'Sitemap redirect did not provide a location.', current) };
      current = new URL(location, safety.url).toString(); chain.push(current); continue;
    }
    const redirectSafety = await validateRedirectChain(chain, { ...policy, allowedOrigins: [...origins] });
    if (!redirectSafety.ok) return { error: error(`sitemap-redirect-${redirectSafety.code}`, redirectSafety.message, url) };
    if (!response.ok) return { error: error(`sitemap-http-${response.status}`, `Sitemap returned HTTP ${response.status}.`, current) };
    if (Number(response.headers.get('content-length') ?? 0) > maxBytes) return { error: error('sitemap-response-too-large', 'Sitemap exceeds the configured byte limit.', current) };
    const reader = response.body?.getReader();
    if (!reader) return { error: error('sitemap-empty', 'Sitemap response had no body.', current) };
    const chunks: Uint8Array[] = []; let bytes = 0;
    while (true) {
      if (Date.now() >= deadline) { await reader.cancel(); return { error: error('sitemap-duration-limit', 'Sitemap discovery exceeded its duration limit.', current) }; }
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > maxBytes) { await reader.cancel(); return { error: error('sitemap-response-too-large', 'Sitemap exceeds the configured byte limit.', current) }; }
      chunks.push(part.value);
    }
    const decoder = new TextDecoder();
    return { parsed: parseSitemapXml(chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('') + decoder.decode(), current) };
  }
  return { error: error('sitemap-redirect-limit', 'Sitemap redirect chain exceeded the limit.', url) };
}

interface QueueItem { url: string; depth: number; source: CrawlDiscoverySource; discoveredFrom?: string; entry: CrawlManifestEntry; }

function pageLabel(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    return url;
  }
}

/** Runs a bounded same-origin Playwright/axe crawl. */
export async function crawlSite(config: CrawlConfig, hooks: ScanHooks = {}): Promise<CrawlResult> {
  const limits = limitsFor(config);
  await hooks.onProgress?.({ phase: 'discovering', percent: 8, message: 'Validating crawl targets.' });
  const startTime = Date.now();
  const deadline = startTime + limits.maxDurationMs;
  const startedAt = new Date(startTime).toISOString();
  const policy = config.urlPolicy ?? { allowHttp: false };
  const origins = new Set(config.allowedOrigins ?? []);
  if (origins.size === 0 && config.startUrls.length > 0) {
    try { origins.add(origin(config.startUrls[0]!)); } catch { /* the seed is rejected by URL admission below */ }
  }
  const seen = new Set<string>();
  const queue: QueueItem[] = [];
  const entries: CrawlManifestEntry[] = [];
  const errors: ScanError[] = [];
  const rawPageResults: ScanResult[] = [];
  const pages: FixturePageInput[] = [];
  const stopReasons = new Set<string>();
  const robotsCache = new Map<string, RobotsRules | null>();
  let admitted = 0;
  let resolvedAuth: Awaited<ReturnType<typeof resolveAuthState>>;
  try {
    const authOptions = config.authState ?? ((config.storageState !== undefined || config.allowedLocalRoot !== undefined || config.role !== undefined || config.expiresAt !== undefined || config.sessionStorage !== undefined) ? {
      ...(config.storageState === undefined ? {} : { storageState: config.storageState }),
      ...(config.allowedLocalRoot === undefined ? {} : { allowedLocalRoot: config.allowedLocalRoot }),
      ...(config.role === undefined ? {} : { role: config.role }),
      ...(config.expiresAt === undefined ? {} : { expiresAt: config.expiresAt }),
      ...(config.sessionStorage === undefined ? {} : { sessionStorage: config.sessionStorage }),
    } : undefined);
    resolvedAuth = await resolveAuthState(authOptions);
  } catch (caught) {
    const message = String(redactLogData(caught instanceof Error ? caught.message : String(caught)));
    const code = caught instanceof Error && 'code' in caught && typeof caught.code === 'string' ? String(caught.code) : 'auth-state-invalid';
    const failed = scanFixture({ target: config.startUrls[0] ?? '', pages: [], status: 'failed', errors: [{ code: `auth-${code}`, message, ...(config.startUrls[0] === undefined ? {} : { route: config.startUrls[0] }) }], metadata: { scanner: 'playwright-axe', ...authMetadataFields(undefined) } });
    const completedAt = new Date().toISOString();
    const manifest: CrawlManifest = { config: redactPersistedAuthInput(config), startedAt, completedAt, entries: [], scanned: 0, skipped: 0, failed: 1, partial: false, stopReasons: ['auth-state-invalid'] };
    return { ...failed, manifest, rawPageResults: [], skipped: [], limits: { pages: { limit: limits.maxPages, used: 0, exceeded: false }, depth: { limit: limits.maxDepth, exceeded: false }, duration: { limit: limits.maxDurationMs, elapsedMs: Date.now() - startTime, exceeded: false }, responseBytes: { limit: limits.maxResponseBytes, exceeded: false }, concurrency: limits.concurrency }, redirects: [] };
  }

  await hooks.onProgress?.({ phase: 'discovering', percent: 10, message: 'Applying robots.txt and origin policy.' });

  const robotsFor = async (targetOrigin: string): Promise<RobotsRules | null> => {
    if (!config.respectRobotsTxt) return null;
    if (robotsCache.has(targetOrigin)) return robotsCache.get(targetOrigin) ?? null;
    const robotsUrl = `${targetOrigin}/robots.txt`;
    const safety = await validateUrlSafety(robotsUrl, { ...policy, allowedOrigins: [...origins] });
    if (!safety.ok) {
      robotsCache.set(targetOrigin, null);
      errors.push(error(`robots-${safety.code}`, safety.message, robotsUrl));
      return null;
    }
    try {
      const response = await fetch(safety.url, { redirect: 'error', signal: AbortSignal.timeout(Math.min(10_000, Math.max(1, deadline - Date.now()))) });
      if (response.status === 404) { robotsCache.set(targetOrigin, null); return null; }
      if (!response.ok) {
        errors.push(error('robots-fetch-failed', `robots.txt returned HTTP ${response.status}.`, robotsUrl));
        robotsCache.set(targetOrigin, null);
        return null;
      }
      const text = await response.text();
      if (text.length > 256 * 1024) {
        errors.push(error('robots-response-too-large', 'robots.txt exceeds the configured safety limit.', robotsUrl));
        robotsCache.set(targetOrigin, null);
        return null;
      }
      const rules = parseRobotsTxt(text);
      robotsCache.set(targetOrigin, rules);
      return rules;
    } catch (caught) {
      errors.push(error('robots-fetch-failed', caught instanceof Error ? caught.message : String(caught), robotsUrl));
      robotsCache.set(targetOrigin, null);
      return null;
    }
  };

  const skipped = (url: string, depth: number, source: CrawlDiscoverySource, reason: string, discoveredFrom?: string, normalizedUrl?: string): void => {
    entries.push({ url, depth, source, status: 'skipped', reason, ...(discoveredFrom === undefined ? {} : { discoveredFrom }), ...(normalizedUrl === undefined ? {} : { normalizedUrl }) });
    stopReasons.add(reason);
  };
  const enqueue = async (candidate: string, depth: number, source: CrawlDiscoverySource, discoveredFrom?: string): Promise<void> => {
    if (Date.now() >= deadline) { skipped(candidate, depth, source, 'duration-limit', discoveredFrom); return; }
    const classified = classifyDiscoveredLink(candidate);
    if (classified.reason) { skipped(candidate, depth, source, classified.reason, discoveredFrom); return; }
    let normalized: string;
    try { normalized = normalizeUrl(candidate, config.ignoreQueryParams === undefined ? {} : { ignoredQueryParams: config.ignoreQueryParams }); } catch { skipped(candidate, depth, source, 'invalid-url', discoveredFrom); return; }
    const candidateUrl = new URL(normalized);
    const isAllowedLocal = policy.allowLocalhost === true && (candidateUrl.hostname === 'localhost' || candidateUrl.hostname === '127.0.0.1' || candidateUrl.hostname === '::1');
    if (net.isIP(candidateUrl.hostname) && isPrivateIp(candidateUrl.hostname) && !isAllowedLocal) { skipped(candidate, depth, source, 'private-network', discoveredFrom, normalized); return; }
    if (origins.size && !sameOrigin(normalized, origins)) { skipped(candidate, depth, source, 'external-origin', discoveredFrom, normalized); return; }
    if (/(^|[\/_-])(delete|destroy|remove|logout)(?:[/?_-]|$)/i.test(new URL(normalized).pathname)) { skipped(candidate, depth, source, 'destructive', discoveredFrom, normalized); return; }
    const safety = await validateUrlSafety(normalized, { ...policy, allowedOrigins: [...origins] });
    if (!safety.ok) {
      const reason = safety.code === 'origin-not-allowed' ? 'external-origin' : safety.code === 'private-address' ? 'private-network' : safety.code === 'unsupported-protocol' ? 'unsupported-scheme' : 'unsafe-url';
      skipped(candidate, depth, source, reason, discoveredFrom, normalized); errors.push(error(`url-${safety.code}`, safety.message, candidate)); return;
    }
    if (origins.size === 0) origins.add(safety.origin);
    const robots = await robotsFor(safety.origin);
    if (robots && !robotsAllows(safety.url, robots)) { skipped(candidate, depth, source, 'robots-disallowed', discoveredFrom, safety.url); return; }
    if (seen.has(safety.url)) { skipped(candidate, depth, source, 'duplicate', discoveredFrom, safety.url); return; }
    if (depth > limits.maxDepth) { skipped(candidate, depth, source, 'max-depth', discoveredFrom, safety.url); return; }
    if (config.excludePatterns?.length && hasPattern(safety.url, config.excludePatterns)) { skipped(candidate, depth, source, 'excluded', discoveredFrom, safety.url); return; }
    if (config.includePatterns?.length && !hasPattern(safety.url, config.includePatterns)) { skipped(candidate, depth, source, 'not-included', discoveredFrom, safety.url); return; }
    if (admitted >= limits.maxPages) { skipped(candidate, depth, source, 'page-limit', discoveredFrom, safety.url); return; }
    seen.add(safety.url); admitted += 1;
    const entry: CrawlManifestEntry = { url: candidate, normalizedUrl: safety.url, depth, source, status: 'skipped', ...(discoveredFrom === undefined ? {} : { discoveredFrom }) };
    entries.push(entry); queue.push({ url: safety.url, depth, source, ...(discoveredFrom === undefined ? {} : { discoveredFrom }), entry });
  };

  for (const start of [...config.startUrls, ...(config.explicitRoutes ?? [])]) await enqueue(start, 0, 'explicit');
  if ((config.linkDiscovery === 'sitemap' || config.linkDiscovery === 'all') && Date.now() < deadline) {
    await hooks.onProgress?.({ phase: 'discovering', percent: 13, message: 'Reading sitemap entries for additional routes.' });
    const sitemapQueue = (config.sitemapUrls?.length ? config.sitemapUrls : [...origins].map((value) => `${value}/sitemap.xml`)).map((url) => ({ url, depth: 0 }));
    const visited = new Set<string>(); let sitemapCount = 0; let sitemapEntries = 0;
    while (sitemapQueue.length && sitemapCount < limits.maxSitemapUrls && Date.now() < deadline) {
      const item = sitemapQueue.shift()!; let key: string; try { key = normalizeUrl(item.url); } catch { skipped(item.url, item.depth, 'sitemap', 'invalid-url'); continue; }
      if (visited.has(key)) continue; visited.add(key);
      if (item.depth > limits.maxSitemapDepth) { skipped(item.url, item.depth, 'sitemap', 'sitemap-depth-limit'); continue; }
      sitemapCount += 1; const loaded = await fetchSitemap(item.url, policy, limits.maxResponseBytes, origins, deadline);
      if (loaded.error) {
        // A missing sitemap is normal for many sites; it must not turn an
        // otherwise clean crawl into a partial result.
        if (loaded.error.code === 'sitemap-http-404' || loaded.error.code === 'sitemap-http-410') {
          skipped(item.url, item.depth, 'sitemap', 'sitemap-not-found');
          continue;
        }
        errors.push(loaded.error); stopReasons.add(loaded.error.code); continue;
      }
      for (const url of loaded.parsed?.urls ?? []) {
        if (sitemapEntries >= limits.maxSitemapEntries) { stopReasons.add('sitemap-entry-limit'); break; }
        sitemapEntries += 1;
        await enqueue(url, 0, 'sitemap', item.url);
      }
      for (const child of loaded.parsed?.sitemaps ?? []) {
        if (sitemapCount + sitemapQueue.length >= limits.maxSitemapUrls) { skipped(child, item.depth + 1, 'sitemap', 'sitemap-limit', item.url); continue; }
        sitemapQueue.push({ url: child, depth: item.depth + 1 });
      }
    }
    if (sitemapQueue.length) stopReasons.add('sitemap-limit');
  }

  let browser: Browser | undefined; let context: BrowserContext | undefined;
  const totalPages = queue.length;
  let processedPages = 0;
  // Discovery is incremental: new links are enqueued while pages are scanned.
  // Use the currently known page count so the bar advances with real work and
  // only stalls briefly when a page reveals more routes.
  const knownPageCount = (): number => Math.max(1, processedPages + queue.length);
  const crawlPercent = (): number => progressBetween(processedPages, knownPageCount(), 20, 94);
  try {
    if (queue.length) {
      await hooks.onProgress?.({ phase: 'launching', percent: 18, message: `Launching ${config.browser ?? 'chromium'} for ${totalPages} page${totalPages === 1 ? '' : 's'}.` });
      browser = await browserType(config.browser ?? 'chromium').launch({ headless: true });
      context = await browser.newContext({ viewport: config.viewport ?? { width: 1440, height: 900 }, ...(config.userAgent === undefined ? {} : { userAgent: config.userAgent }), ...(config.colorScheme === undefined ? {} : { colorScheme: config.colorScheme }), ...(config.reducedMotion ? { reducedMotion: 'reduce' as const } : {}), ...(resolvedAuth ? { storageState: resolvedAuth.storageState } : {}) });
      if (resolvedAuth) await applySessionStorageSetup(context, resolvedAuth.sessionStorage);
    }
    const worker = async (): Promise<void> => {
      while (queue.length) {
        if (hooks.signal?.aborted) break;
        const item = queue.shift()!;
        if (Date.now() >= deadline) { item.entry.reason = 'duration-limit'; stopReasons.add('duration-limit'); processedPages += 1; continue; }
        await hooks.onProgress?.({
          phase: 'crawling',
          percent: crawlPercent(),
          message: `Scanning page ${processedPages + 1} of ${knownPageCount()}: ${pageLabel(item.url)}.`,
        });
        const page = await context!.newPage();
        let response: Response | null = null;
        let blockedRedirect: { from: string; to: string; blocked: true } | undefined;
        try {
          const timeout = Math.min(config.timeoutMs ?? 30_000, Math.max(1, deadline - Date.now()));
          page.setDefaultTimeout(timeout); page.setDefaultNavigationTimeout(timeout);
          await page.route('**/*', async (route) => {
            try {
              const request = route.request();
              if (request.method() !== 'GET') { await route.abort('blockedbyclient'); return; }
              const safe = await validateUrlSafety(request.url(), { ...policy, allowedOrigins: [...origins] });
              if (!safe.ok || !sameOrigin(request.url(), origins)) {
                blockedRedirect = { from: item.url, to: route.request().url(), blocked: true };
                await route.abort('blockedbyclient'); return;
              }
              if (!request.isNavigationRequest()) { await route.continue(); return; }
              const fetched = await route.fetch({ maxRedirects: 0, timeout: Math.max(1, deadline - Date.now()) });
              if (Number(fetched.headers()['content-length'] ?? 0) > limits.maxResponseBytes) { await route.abort('blockedbyclient'); return; }
              const location = fetched.headers()['location'];
              if (fetched.status() >= 300 && fetched.status() < 400 && location) {
                const destination = new URL(location, request.url()).toString();
                const checked = await validateUrlSafety(destination, { ...policy, allowedOrigins: [...origins] });
                if (!checked.ok || !sameOrigin(destination, origins)) {
                  blockedRedirect = { from: request.url(), to: destination, blocked: true };
                  await route.abort('blockedbyclient'); return;
                }
              }
              await route.fulfill({ response: fetched });
            } catch {
              // A dropped connection (or an aborted request) must not surface as an
              // unhandled rejection. Fail the route so page.goto reports it instead.
              await route.abort('failed').catch(() => undefined);
            }
          });
          response = await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout });
          const chain = redirectChain(response); const checked = await validateRedirectChain(chain.length ? chain : [item.url], { ...policy, allowedOrigins: [...origins] });
          if (!checked.ok) throw new Error(`Unsafe redirect: ${checked.message}`);
          const finalUrl = response?.url() ?? item.url;
          if (finalUrl !== item.url && seen.has(normalizeUrl(finalUrl)) && finalUrl !== item.url) {
            item.entry.status = 'skipped'; item.entry.reason = 'duplicate'; item.entry.finalUrl = finalUrl; item.entry.redirectChain = chain; continue;
          }
          seen.add(normalizeUrl(finalUrl));
          item.entry.redirectChain = chain; item.entry.finalUrl = response?.url() ?? item.url; item.entry.statusCode = response?.status() ?? null;
          const body = response ? await response.body().catch(() => undefined) : undefined; if (body !== undefined) item.entry.responseBytes = body.byteLength;
          if ((body?.byteLength ?? 0) > limits.maxResponseBytes) throw new Error('Page response exceeds the configured byte limit.');
          const contentType = response?.headers()['content-type'] ?? '';
          if (contentType && !/text\/html|application\/xhtml\+xml/i.test(contentType)) { item.entry.reason = 'non-html'; stopReasons.add('non-html'); continue; }
          if (!response || response.status() >= 400) throw new Error(`Route returned HTTP ${response?.status() ?? 'no response'}.`);
           const scanOptions: BrowserScanOptions = { url: item.url, alreadyNavigated: true, navigationStatus: response.status(), timeoutMs: Math.min(config.timeoutMs ?? 30_000, Math.max(1, deadline - Date.now())), ...(config.browser === undefined ? {} : { browser: config.browser }), ...(config.viewport === undefined ? {} : { viewport: config.viewport }), ...(config.tags === undefined ? {} : { tags: config.tags }), ...(config.waitFor === undefined ? {} : { waitFor: config.waitFor }), urlPolicy: { ...policy, allowedOrigins: [...origins] }, ...(config.userAgent === undefined ? {} : { userAgent: config.userAgent }), ...(config.colorScheme === undefined ? {} : { colorScheme: config.colorScheme }), ...(config.reducedMotion === undefined ? {} : { reducedMotion: config.reducedMotion }), ...(resolvedAuth ? { authMetadata: resolvedAuth.metadata } : {}) };
          const raw = await scanPageInContext(page, scanOptions);
          rawPageResults.push(raw); item.entry.rawPageIndex = rawPageResults.length - 1;
          if (raw.status === 'failed') { item.entry.status = 'failed'; item.entry.reason = 'axe-scan-failed'; errors.push(...raw.errors); continue; }
          pages.push(findingPage(raw, item.url)); item.entry.status = 'scanned';
          if (raw.status === 'partial') errors.push(...raw.errors);
          if (config.followLinks !== false && (config.linkDiscovery === undefined || config.linkDiscovery === 'html' || config.linkDiscovery === 'all')) {
            const links = await page.locator('a[href]').evaluateAll((anchors) => anchors.map((anchor) => ({ href: (anchor as HTMLAnchorElement).href, download: anchor.hasAttribute('download') })));
            for (const link of links) { const classified = classifyDiscoveredLink(link.href, link); if (classified.reason) { skipped(link.href, item.depth + 1, 'link', classified.reason, item.url); continue; } await enqueue(link.href, item.depth + 1, 'link', item.url); }
            const forms = await page.locator('form[action]').evaluateAll((forms) => forms.map((form) => (form as HTMLFormElement).action));
            for (const action of forms) skipped(action, item.depth + 1, 'link', 'destructive', item.url);
          }
        } catch (caught) {
          const timedOut = Date.now() >= deadline;
          item.entry.status = timedOut ? 'skipped' : 'failed'; item.entry.reason = timedOut ? 'duration-limit' : blockedRedirect ? 'redirect-unsafe' : 'navigation-failed';
          if (timedOut) stopReasons.add('duration-limit');
          else errors.push(blockedRedirect ? error('redirect-origin-not-allowed', 'Navigation redirect left the allowed crawl origins.', item.url) : error('navigation-failed', caught instanceof Error ? caught.message : String(caught), item.url));
          if (blockedRedirect) item.entry.redirectChain = [blockedRedirect.from, blockedRedirect.to];
        }
        finally {
          await page.close().catch(() => undefined);
          processedPages += 1;
          const known = knownPageCount();
          await hooks.onProgress?.({
            phase: 'crawling',
            percent: crawlPercent(),
            message: `Processed ${processedPages} of ${known} page${known === 1 ? '' : 's'}.`,
          });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(limits.concurrency, Math.max(1, queue.length)) }, () => worker()));
    await hooks.onProgress?.({ phase: 'aggregating', percent: 96, message: 'Aggregating crawl findings and coverage.' });
  } catch (caught) {
    errors.push(error('browser-crawl-failed', caught instanceof Error ? caught.message : String(caught)));
    for (const item of queue) { item.entry.status = 'failed'; item.entry.reason = 'browser-crawl-failed'; }
  }
  finally { await context?.close().catch(() => undefined); await browser?.close().catch(() => undefined); }

  const scanned = entries.filter((entry) => entry.status === 'scanned').length; const skippedCount = entries.filter((entry) => entry.status === 'skipped').length; const failed = entries.filter((entry) => entry.status === 'failed').length;
  const partial = errors.length > 0 || failed > 0 || stopReasons.has('page-limit') || stopReasons.has('duration-limit') || stopReasons.has('response-too-large') || stopReasons.has('sitemap-limit') || stopReasons.has('sitemap-entry-limit');
  const status = scanned === 0 && !stopReasons.has('duration-limit') && (failed > 0 || errors.length > 0) ? 'failed' : partial ? 'partial' : 'completed';
  const elapsedMs = Date.now() - startTime;
  const skippedEntries = entries.filter((entry) => entry.status === 'skipped');
  const redirects = entries.flatMap((entry) => (entry.redirectChain && entry.redirectChain.length > 1) ? entry.redirectChain.slice(1).map((to, index) => ({ from: entry.redirectChain![index]!, to })) : []);
  const aggregate = scanFixture({ target: config.startUrls[0] ?? '', pages, status, errors, metadata: { scanner: 'playwright-axe-crawler', browser: config.browser ?? 'chromium', axeTags: (config.tags ?? []).join(','), viewport: `${config.viewport?.width ?? 1440}x${config.viewport?.height ?? 900}`, ...authMetadataFields(resolvedAuth?.metadata), maxPages: limits.maxPages, maxDepth: limits.maxDepth, maxDurationMs: limits.maxDurationMs, maxResponseBytes: limits.maxResponseBytes, concurrency: limits.concurrency, scannedPages: scanned, skippedPages: skippedCount, failedPages: failed } });
  const passSummaries = new Map<string, { ruleId: string; count: number; routes: Set<string> }>();
  for (const entry of entries) {
    if (entry.status !== 'scanned' || entry.rawPageIndex === undefined) continue;
    for (const pass of rawPageResults[entry.rawPageIndex]?.passes ?? []) {
      const summary = passSummaries.get(pass.ruleId) ?? { ruleId: pass.ruleId, count: 0, routes: new Set<string>() };
      summary.count += pass.count; summary.routes.add(entry.normalizedUrl ?? entry.url); passSummaries.set(pass.ruleId, summary);
    }
  }
  aggregate.passes = [...passSummaries.values()].map((pass) => ({ ruleId: pass.ruleId, count: pass.count, routes: [...pass.routes].sort() })).sort((a, b) => a.ruleId.localeCompare(b.ruleId));
  const manifest: CrawlManifest = { config: redactPersistedAuthInput(config), startedAt, completedAt: new Date().toISOString(), entries, scanned, skipped: skippedCount, failed, partial, stopReasons: [...stopReasons].sort() };
  return {
    ...aggregate, manifest, rawPageResults, skipped: skippedEntries, redirects,
    limits: {
      pages: { limit: limits.maxPages, used: admitted, exceeded: stopReasons.has('page-limit') },
      depth: { limit: limits.maxDepth, exceeded: stopReasons.has('max-depth') },
      duration: { limit: limits.maxDurationMs, elapsedMs, exceeded: stopReasons.has('duration-limit') },
      responseBytes: { limit: limits.maxResponseBytes, exceeded: stopReasons.has('response-too-large') },
      concurrency: limits.concurrency,
    },
  };
}

export const crawl = crawlSite;
