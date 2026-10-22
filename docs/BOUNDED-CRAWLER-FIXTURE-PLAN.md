# Bounded crawler fixtures

`test/fixtures/bounded-crawler-server.js` binds only to `127.0.0.1` on ephemeral ports and records every request. It has a small safe route graph, a larger link-discovery graph, sitemap XML and sitemap-index documents, a malformed sitemap, a delayed page, same-origin and cross-origin redirects, a download, and destructive links/forms. No external service is used.

`test/bounded-crawler.test.js` exercises the exported `crawlSite`, `parseSitemapXml`, and `parseSitemap` interfaces. It covers:

- same-origin discovery, fragment deduplication, and skipped external, private, and unsupported links;
- a bounded sitemap index, XML URL sets, external sitemap exclusion, and malformed XML reporting;
- page, depth, and duration limits with partial status;
- redirect evidence and a blocked cross-origin redirect, verified against the external fixture's request ledger;
- download and destructive link/form skips, verified against the primary fixture's request ledger.
- optional `robots.txt` policy behavior and wildcard allow precedence.

Run `npm run test:core` for the Node tests and core typecheck, or `npm test` for the full Next.js build and Node suite. The tests use `concurrency: 1` and local fixtures for reproducible discovery order. The time-bound scenario uses a 100 ms server delay and a 20 ms crawl deadline; it checks a broad wall-time ceiling only to catch an unbounded wait.

The crawler core and sitemap parser are supplied by `src/crawler.ts`; these tests do not implement them. Browser-based tests require Playwright Chromium installed. This suite does not cover authenticated flows, byte/concurrency stress, or an independently controlled clock.
