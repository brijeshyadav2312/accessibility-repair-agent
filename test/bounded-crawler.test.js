import assert from 'node:assert/strict';
import test from 'node:test';
import * as core from '../dist/index.js';
import { createBoundedCrawlerFixture } from './fixtures/bounded-crawler-server.js';

function crawlOrSkip(t) {
  if (typeof core.crawlSite !== 'function') {
    t.skip('bounded crawler core is not exported yet; expected crawlSite(options)');
    return undefined;
  }
  return core.crawlSite;
}

function sitemapOrSkip(t) {
  if (typeof core.parseSitemapXml !== 'function') {
    t.skip('sitemap XML parser is not exported yet; expected parseSitemapXml(xml, baseUrl)');
    return undefined;
  }
  return core.parseSitemapXml;
}

function fixtureOptions(fixture, overrides = {}) {
  return {
    startUrls: [fixture.url('/fixture')],
    allowedOrigins: [fixture.origin],
    urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    maxPages: 25,
    maxDepth: 3,
    maxDurationMs: 10_000,
    maxResponseBytes: 1_000_000,
    concurrency: 1,
    followLinks: true,
    includePatterns: [],
    excludePatterns: [],
    ignoreQueryParams: ['utm_source'],
    linkDiscovery: 'html',
    urlPolicy: { allowHttp: true, allowLocalhost: true, allowedPorts: [Number(new URL(fixture.origin).port)] },
    ...overrides,
  };
}

function pageUrls(result) {
  return result.manifest.entries.filter((entry) => entry.status === 'scanned').map((entry) => entry.finalUrl ?? entry.normalizedUrl ?? entry.url);
}

function skippedFor(result, url) {
  return result.manifest.entries.find((entry) => entry.status === 'skipped' && entry.url === url) ?? result.manifest.entries.find((entry) => entry.status === 'skipped' && entry.normalizedUrl === url);
}

test('bounded crawler fixture exposes stable routes and records requests', async () => {
  const fixture = await createBoundedCrawlerFixture();
  try {
    const response = await fetch(fixture.url('/fixture'));
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Same-origin page/);
    assert.deepEqual(fixture.requests.map(({ method, path }) => `${method} ${path}`), ['GET /fixture']);
  } finally {
    await fixture.close();
  }
});

test('crawl discovers a safe same-origin child once and records duplicate fragments', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture, { startUrls: [fixture.url('/simple')] }));
    assert.deepEqual(pageUrls(result), [fixture.url('/simple'), fixture.url('/simple-child')]);
    assert.equal(result.manifest.entries.some((entry) => entry.reason === 'duplicate'), true);
    assert.equal(result.status, 'completed');
    assert.deepEqual([...new Set(fixture.requests.map((request) => request.path))].sort(), ['/simple', '/simple-child']);
  } finally {
    await fixture.close();
  }
});

test('crawl discovers same-origin pages and records external, private, unsupported, download, and destructive skips', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture));
    const urls = pageUrls(result);
    assert.deepEqual(urls, [fixture.url('/fixture'), fixture.url('/same-origin'), fixture.url('/nested/child'), fixture.url('/nested/grandchild')]);
    assert.equal(skippedFor(result, 'https://outside.example.test/external').reason, 'external-origin');
    assert.equal(skippedFor(result, 'http://192.168.0.1/private').reason, 'private-network');
    assert.equal(skippedFor(result, 'mailto:fixture@example.test').reason, 'unsupported-scheme');
    assert.equal(skippedFor(result, 'javascript:void(0)').reason, 'unsupported-scheme');
    assert.equal(skippedFor(result, 'ftp://outside.example.test/archive').reason, 'unsupported-scheme');
    assert.equal(skippedFor(result, fixture.url('/download/report.pdf')).reason, 'download');
    assert.equal(skippedFor(result, fixture.url('/account/delete')).reason, 'destructive');
    assert.equal(fixture.requests.some((request) => request.path === '/download/report.pdf'), false);
    assert.equal(fixture.requests.some((request) => request.path === '/account/delete' || request.path === '/dangerous-delete' || request.method !== 'GET'), false);
    assert.equal(result.status, 'partial');
  } finally {
    await fixture.close();
  }
});

test('a missing sitemap is recorded as a skip, not a partial scan failure', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture, {
      startUrls: [fixture.url('/simple')],
      linkDiscovery: 'sitemap',
      sitemapUrls: [fixture.url('/missing-sitemap.xml')],
    }));
    assert.equal(result.status, 'completed');
    assert.equal(result.errors.length, 0);
    assert.equal(result.manifest.partial, false);
    assert.equal(result.skipped.some((entry) => entry.reason === 'sitemap-not-found'), true);
  } finally {
    await fixture.close();
  }
});

test('sitemap and sitemap-index XML parsing is deterministic and bounded by the crawler contract', async (t) => {
  const parseSitemapXml = sitemapOrSkip(t);
  if (!parseSitemapXml) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const indexXml = await (await fetch(fixture.url('/sitemap-index.xml'))).text();
    const index = parseSitemapXml(indexXml, fixture.origin);
    assert.equal(index.kind, 'sitemapindex');
    assert.deepEqual(index.sitemaps, [fixture.url('/sitemap-part-1.xml'), fixture.url('/sitemap-part-2.xml'), 'https://outside.example.test/sitemap.xml']);

    const partXml = await (await fetch(fixture.url('/sitemap-part-1.xml'))).text();
    const part = parseSitemapXml(partXml, fixture.origin);
    assert.equal(part.kind, 'urlset');
    assert.deepEqual(part.urls, [fixture.url('/same-origin'), fixture.url('/nested/child')]);
    assert.equal(part.urls.length <= 3, true, 'test contract applies maxUrls when consuming parser output');

    const malformed = parseSitemapXml('<?xml version="1.0"?><urlset><url><loc>/broken</loc></url>', fixture.origin);
    assert.equal(malformed.kind, 'unknown');
    assert.deepEqual(malformed.urls, []);
  } finally {
    await fixture.close();
  }
});

