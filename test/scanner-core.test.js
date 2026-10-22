import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluatePolicy,
  findingIdentity,
  isPrivateIp,
  normalizeUrl,
  renderHtmlReport,
  renderMarkdownReport,
  scanFixture,
  scanFixtureSafely,
  scanPage,
  validateRedirectChain,
  validateUrlSafety,
} from '../dist/index.js';

test('normalizes crawl URLs and removes tracking-only differences', () => {
  assert.equal(
    normalizeUrl('HTTPS://Example.com:443/a//?utm_source=x&b=2&a=1#section'),
    'https://example.com/a?a=1&b=2',
  );
  assert.equal(normalizeUrl('https://example.com'), 'https://example.com/');
});

test('blocks SSRF destinations and supports deterministic resolver fixtures', async () => {
  assert.equal(isPrivateIp('127.0.0.1'), true);
  assert.equal(isPrivateIp('::1'), true);
  assert.equal(isPrivateIp('8.8.8.8'), false);
  assert.equal((await validateUrlSafety('http://127.0.0.1/', { allowHttp: true })).code, 'private-address');
  const allowed = await validateUrlSafety('https://fixture.example.test/path', {
    resolver: async () => ['203.0.113.20'],
    allowedOrigins: ['https://fixture.example.test'],
  });
  assert.equal(allowed.ok, false, 'documentation IPs are intentionally reserved and blocked by default');
  assert.equal((await validateUrlSafety('https://fixture.example.test/path', {
    resolver: async () => ['93.184.216.34'],
    allowedOrigins: ['https://fixture.example.test'],
  })).ok, true);
});

test('redirect validation prevents cross-origin redirects', async () => {
  const result = await validateRedirectChain([
    'https://example.com/start',
    'https://example.com/final',
    'https://evil.example/steal',
  ], { resolver: async () => ['93.184.216.34'] });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'origin-not-allowed');
});

test('fixture scans produce stable finding fingerprints and retain occurrences', () => {
  const scan = scanFixture({
    target: 'https://example.com',
    configHash: 'fixture-v1',
    pages: [
      { url: 'https://example.com/', violations: [{ id: 'button-name', impact: 'serious', nodes: [{ target: '#save' }] }] },
      { url: 'https://example.com', violations: [{ id: 'button-name', impact: 'serious', nodes: [{ target: ['#save'] }] }] },
    ],
  });
  assert.equal(scan.violations.length, 1);
  assert.equal(scan.violations[0].occurrences.length, 2);
  assert.equal(scan.violations[0].fingerprint, findingIdentity({ kind: 'violation', ruleId: 'button-name', route: 'https://example.com', stateId: 'initial', target: ['#save'] }));
});

test('safe fixture scanning reports URL admission failures without hiding results', async () => {
  const scan = await scanFixtureSafely({
    target: 'http://localhost:3000',
    pages: [{ url: 'http://localhost:3000', passes: [{ id: 'html-has-lang', nodes: [{ target: 'html' }] }] }],
    urlPolicy: { allowHttp: false },
  });
  assert.equal(scan.status, 'partial');
  assert.equal(scan.errors[0].code, 'url-http-disabled');
  assert.equal(scan.passes[0].ruleId, 'html-has-lang');
});

test('policy fails new serious findings, honors baselines, and separates manual review', () => {
  const scan = scanFixture({
    target: 'https://example.com',
    pages: [{
      url: 'https://example.com',
      violations: [{ id: 'button-name', impact: 'serious', nodes: [{ target: '#save' }] }],
      incomplete: [{ id: 'color-contrast', impact: 'moderate', nodes: [{ target: '.muted' }] }],
    }],
  });
  const fingerprint = scan.violations[0].fingerprint;
  const baselinePass = evaluatePolicy(scan, { baseline: [fingerprint] });
  assert.equal(baselinePass.status, 'manual-review');
  assert.equal(baselinePass.exitCode, 0);
  const strict = evaluatePolicy(scan, { failOn: { incomplete: true } });
  assert.equal(strict.status, 'fail');
  assert.equal(strict.exitCode, 1);
  const partial = evaluatePolicy({ ...scan, status: 'partial', errors: [] });
  assert.equal(partial.exitCode, 2);
});

test('reports preserve scan limitations and escape untrusted finding content', () => {
  const scan = scanFixture({
    target: 'https://example.com',
    pages: [{ url: 'https://example.com', violations: [{ id: 'xss', help: '<script>alert(1)</script>', nodes: [{ target: '#content' }] }] }],
  });
  const markdown = renderMarkdownReport(scan);
  const html = renderHtmlReport(scan);
  assert.match(markdown, /not a WCAG conformance claim/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('real scanner refuses an unsafe target before launching a browser', async () => {
  const result = await scanPage({ url: 'http://127.0.0.1:3000', urlPolicy: { allowHttp: false } });
  assert.equal(result.status, 'failed');
  assert.equal(result.errors[0].code, 'url-http-disabled');
});
