import type { UrlSafetyPolicy } from './url-safety.js';
import type { AuthStateOptions, RoleIdentity, SessionStorageSetup, StorageStateSource } from './auth-state.js';

export type ScanStatus = 'completed' | 'partial' | 'failed';
export type FindingKind = 'violation' | 'incomplete';
export type Impact = 'critical' | 'serious' | 'moderate' | 'minor' | null;

export interface FindingOccurrence {
  route: string;
  stateId: string;
  target: string[];
  html?: string;
  failureSummary?: string;
}

export interface ScanFinding {
  fingerprint: string;
  kind: FindingKind;
  ruleId: string;
  impact: Impact;
  tags: string[];
  help: string;
  helpUrl?: string;
  description?: string;
  route: string;
  stateId: string;
  target: string[];
  componentHint?: string;
  occurrences: FindingOccurrence[];
}

export interface ScanCheckSummary {
  ruleId: string;
  count: number;
  routes: string[];
}

export interface ScanPageResult {
  url: string;
  stateId: string;
  status: number | null;
  violationCount: number;
  incompleteCount: number;
  passCount: number;
}

export interface ScanError {
  code: string;
  message: string;
  route?: string;
}

export interface ScanArtifacts {
  screenshotDataUrl?: string;
}

export interface ScanResult {
  schemaVersion: 1;
  scanFingerprint: string;
  target: string;
  status: ScanStatus;
  pages: ScanPageResult[];
  findings: ScanFinding[];
  violations: ScanFinding[];
  incomplete: ScanFinding[];
  passes: ScanCheckSummary[];
  errors: ScanError[];
  metadata: Record<string, string | number | boolean>;
  artifacts?: ScanArtifacts;
}

export interface AuthScanOptions {
  /** A local path or trusted in-memory Playwright storage state. */
  storageState?: StorageStateSource;
  /** Required when storageState is a path; the path must remain inside this absolute root. */
  allowedLocalRoot?: string;
  role?: RoleIdentity;
  expiresAt?: string | number;
  sessionStorage?: AuthStateOptions['sessionStorage'];
}

/** Configuration for a bounded, read-only same-origin crawl. */
export interface CrawlConfig {
  startUrls: string[];
  explicitRoutes?: string[];
  allowedOrigins?: string[];
  maxPages?: number;
  maxDepth?: number;
  maxDurationMs?: number;
  maxResponseBytes?: number;
  concurrency?: number;
  followLinks?: boolean;
  includePatterns?: string[];
  excludePatterns?: string[];
  ignoreQueryParams?: string[];
  linkDiscovery?: 'html' | 'sitemap' | 'explicit' | 'all';
  /** Optional crawl policy input; robots.txt is not treated as authorization. */
  respectRobotsTxt?: boolean;
  sitemapUrls?: string[];
  maxSitemapUrls?: number;
  maxSitemapEntries?: number;
  maxSitemapDepth?: number;
  browser?: 'chromium' | 'firefox' | 'webkit';
  viewport?: { width: number; height: number };
  timeoutMs?: number;
  tags?: string[];
  waitFor?: { selector?: string; timeoutMs?: number };
  urlPolicy?: UrlSafetyPolicy;
  userAgent?: string;
  colorScheme?: 'light' | 'dark';
  reducedMotion?: boolean;
  storageState?: StorageStateSource;
  allowedLocalRoot?: string;
  role?: RoleIdentity;
  expiresAt?: string | number;
  sessionStorage?: SessionStorageSetup[];
  authState?: AuthStateOptions;
}

export type CrawlDiscoverySource = 'explicit' | 'link' | 'sitemap';
export type CrawlManifestStatus = 'scanned' | 'skipped' | 'failed';
export type CrawlSkipReason = 'duplicate' | 'invalid-url' | 'unsupported-scheme' | 'cross-origin' | 'unsafe-url' | 'excluded' | 'not-included' | 'depth-limit' | 'page-limit' | 'duration-limit' | 'unsupported-link' | 'download' | 'sitemap-limit' | 'sitemap-depth-limit' | 'robots-disallowed' | 'non-html';

export interface CrawlManifestEntry {
  url: string;
  normalizedUrl?: string;
  depth: number;
  source: CrawlDiscoverySource;
  status: CrawlManifestStatus;
  reason?: CrawlSkipReason | string;
  discoveredFrom?: string;
  finalUrl?: string;
  statusCode?: number | null;
  responseBytes?: number;
  redirectChain?: string[];
  rawPageIndex?: number;
}

export interface CrawlManifest {
  config: CrawlConfig;
  startedAt: string;
  completedAt: string;
  entries: CrawlManifestEntry[];
  scanned: number;
  skipped: number;
  failed: number;
  partial: boolean;
  stopReasons: string[];
}

export interface CrawlResult extends ScanResult {
  manifest: CrawlManifest;
  rawPageResults: ScanResult[];
  /** Convenience projections of manifest data for consumers that do not need the full manifest. */
  skipped: CrawlManifestEntry[];
  limits: {
    pages: { limit: number; used: number; exceeded: boolean };
    depth: { limit: number; exceeded: boolean };
    duration: { limit: number; elapsedMs: number; exceeded: boolean };
    responseBytes: { limit: number; exceeded: boolean };
    concurrency: number;
  };
  redirects: Array<{ from: string; to: string; blocked?: boolean }>;
}

export interface FixtureNode {
  target: string | string[];
  html?: string;
  failureSummary?: string;
}

export interface FixtureRuleResult {
  id: string;
  impact?: Impact;
  tags?: string[];
  help?: string;
  helpUrl?: string;
  description?: string;
  componentHint?: string;
  nodes?: FixtureNode[];
}

export interface FixturePageInput {
  url: string;
  stateId?: string;
  status?: number;
  violations?: FixtureRuleResult[];
  incomplete?: FixtureRuleResult[];
  passes?: FixtureRuleResult[];
}

export interface FixtureScanInput {
  target: string;
  pages: FixturePageInput[];
  configHash?: string;
  status?: ScanStatus;
  errors?: ScanError[];
  metadata?: Record<string, string | number | boolean>;
}

export interface FixtureScanAsyncInput extends FixtureScanInput {
  urlPolicy?: UrlSafetyPolicy;
}

export interface Baseline {
  fingerprints: string[];
  revision?: string;
}

export interface PolicyDefinition {
  failOn?: {
    impacts?: Array<Exclude<Impact, null>>;
    rules?: string[];
    newOnly?: boolean;
    incomplete?: boolean;
    scanErrors?: boolean;
  };
  baseline?: Baseline | string[];
  changedScope?: 'all' | 'changed-routes' | 'changed-components';
  maxPages?: number;
}

export type PolicyStatus = 'pass' | 'fail' | 'manual-review' | 'error';

export interface PolicyIssue {
  type: 'finding' | 'incomplete' | 'scan-error' | 'limit';
  message: string;
  fingerprint?: string;
  ruleId?: string;
  route?: string;
}

export interface PolicyEvaluation {
  status: PolicyStatus;
  exitCode: 0 | 1 | 2;
  failures: PolicyIssue[];
  warnings: PolicyIssue[];
  consideredFindings: string[];
}
