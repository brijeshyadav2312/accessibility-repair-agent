# Running the scanner

## Local development

Install dependencies and the browser once:

```bash
npm install
npx playwright install chromium
```

Start the web interface:

```bash
npm run dev
```

Open `http://localhost:3000`, enter an HTTPS URL, and choose **Single page**, **Same-origin sample**, or **Interactive flow**. The interface calls the Node.js API route, which validates the target, opens it with Playwright, runs axe-core, and displays the normalized findings.

Scan requests are now durable local jobs. The browser submits a job, receives live progress over Server-Sent Events, and can be refreshed without losing the saved job/result. Jobs are stored under `.scan-jobs/` by default; set `SCAN_JOB_DIRECTORY` to choose another local directory. This is an in-process worker for the first milestone, not a multi-process production queue yet.

The job API is:

```text
POST /api/scans                 create a job (202)
GET  /api/scans/:id             read the durable job/result
GET  /api/scans/:id/events      receive snapshot/progress/terminal SSE events
DELETE /api/scans/:id           request cancellation
```

The create endpoint accepts an `Idempotency-Key` header. Reusing the same key with the same input returns the same job; reusing it with different input is rejected. A trusted local development run may set `ALLOW_HTTP_SCANS=true`; hosted deployments should leave it disabled and keep the outbound network policy restrictive.

Interactive flow jobs use `scope: "flow"` and a versioned declarative flow. The API overwrites the flow seed URL with the top-level `url` so the user-visible target and flow execution cannot silently diverge:

```json
{
  "url": "https://example.com",
  "scope": "flow",
  "flow": {
    "id": "menu-review",
    "version": 1,
    "steps": [
      { "type": "click", "locator": { "role": "button", "name": "Open menu" } },
      { "type": "scan", "stateId": "menu-open" }
    ]
  }
}
```

Flow steps are read-only and bounded. Submissions, downloads, uploads, destructive controls, arbitrary code, ambiguous locators, unsafe navigation, and unapproved origins are rejected before a dependent checkpoint can be reported successful. Flows can use the same local authenticated state controls described below.

### Local authenticated and role-based scans

Authentication is supported only through local files or trusted in-memory state supplied by local code. Raw cookies, tokens, passwords, and storage values are not accepted through the HTTP API and are removed from durable job records. File-backed state requires an explicit absolute root; symlink escapes, remote URLs, UNC paths, malformed state, and expired metadata are rejected.

CLI example:

```bash
npm run scan -- \
  --url https://app.example.com/private \
  --auth-state /trusted/auth/user.json \
  --auth-root /trusted/auth \
  --role user \
  --out user-private.json
```

The web API/UI requires `ALLOW_LOCAL_AUTH_STATE=true` for path-backed auth and can use `AUTH_STATE_ROOT` as the default allowed root. A request may include `authStatePath`, `authStateRoot`, and `role`, but never raw `storageState`. Use separate jobs for anonymous, user, and admin roles; result metadata retains `authRoleId` and `authRoleName` so findings are not merged across roles.

Auth failures are classified separately: `auth-state-expired`, `auth-login-redirect`, `auth-unauthorized`, `auth-mfa-required`, and `auth-captcha-required`. These failures are non-transient and do not enter the ordinary browser retry loop. Declarative session-storage setup is supported through the CLI’s `--session-storage` JSON file and contains only origin/entry data, never scripts or evaluation code.

The API rejects private, loopback, link-local, metadata, reserved, and non-HTTPS targets by default. To scan an HTTP fixture locally, set `ALLOW_HTTP_SCANS=true` before starting the app. Do not enable this for an internet-facing deployment without an outbound network policy.

## CLI

```bash
npm run scan -- --url https://example.com --out scan.json
npm run scan -- --url https://example.com --policy accessibility-repair.policy.json --format markdown --out scan.md
npm run scan -- --url https://example.com --format html --out scan.html
```

The CLI exits with:

- `0`: policy passed; manual-review warnings may still be present;
- `1`: policy violation, such as a new critical/serious finding;
- `2`: the scan is not trustworthy or could not complete, including SSRF rejection, browser failure, or scan error.

The CLI supports both single-page and bounded site scans. The web UI’s `Same-origin sample` option uses a bounded crawl of up to 10 pages and depth 2. More advanced sitemap/route/robots settings are available through the core `CrawlConfig` API and will be exposed in a later configuration UI.

## CI integration

Run the same commands after installing Chromium in the CI runner:

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 22
    cache: npm
- run: npm ci
- run: npx playwright install --with-deps chromium
- run: npm run scan -- --url "$A11Y_TARGET_URL" --policy accessibility-repair.policy.json --format sarif --out artifacts/a11y.sarif
```

The CLI supports `json`, `markdown`, `html`, and `sarif` output. Keep `A11Y_TARGET_URL` in a protected environment variable and do not expose authenticated storage state to pull requests from forks.

## Trust boundary

Automated axe findings are not a WCAG conformance claim. Review `incomplete` results manually, and complete keyboard, focus, screen-reader, content, zoom/reflow, and task-based checks before making an accessibility statement.