test('sitemap index discovery caps URLs, skips external origins, and reports malformed XML', async (t) => {
  if (typeof core.parseSitemap !== 'function') return t.skip('parseSitemap(options) is not exported');
  const fixture = await createBoundedCrawlerFixture();
  try {
    const options = { url: fixture.url('/sitemap-index.xml'), allowedOrigins: [fixture.origin], maxSitemaps: 3, maxUrls: 3, urlPolicy: fixtureOptions(fixture).urlPolicy };
    const result = await core.parseSitemap(options);
    assert.deepEqual(result.urls, [fixture.url('/same-origin'), fixture.url('/nested/child'), fixture.url('/nested/grandchild')]);
    assert.equal(result.skipped.some((entry) => entry.url === 'https://outside.example.test/sitemap.xml' && entry.reason === 'external-origin'), true);
    assert.equal(result.evidence.some((entry) => entry.url === fixture.url('/sitemap-index.xml')), true);
    assert.equal(fixture.requests.some((request) => request.server === 'external'), false);
    const malformed = await core.parseSitemap({ ...options, url: fixture.url('/malformed-sitemap.xml') });
    assert.deepEqual(malformed.urls, []);
    assert.equal(malformed.errors.some((error) => error.code === 'sitemap-malformed'), true);
  } finally {
    await fixture.close();
  }
});

test('page and depth limits stop discovery with a partial result', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const pageLimited = await crawlSite(fixtureOptions(fixture, { startUrls: [fixture.url('/simple')], maxPages: 1 }));
    assert.equal(pageLimited.pages.length, 1);
    assert.equal(pageLimited.status, 'partial');
    assert.equal(pageLimited.manifest.stopReasons.includes('page-limit'), true);

    const depthLimited = await crawlSite(fixtureOptions(fixture, { startUrls: [fixture.url('/simple')], maxDepth: 0 }));
    assert.deepEqual(pageUrls(depthLimited), [fixture.url('/simple')]);
    assert.equal(depthLimited.skipped.some((entry) => entry.reason === 'max-depth'), true);
  } finally {
    await fixture.close();
  }
});

test('duration limits produce a partial scan without waiting on the whole slow branch', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const startedAt = Date.now();
    const result = await crawlSite(fixtureOptions(fixture, {
      startUrls: [fixture.url('/slow')],
      maxDurationMs: 20,
    }));
    const elapsed = Date.now() - startedAt;
    assert.equal(result.status, 'partial');
    assert.equal(result.manifest.stopReasons.includes('duration-limit'), true);
    assert.ok(elapsed < 3_000, `fixture exceeded the bounded wait: ${elapsed}ms`);
  } finally {
    await fixture.close();
  }
});

test('same-origin redirects are retained while cross-origin redirects are blocked', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture, {
      startUrls: [fixture.url('/redirect'), fixture.url('/redirect-external')],
      followLinks: false,
    }));
    assert.equal(result.manifest.entries.some((entry) => entry.url === fixture.url('/redirect')), true);
    assert.equal(result.manifest.entries.some((entry) => entry.url === fixture.url('/redirect-external')), true);
    assert.equal(result.manifest.entries.some((entry) => entry.url === fixture.url('/redirect') && entry.redirectChain?.includes(fixture.url('/same-origin'))), true);
    assert.equal(result.errors.some((error) => error.code === 'redirect-origin-not-allowed'), true);
    assert.equal(fixture.requests.some((request) => request.server === 'external'), false);
  } finally {
    await fixture.close();
  }
});

test('destructive forms are not submitted and downloads are skipped even when discovered', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture, { startUrls: [fixture.url('/form')] }));
    assert.equal(result.status, 'completed');
    assert.equal(result.manifest.entries.some((entry) => entry.reason === 'destructive'), true);
    assert.equal(result.manifest.entries.some((entry) => entry.reason === 'download'), true);
    assert.equal(fixture.requests.some((request) => request.method !== 'GET'), false);
    assert.equal(fixture.requests.some((request) => request.path === '/dangerous-delete'), false);
    assert.equal(fixture.requests.some((request) => request.path === '/download/report.pdf'), false);
  } finally {
    await fixture.close();
  }
});

test('optional robots policy skips disallowed paths and keeps allow precedence', async (t) => {
  const crawlSite = crawlOrSkip(t);
  if (!crawlSite) return;
  const fixture = await createBoundedCrawlerFixture();
  try {
    const result = await crawlSite(fixtureOptions(fixture, {
      startUrls: [fixture.url('/fixture')],
      respectRobotsTxt: true,
    }));
    assert.equal(result.manifest.entries.some((entry) => entry.reason === 'robots-disallowed'), true);
    assert.equal(result.manifest.entries.some((entry) => entry.url === fixture.url('/nested/child') && entry.reason === 'robots-disallowed'), true);
    assert.equal(fixture.requests.some((request) => request.path === '/robots.txt'), true);
  } finally {
    await fixture.close();
  }
});

test('robots parser applies wildcard rules and longest allow precedence', () => {
  assert.equal(typeof core.parseRobotsTxt, 'function');
  const rules = core.parseRobotsTxt('User-agent: *\nDisallow: /private\nDisallow: /private/deep\nAllow: /private/deep/public\n');
  assert.deepEqual(rules.disallow, ['/private', '/private/deep']);
  assert.deepEqual(rules.allow, ['/private/deep/public']);
});
