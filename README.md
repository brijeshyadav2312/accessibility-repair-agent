# Accessibility Repair Agent

Accessibility Repair Agent is a developer-first accessibility workbench. The current implementation provides real single-page, bounded same-origin site, safe read-only interactive-flow, and local authenticated/role-aware scans powered by Playwright and axe-core, a safe URL admission layer, normalized findings, CI policy evaluation, JSON/Markdown/HTML/SARIF reports, durable scan jobs, and an accessible Next.js review interface.

## Current flow

```text
URL/scope/flow → SSRF-safe admission → page/crawl/flow execution → Playwright → axe-core → normalized findings → policy/report
```

The web app creates durable jobs through `POST /api/scans`. Choose **Single page**, **Same-origin sample**, or **Interactive flow** in the interface. The CLI uses the same scanner and policy primitives:

```bash
npm install
npx playwright install --with-deps chromium
npm run dev
```

Open `http://localhost:3000` and scan an HTTPS URL. By default, the hosted-style API blocks HTTP, loopback, private, link-local, metadata, multicast, and reserved destinations.

For a trusted local fixture:

```bash
ALLOW_HTTP_SCANS=true npm run dev
npm run scan -- --url http://127.0.0.1:3000 --allow-http --out scan.json
npm run scan -- --url https://example.com --scope site --max-pages 25 --max-depth 3 --out site-scan.json
```

The CLI exits with `0` for policy pass/manual-review warnings, `1` for policy violations, and `2` when the scan is not trustworthy or cannot complete.

## Bounded crawler (core API)

The scanner domain exports `crawlSite` from `dist/index.js`. It accepts `CrawlConfig` with `startUrls`, optional `explicitRoutes`/`sitemapUrls`, `linkDiscovery` (`html`, `sitemap`, `explicit`, or `all`), and page, depth, duration, response-byte, sitemap, and concurrency limits. It returns a `ScanResult`-compatible aggregate plus `manifest` entries (including skipped/failed reasons, redirects, source, and depth) and `rawPageResults` for each scanned route. URL admission defaults to HTTPS/public destinations; trusted local HTTP fixtures must explicitly supply `urlPolicy` with HTTP, loopback, and their port enabled.

```js
import { crawlSite } from './dist/index.js';
const result = await crawlSite({ startUrls: ['https://example.com/'], maxPages: 10, maxDepth: 2, linkDiscovery: 'all' });
console.log(result.status, result.manifest, result.findings);
```

Generic discovery follows rendered anchors only: it does not click controls, submit forms, or download files. Optional `robots.txt` rules can be enabled with `respectRobotsTxt`; robots are treated as a crawl policy input, not authorization. The crawler enforces response body size after Playwright has received a navigation response; a server with no reliable `Content-Length` may transfer more than the cap before the route is marked failed. The web UI and CLI now expose bounded site scans; the core API additionally supports explicit sitemap/route configuration.

## Interactive flows (core API)

Interactive flows are versioned, declarative, and read-only by default. They support `goto`, `click`, `fill`, `press`, `hover`, `scroll`, `waitFor`, `waitForUrl`, and named `scan` checkpoints. Each checkpoint retains its route/state identity, axe result, and screenshot artifact. Unsafe navigation, downloads, uploads, form submission, destructive controls, arbitrary code, ambiguous locators, and unapproved origins are rejected.

```js
import { runInteractiveFlow } from './dist/index.js';

const result = await runInteractiveFlow({
  id: 'menu-review',
  version: 1,
  startUrl: 'https://example.com/',
  limits: { maxActions: 10, maxNavigationCount: 3, maxDurationMs: 60_000 },
  steps: [
    { type: 'click', locator: { role: 'button', name: 'Open menu' } },
    { type: 'scan', stateId: 'menu-open' },
  ],
});
console.log(result.manifest, result.checkpoints);
```

Authenticated scanning is supported for local/CI-controlled storage state; hosted credential collection and remote auth-state uploads remain intentionally unsupported.

## Local authenticated scanning

Authenticated scanning is local-only. Supply a Playwright storage-state JSON file that already exists on the machine; raw cookie/token values are not accepted by the HTTP API, persisted in job records, or included in scan metadata. The file must be inside an explicit allowed root and may include an optional expiry timestamp and role identity.

```bash
npm run scan -- \
  --url https://app.example.com/private \
  --auth-state /trusted/auth/user.json \
  --auth-root /trusted/auth \
  --role user \
  --out authenticated-user.json
```

For the web API/UI, start the trusted local app with `ALLOW_LOCAL_AUTH_STATE=true` and optionally `AUTH_STATE_ROOT=/trusted/auth`. The request can provide `authStatePath`, `authStateRoot`, and `role`; it must not provide raw `storageState`. Expired state, login redirects, unauthorized responses, MFA, and CAPTCHA are classified as authentication failures and are not treated as ordinary browser retries.

Role identity is retained in result metadata (`authRoleId`, `authRoleName`) so anonymous, user, and admin scans stay separate. Run each role as its own job/report; this implementation intentionally does not merge roles into one result.

## Checks

```bash
npm test
npm audit --omit=dev --audit-level=high
npm run build
```

The automated suite covers URL safety and SSRF boundaries, redirect enforcement, finding fingerprints, baseline policy behavior, report escaping, safe interactive flows, checkpoint preservation, destructive-action rejection, and rejection before launching a browser for unsafe targets. A live local scan has also been exercised against the production Next.js server.

## Important boundary

axe-core can detect many common issues but cannot establish full WCAG conformance. Incomplete results require manual review, and this tool does not make legal or conformance claims. The same limitation is displayed in the UI and exported reports.

## Roadmap from the implementation plan

- Authenticated storage-state handling with expiry and redaction.
- Grounded AI explanations using structured output and provider abstraction.
- React/Next.js source mapping and deterministic high-confidence fixers.
- Isolated before/after patch previews and validation receipts.
- Reviewed baselines and richer GitHub PR annotations.

See `docs/ACCESSIBILITY-REPAIR-AGENT-PLAN.md` for the original complete product, architecture, edge-case, and security plan. See `docs/REMAINING-IMPLEMENTATION-PLAN.md` for the detailed plan for crawling, flows, AI explanations, source mapping, repairs, previews, GitHub integration, workspaces, and operations. See `docs/LOCAL-AND-CI.md` for CLI and workflow usage.

For an exact audit of what is implemented versus still missing, see `docs/CURRENT-STATUS-AND-NEXT-PLAN.md`.
