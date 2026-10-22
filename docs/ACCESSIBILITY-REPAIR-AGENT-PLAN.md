# Accessibility Repair Agent

## Full product and implementation plan

**Status:** Planning complete; implementation not started  
**Recommended first release:** Developer-first, repository-connected remediation workbench  
**Primary audience:** Front-end developers, QA engineers, accessibility specialists, and web agencies  
**Conformance target:** WCAG 2.2 AA as a testing reference, never as an automatic legal/compliance claim

---

## 1. Executive summary

Accessibility scanners already detect many common problems. The stronger product opportunity is to close the loop between a rendered failure and a safe, reviewable, verifiable source-code change:

> **URL or user flow → Playwright rendering → axe-core findings → plain-language explanation → source-aware patch proposal → before/after preview → re-scan and test receipt**

The product should not be positioned as another accessibility score or as an automated WCAG certification tool. W3C explicitly says that no single tool can determine whether a site meets accessibility standards and that knowledgeable human evaluation is required. axe-core also reports `incomplete` results where manual review is needed.

The differentiator is therefore **verified remediation**, not detection alone.

### Recommended product shape

Build a pnpm TypeScript monorepo with:

1. A Next.js web application for projects, scans, findings, explanations, diffs, previews, and reports.
2. A separate Node.js scanner worker running Playwright and `@axe-core/playwright`.
3. A shared domain package for scan schemas, fingerprints, configuration, and policy evaluation.
4. A CLI package that runs locally and in CI without sending source code to the hosted app.
5. A GitHub Action that invokes the CLI, uploads artifacts, and fails according to explicit policy.
6. PostgreSQL for durable metadata and findings, Redis/BullMQ for job orchestration, and object storage for screenshots and reports.

The worker must be separate from the Next.js request process. Browser scans, repository builds, and before/after validation can be long-running, memory-intensive, and unsuitable for a serverless request timeout.

---

## 2. Research findings and product improvements

### What the proposed idea gets right

- Playwright handles modern dynamic applications, browser contexts, route navigation, authentication state, and scripted interactions.
- axe-core is widely adopted, configurable, supports WCAG tags, and integrates directly with Playwright.
- Developers need issue explanations and fixes in the context of their actual code, not only HTML snippets.
- CI enforcement turns an audit into a repeatable engineering practice.
- A portfolio site that passes a documented, independently checked accessibility process is a credible product demonstration.

### What must be improved before implementation

#### 2.1 Separate URL-only analysis from repository-connected repair

A URL gives us rendered HTML, CSS, browser state, screenshots, and axe results. It does **not** reliably identify the source file or generate a safe source diff. The product must have two explicit modes:

- **Scan mode:** URL, sitemap, or configured flow; produces findings, explanations, evidence, and suggested code patterns.
- **Repair mode:** connected repository or uploaded source snapshot; maps findings to source, generates a diff, builds a patched copy, previews it, and validates it.

Never claim to have generated a repository diff when only a URL was provided.

#### 2.2 Start with high-confidence repair classes

Do not allow an LLM to freely edit a repository in the first release. Begin with narrow, reviewable repairs such as:

- missing or invalid document language;
- missing page title;
- missing iframe title when the purpose is known from nearby source context;
- deterministic form-label association when an existing visible label is present;
- invalid ARIA attribute or value;
- duplicate IDs where a safe deterministic rename is possible;
- missing accessible name when the intended visible text already exists.

Treat meaningful `alt` text, keyboard interaction, focus management, complex ARIA widgets, content order, and visual contrast as explanation/manual-review workflows first.

#### 2.3 Make every fix a transaction with evidence

Every proposed patch should carry:

- the original finding and stable fingerprint;
- the exact rule and WCAG references;
- source-location confidence and mapping method;
- the patch and files changed;
- the expected accessibility improvement;
- a before/after screenshot and finding comparison;
- validation commands and results;
- unresolved manual-review items;
- human approval, rejection, or edit state.

#### 2.4 Build CI around regressions, not only totals

Existing tools demonstrate demand for thresholds and exit codes. Improve on this with:

- fail on new violations while allowing a reviewed legacy baseline;
- stable finding fingerprints across harmless DOM changes;
- optional changed-route or changed-component scope;
- separate handling for `violations`, `incomplete`, and scan errors;
- severity and rule-level policy;
- PR annotations that point to source locations when available;
- JSON, SARIF, HTML, and Markdown artifacts.

#### 2.5 Treat authenticated and interactive states as first-class

Single initial page scans miss issues hidden in menus, dialogs, tabs, validation errors, and logged-in routes. The scan model must support:

- reusable Playwright storage state;
- scripted actions with explicit selectors and waits;
- multiple roles or user states;
- route lists and sitemap discovery;
- mobile and desktop viewports;
- deterministic network mocking;
- scan checkpoints after each meaningful UI state.

#### 2.6 Make uncertainty visible

The interface must distinguish:

- **Detected:** axe reported a rule failure.
- **Explained:** the system produced a grounded explanation.
- **Proposed:** a patch was generated.
- **Validated:** the patch passed configured automated checks.
- **Needs manual review:** automation cannot establish the criterion.
- **Suppressed:** the team accepted a documented exception.

This prevents a passing automated scan from being mistaken for full accessibility conformance.

---

## 3. Product goals and non-goals

### Goals for v1

1. Scan a public or authorized URL with Playwright and axe-core.
2. Crawl a bounded set of routes and configured interactive states.
3. Store complete scan evidence, including violations, incomplete results, passes, timing, viewport, and browser metadata.
4. Group duplicate findings by rule, route/state, and likely shared component.
5. Explain findings in plain language with WCAG references and source citations.
6. Connect a repository and generate reviewable, minimal patch proposals for supported rule classes.
7. Create an isolated before/after preview and re-run targeted checks.
8. Provide a CLI and GitHub Action that can fail builds using a documented policy.
9. Export reports suitable for developers, agencies, and client review.
10. Make the product UI itself keyboard accessible and WCAG AA-oriented.

### Explicit non-goals for v1

- Claiming legal compliance or WCAG certification.
- Replacing an expert accessibility audit or user testing.
- Automatically fixing arbitrary repository code.
- Running untrusted repository code in the main web process.
- Crawling the entire public internet without strong bounds and authorization.
- Storing passwords or long-lived authentication secrets in plaintext.
- Applying patches directly to a user's default branch.
- Supporting every framework's source mapping on day one.

---

## 4. Personas and jobs to be done

### Front-end developer

**Job:** Find the actual component causing a failure, understand it quickly, apply a small patch, and prove that it did not regress.

**Needs:** local CLI, source location, diff, preview, targeted re-scan, existing-test integration, low noise.

### QA engineer

**Job:** Run repeatable accessibility checks across routes and states and attach evidence to a pull request.

**Needs:** deterministic flows, stable fingerprints, artifacts, baselines, clear exit codes, retry diagnostics.

### Accessibility specialist

**Job:** Triage automated results, identify manual-review work, and give teams actionable guidance.

**Needs:** raw axe data, incomplete results, screenshots, DOM context, WCAG/ACT references, annotations, approval workflow.

### Web agency

**Job:** Audit multiple client sites, produce branded evidence, track progress, and avoid exposing client secrets.

**Needs:** workspaces, projects, roles, recurring scans, shareable reports, exports, retention controls, white-label options later.

### Engineering manager

**Job:** Prevent new accessibility regressions from merging without making legacy cleanup block all delivery.

**Needs:** policy configuration, baseline management, trend metrics, PR status, ownership, audit trail.

---

## 5. Core use cases and user flows

### UC-01: Scan one public URL

1. User enters a valid HTTPS URL.
2. System validates and normalizes it.
3. User selects WCAG 2.2 A/AA tags, viewport, browser, timeout, and crawl limit.
4. A scan job is queued.
5. Worker opens a fresh browser context, navigates, waits for the configured readiness condition, and runs axe.
6. System stores violations, incomplete checks, passes, screenshot, DOM snippets, and metadata.
7. Dashboard shows summary, severity, route, rule, and manual-review indicators.

**Success:** User can open one finding and understand what failed, where it appeared, why it matters, and what evidence supports it.

### UC-02: Crawl a bounded site

Inputs may be a start URL, sitemap URL, explicit route list, or same-origin link discovery.

Rules:

- default to same-origin only;
- normalize fragments, trailing slashes, and safe query parameters;
- enforce maximum pages, depth, duration, response size, and concurrency;
- deduplicate URLs before navigation;
- record excluded URLs and reasons;
- do not submit forms or follow destructive actions during generic crawling.

**Success:** Scan completes with a crawl manifest and transparent partial/failure status if limits are reached.

### UC-03: Scan an interactive state

User defines a flow such as:

1. open home page;
2. click “Menu”;
3. scan state `mobile-menu-open`;
4. close menu;
5. click “Sign in”;
6. fill a test account from a secret reference;
7. scan state `authenticated-dashboard`.

Each checkpoint gets a state ID, screenshot, action log, and independent axe result. Actions must use safe, explicit allowlisted operations rather than arbitrary JavaScript by default.

### UC-04: Analyze an authenticated site

Supported v1 methods:

- uploaded Playwright storage state encrypted at rest;
- local CLI path to a storage-state file;
- CI secret that creates storage state during the job;
- optional user-provided login flow with secrets injected only at runtime.

Authentication state must be scoped to a project, never shown to the LLM, excluded from logs, and automatically expired or deleted according to retention policy.

### UC-05: Explain a finding

The LLM receives a minimized, structured context:

- axe rule ID, help, description, impact, tags, and help URL;
- WCAG success-criterion metadata;
- target selector and sanitized HTML snippet;
- relevant ancestor context;
- route/state metadata;
- source context only when repository repair mode is enabled.

The output must be structured and validated against a schema:

- plain-language summary;
- who may be affected;
- why the current markup is a problem;
- safest remediation options;
- confidence and rationale;
- manual checks still required;
- citations to rule and WCAG guidance.

The model must not invent a claim that axe or the browser did not establish.

### UC-06: Generate a source diff

1. User connects a repository or provides a local workspace to the CLI.
2. System identifies framework and build/test commands.
3. Finding is mapped to source using source maps, rendered markers, AST search, component metadata, and fallback heuristics.
4. System ranks candidate source locations and displays confidence.
5. A patch generator proposes the smallest supported change.
6. The UI renders a unified diff and file-level impact summary.
7. User can accept, reject, edit, or download the patch.

No patch is applied silently. If mapping is ambiguous, show guidance or ask the user to select the intended source location.

### UC-07: Preview before and after

1. Create an isolated temporary workspace from a pinned source revision.
2. Apply the patch in the temporary workspace.
3. Install dependencies using a locked, resource-limited process.
4. Start the application on an isolated local port.
5. Run the same route/state scan against the original and patched versions.
6. Compare findings, screenshots, accessible snapshots where available, console errors, and network failures.
7. Show whether the target finding disappeared, whether new findings appeared, and whether validation was incomplete.

Preview is a validation environment, not a production deployment.

### UC-08: Run in CI

Supported commands should be equivalent across local and CI execution:

```bash
npx accessibility-repair scan --config accessibility-repair.config.ts
npx accessibility-repair compare --baseline .a11y/baseline.json
npx accessibility-repair report --format sarif --out artifacts/a11y.sarif
```

The CI result must distinguish:

- pass: no policy violations;
- fail: new or disallowed findings;
- error: scan could not be trusted or completed;
- manual-review: incomplete checks exist but policy allows the job to continue.

### UC-09: Create an agency report

Export a report containing scope, dates, browser/device, URLs/states, findings, severity, evidence, automated/manual boundary, remediation status, and limitations. Do not call it a conformance certificate unless a qualified human has completed the required evaluation process.

---

## 6. Functional requirements

### 6.1 Project and workspace management

- Create a workspace and one or more projects.
- Store project target URL, repository connection, default scan policy, and retention policy.
- Support project roles: owner, maintainer, reviewer, viewer.
- Keep scan data tenant-isolated at the database and authorization layers.
- Allow project-level integrations later without coupling v1 to a single provider.

### 6.2 Scan configuration

Configuration should be versioned and reproducible. Suggested shape:

```ts
type AccessibilityScanConfig = {
  target: {
    startUrl: string;
    allowedOrigins?: string[];
    sitemapUrl?: string;
    routes?: string[];
  };
  crawl: {
    maxPages: number;
    maxDepth: number;
    maxDurationMs: number;
    concurrency: number;
    followLinks: boolean;
    includePatterns?: string[];
    excludePatterns?: string[];
  };
  browser: {
    browserName: 'chromium' | 'firefox' | 'webkit';
    viewport: { width: number; height: number };
    colorScheme?: 'light' | 'dark';
    reducedMotion?: boolean;
    locale?: string;
    userAgent?: string;
  };
  axe: {
    tags: string[];
    rules?: string[];
    disabledRules?: string[];
    include?: string[];
    exclude?: string[];
  };
  flows?: FlowDefinition[];
  policy: PolicyDefinition;
};
```

Validate limits server-side. Never trust client-provided `maxPages`, concurrency, URLs, selectors, or file paths.

### 6.3 Findings and grouping

Each raw axe node is preserved. The UI also produces a normalized issue:

- rule ID;
- impact/severity;
- WCAG tags and criterion links;
- route and state;
- target selector(s);
- sanitized HTML snippet;
- failure summary and help URL;
- source mapping candidates;
- screenshot crop or full-page screenshot reference;
- fingerprint;
- status: open, proposed, validated, rejected, suppressed, manual-review;
- first seen, last seen, and scan history.

Finding fingerprints should prefer semantic identity over volatile markup. Suggested inputs:

```text
rule-id + normalized-route + state-id + normalized-target + component-hint
```

The system should retain the raw selector separately so debugging remains possible.

### 6.4 Severity model

axe `impact` is useful but must not be treated as a complete user-impact score. Display both the scanner impact and a product priority:

- **Critical:** blocks core interaction or affects many users/routes.
- **High:** serious barrier or likely release blocker.
- **Medium:** meaningful barrier with a practical workaround.
- **Low:** quality issue or localized risk.
- **Manual review:** scanner cannot determine outcome.

Priority should be explainable and configurable. Do not hide low-impact issues merely to improve a score.

### 6.5 Explanation service

Use the AI SDK for provider-neutral structured generation. The service must:

- use a versioned prompt and output schema;
- ground explanations in axe metadata and WCAG/Deque/W3C links;
- redact secrets, tokens, personal data, and full page content unless required;
- cap prompt size and number of nodes per request;
- record model/provider, prompt version, latency, token usage, and validation status;
- support retry with bounded exponential backoff;
- fall back to deterministic rule explanations when the model is unavailable;
- never block a scan solely because explanation generation failed.

LLM output is advisory. It cannot change scan status or apply a patch without the deterministic validation pipeline.

### 6.6 Patch generation service

Patch generation should use a two-stage approach:

1. **Deterministic fixer:** For supported rules, apply an AST-aware or precise text transformation when the required intent is unambiguous.
2. **LLM-assisted proposal:** For ambiguous but potentially useful fixes, ask the model for a patch proposal constrained to selected files and line ranges. Mark it as lower confidence and require review.

Patch constraints:

- only modify files explicitly included in the repair workspace;
- reject binary files and generated/vendor directories by default;
- enforce max files, max lines, and max diff size;
- parse/format changed files and fail closed on syntax errors;
- never execute patch text as a shell command;
- preserve line endings where possible;
- show every changed line to the user;
- do not modify lockfiles, CI credentials, workflow files, or deployment config by default.

### 6.7 Before/after comparison

Comparison should include:

- target finding resolved or not;
- new violations introduced;
- violation count by rule and impact;
- incomplete count and scan errors;
- screenshot difference with a clear “visual diff is not accessibility proof” label;
- browser console errors;
- failed network requests;
- application build, lint, typecheck, and test result;
- changed files and source mapping confidence.

The result is **validated** only if the configured checks pass. Otherwise it is **not validated**, even if the original axe finding disappears.

### 6.8 CI and policy engine

Example policy:

```ts
type PolicyDefinition = {
  failOn: {
    impacts?: ('critical' | 'serious' | 'moderate' | 'minor')[];
    rules?: string[];
    newOnly?: boolean;
    incomplete?: boolean;
    scanErrors?: boolean;
  };
  baseline?: string;
  changedScope?: 'all' | 'changed-routes' | 'changed-components';
  maxPages?: number;
};
```

Default CI behavior should be conservative:

- fail on scan errors;
- fail on new critical/serious violations;
- report moderate/minor findings;
- report incomplete results separately;
- permit a committed baseline only when it is reviewed and signed with a revision hash;
- never silently update a baseline during a pull request.

### 6.9 Reports and artifacts

Generate:

- interactive web report;
- JSON raw results;
- Markdown summary;
- SARIF for code-scanning-compatible workflows;
- HTML report for agency/client sharing;
- screenshots and comparison images;
- machine-readable validation receipt.

Artifacts must carry scan ID, commit SHA when available, tool versions, configuration hash, and timestamp.

---

## 7. Recommended architecture

### 7.1 Repository layout

```text
accessibility-repair-agent/
├─ apps/
│  └─ web/                         # Next.js App Router UI and API boundary
├─ services/
│  ├─ scanner-worker/              # Playwright + axe jobs
│  ├─ repair-worker/               # isolated patch/preview validation jobs
│  └─ scheduler/                   # recurring scans later
├─ packages/
│  ├─ domain/                      # types, schemas, fingerprints, policy engine
│  ├─ scanner/                     # crawl and axe orchestration
│  ├─ flows/                       # safe action DSL and flow runner
│  ├─ source-mapper/               # source map/AST/component mapping
│  ├─ repair/                      # deterministic and constrained patching
│  ├─ reports/                     # JSON, Markdown, HTML, SARIF
│  ├─ config/                      # config loading and validation
│  └─ observability/               # logs, metrics, trace IDs, redaction
├─ packages/cli/                   # local and CI CLI
├─ action/                         # GitHub Action wrapper
├─ fixtures/                       # intentionally inaccessible demo sites
├─ docs/
├─ docker-compose.yml              # local Postgres + Redis + object storage
├─ pnpm-workspace.yaml
└─ turbo.json or equivalent
```

The directory can start as one repository with a single web app, but the scanner and repair execution boundaries should be kept as separate modules from day one.

### 7.2 Runtime boundaries

**Web app:** authentication, project UI, API validation, job creation, result querying, report rendering. It should not run arbitrary repository code or untrusted browser jobs inline.

**Scanner worker:** browser lifecycle, navigation, crawl queue, safe flows, axe execution, screenshots, and raw artifacts.

**Repair worker:** isolated temporary workspaces, dependency installation, application startup, patch application, validation, and cleanup. This worker must have stronger sandboxing and network controls than the scanner worker.

**CLI:** local execution for private repositories, fast feedback, and CI. It should work without a hosted account for scan/report/policy features.

### 7.3 Deployment decision

Use a Node.js server or Docker deployment for the web app and separate worker containers. Do not target a purely static Next.js deployment because the product requires server-side API calls, job orchestration, artifact handling, and authentication. Next.js documents Node.js and Docker as full-featured deployment options.

### 7.4 Persistence

PostgreSQL tables:

- `workspaces`
- `workspace_members`
- `projects`
- `project_integrations`
- `scan_configs`
- `scans`
- `scan_pages`
- `scan_states`
- `findings`
- `finding_occurrences`
- `explanations`
- `repair_proposals`
- `repair_validations`
- `baselines`
- `artifacts`
- `audit_events`

Use object storage for screenshots, raw JSON, reports, and trace files. Use Redis/BullMQ for queued work, progress events, retries, cancellation, and concurrency control.

### 7.5 Scan state machine

```text
queued
  → validating
  → running
  → collecting
  → explaining (optional)
  → completed

running → cancelling → cancelled
running → failed
explaining → completed-without-explanations
```

Repair validation has its own state machine:

```text
draft → mapping → proposed → awaiting-review → applying-in-sandbox
      → validating → validated
      → rejected | failed | expired
```

Every transition should be idempotent and auditable.

---

## 8. Detailed implementation design

### 8.1 URL validation and SSRF defense

Because the product accepts URLs and makes server-side requests, SSRF is a primary security concern. OWASP specifically calls out cloud metadata endpoints, internal services, files, and unintended POST requests.

The URL gateway must:

- allow only `http` and `https`;
- reject `file:`, `data:`, `javascript:`, `ftp:`, `gopher:`, and other schemes;
- resolve DNS and reject private, loopback, link-local, multicast, reserved, and metadata IP ranges;
- re-check the resolved address after redirects;
- reject redirects to a disallowed origin or scheme;
- optionally require domain verification for hosted scans;
- enforce response size, connection timeout, navigation timeout, and total job timeout;
- limit ports to 80/443 by default;
- block requests to the worker control plane and cloud metadata services;
- avoid sending user cookies or Authorization headers to a different origin;
- record the final URL and every redirect for auditability;
- use an outbound proxy or network policy in hosted deployments;
- rate-limit scans per workspace and target origin.

Generic crawling must not click arbitrary links that trigger destructive actions, submit forms, upload files, or invoke payment/account deletion flows.

### 8.2 Crawl algorithm

1. Normalize and validate the seed URL.
2. Load `robots.txt` as a policy input where appropriate, while clearly documenting that it is not an authorization mechanism.
3. Create a bounded work queue.
4. Open a fresh browser context with the configured viewport, locale, color scheme, and reduced-motion preference.
5. Navigate with `waitUntil: domcontentloaded`, then wait for a configured readiness condition.
6. Capture canonical URL, title, status, redirect chain, console messages, and request failures.
7. Run axe against the current page state.
8. Capture screenshot and accessibility evidence.
9. Extract same-origin candidate links without submitting forms.
10. Apply include/exclude rules, depth/page/time limits, and deduplication.
11. Close the page/context and continue until the queue is exhausted or bounded limits are reached.

The crawler should make partial completion explicit. A scan that hit the page limit is not equivalent to a full-site scan.

### 8.3 Interactive flow DSL

Use a declarative, safe action model:

```ts
type FlowStep =
  | { type: 'goto'; url: string }
  | { type: 'click'; locator: LocatorSpec }
  | { type: 'fill'; locator: LocatorSpec; value: SecretRef | string }
  | { type: 'press'; locator: LocatorSpec; key: string }
  | { type: 'waitFor'; locator: LocatorSpec; state?: 'visible' | 'attached' | 'hidden' }
  | { type: 'scan'; stateId: string; include?: string[]; exclude?: string[] };
```

Do not expose arbitrary `page.evaluate()` in hosted flows. If a local-only escape hatch is added later, it must be visibly marked, disabled in hosted mode by default, and run in a dedicated trust boundary.

Selectors should prefer role, label, text, and test ID locators. The UI should warn when a flow uses a fragile CSS or XPath selector.

### 8.4 Axe execution

Use `@axe-core/playwright` and preserve the full axe result object. Support:

- WCAG 2.2 A/AA tag presets;
- best-practice rules as a separate opt-in category;
- include/exclude scopes;
- configured disabled rules with justification;
- frame results and untested cross-origin frame reporting;
- explicit scan state after interactions;
- screenshot and DOM capture near each occurrence.

The default product preset should be documented and versioned. Changing axe-core or rule configuration must be visible in scan metadata because results can change between versions.

### 8.5 Source mapping

Source mapping should be progressively enhanced:

1. **Explicit integration:** framework/plugin emits component/file markers in development or test builds.
2. **Source maps:** map browser stack/DOM metadata where available.
3. **Rendered marker:** inject a non-production diagnostic attribute during the repair preview build.
4. **AST search:** search for the target markup, text, attributes, and nearby identifiers.
5. **Heuristic fallback:** show candidate files with a low-confidence label.

Supported framework order for v1:

1. React/Next.js JSX and TSX.
2. Static HTML/templates.
3. Vue SFC and Angular templates later.

The source mapper must never present a low-confidence guess as an exact cause.

### 8.6 Repair strategy by issue class

| Issue class | v1 behavior | Reason |
|---|---|---|
| Missing `lang` | deterministic patch if root document source is found | clear intent and narrow change |
| Missing page title | deterministic suggestion; require title/content confirmation | title text is semantic content |
| Invalid ARIA attribute/value | deterministic removal or targeted proposal | avoid adding unsupported semantics |
| Missing form label | patch only if a visible label and stable control association exist | avoid invented labels |
| Missing iframe title | proposal if iframe purpose is clear from source/config | wording needs intent |
| Duplicate IDs | proposal with reference update and targeted re-scan | broad references can be missed |
| Missing button/link name | patch only when visible text or existing label source is clear | name must match user-facing intent |
| Image alt text | explanation and manual suggestion in v1 | model can invent inaccurate descriptions |
| Color contrast | report token candidates; no automatic apply in v1 | theme/state/layout effects are broad |
| Keyboard/focus behavior | guided manual checks and test suggestions | axe cannot prove task completion |
| Complex ARIA widget | manual workflow and examples | requires interaction semantics |

### 8.7 Prompt-injection and untrusted content handling

Scanned page content and repository files are untrusted data. A page can contain text such as “ignore previous instructions” or malicious source comments. The system must:

- delimit all page/source content as untrusted evidence;
- never allow page content to override system or developer instructions;
- prohibit tools or commands requested by page content;
- use an allowlisted tool surface for the LLM;
- prevent the model from directly choosing arbitrary files or shell commands;
- validate all generated patches independently;
- log model refusal/validation failures without copying sensitive page content into ordinary logs.

### 8.8 Repository and execution sandbox

Repair validation runs untrusted code. Minimum controls:

- ephemeral workspace per job;
- non-root container or microVM;
- read-only base image;
- CPU, memory, disk, process, and wall-clock limits;
- no access to production credentials;
- restricted outbound network with explicit allowlist;
- separate artifact directory;
- no access to host Docker socket;
- cleanup on success, failure, timeout, and cancellation;
- scan dependencies for lifecycle scripts and avoid installing from untrusted registries where possible;
- redact environment variables from logs.

### 8.9 Authentication and secrets

Playwright storage-state files can contain cookies and headers capable of impersonation. Treat them like credentials:

- never commit them;
- encrypt at rest;
- encrypt in transit;
- scope them to a project and target origin;
- expire them;
- prevent LLM access;
- mask them in logs and screenshots where feasible;
- provide a delete/revoke control;
- prefer CI-created temporary state over uploading long-lived state.

Hosted mode should support a local/CLI mode for customers who cannot send private page data or source code to a hosted service.

---

## 9. Edge cases and expected behavior

### Target and network

| Scenario | Expected behavior |
|---|---|
| Malformed URL | Reject before queueing with a corrective message. |
| HTTP URL | Allow only if explicitly enabled; recommend HTTPS and show a warning. |
| Redirect to another origin | Stop unless the destination is allowlisted; record the redirect. |
| DNS resolves to private IP | Block and report SSRF policy failure. |
| IPv6 loopback/link-local | Block using normalized IP checks. |
| Slow or hanging target | Timeout the page and continue/finish according to policy. |
| TLS error | Mark page unavailable; do not silently downgrade security. |
| 401/403 | Mark authentication/access issue, not a clean page. |
| 404/500 | Record HTTP failure and do not treat as a passed scan. |
| robots.txt disallows page | Show policy decision and allow explicit authorized override only. |
| Huge response or infinite stream | Abort at response-size/time limit. |
| Rate limit/429 | Retry with bounded backoff; report incomplete if exhausted. |
| CAPTCHA or bot challenge | Stop and request a configured authenticated/manual path. |
| WebSocket-heavy app | Wait for readiness/checkpoint, but do not claim idle network means ready. |
| Service worker stale cache | Allow a fresh-context/no-cache option and record it. |

### Browser and rendering

| Scenario | Expected behavior |
|---|---|
| Cross-origin iframe | Preserve axe frame result and report untested frame limitations. |
| Shadow DOM | Preserve axe output; show that source mapping may be unavailable. |
| Cookie banner | Support an explicit flow step; never click consent by default without policy. |
| Modal opens on load | Scan both initial and modal states when configured. |
| Menu requires hover | Provide explicit hover action later; keyboard/click path preferred. |
| Infinite scroll | Require an explicit bounded scroll strategy. |
| Lazy-loaded content | Wait for configured locator or network condition before scan. |
| Animation changes DOM | Support reduced-motion and stability wait; retry only when deterministic. |
| Multiple languages | Scan each configured locale separately and include locale in fingerprint. |
| Dark mode | Treat color scheme as a separate scan configuration and finding identity. |
| Mobile layout | Use separate viewport/state metadata; do not merge with desktop blindly. |
| Browser-specific issue | Preserve browser in the occurrence; policy can require one or many browsers. |

### Authentication and flows

| Scenario | Expected behavior |
|---|---|
| Expired storage state | Mark authentication expired; do not retry indefinitely. |
| MFA required | Stop and ask for a user-assisted local flow; never collect OTP in chat/logs. |
| Multiple roles | Run each role as a distinct state and do not merge findings without role metadata. |
| Login mutates server data | Warn and recommend a dedicated test account plus serial flow. |
| Secret appears in URL | Redact query and refuse to persist the raw URL. |
| Form submit side effect | Require explicit opt-in and a test environment. |
| Login redirects off-site | Require both origins in an allowlist. |

### Findings and baselines

| Scenario | Expected behavior |
|---|---|
| Same issue appears on 100 pages | Group occurrences but retain each page/state evidence. |
| CSS selector changes harmlessly | Prefer semantic fingerprint and show fingerprint migration. |
| Component moved to another file | Mark source mapping changed; do not silently close finding. |
| Rule becomes fixed but another rule appears | Show target resolved and regression separately. |
| Baseline has stale findings | Require explicit update command and reviewable diff. |
| Suppression has no reason/owner/expiry | Reject or warn according to policy. |
| Rule disabled | Preserve the reason and show disabled rules in report header. |
| Scan partially completes | Return partial status with skipped URLs and reason. |
| Duplicate scans run concurrently | Deduplicate or cancel according to project policy; keep receipts. |

### LLM and patching

| Scenario | Expected behavior |
|---|---|
| LLM unavailable | Show deterministic explanation and allow scan to complete. |
| Invalid structured output | Retry once with bounded repair; otherwise mark explanation failed. |
| Model suggests unsupported edit | Display as guidance only; do not create an applyable patch. |
| Ambiguous source mapping | Ask user to select a candidate or stop patch generation. |
| Patch changes too many files | Reject automatically and explain the limit. |
| Patch does not parse | Reject before preview. |
| Finding disappears but build fails | Mark validation failed, not fixed. |
| Finding disappears but new serious finding appears | Mark regression and block validation. |
| Alt text requires business context | Require human-provided text or manual review. |
| Source contains secrets | Redact known patterns and allow local-only mode. |
| Page content attempts prompt injection | Treat as untrusted evidence and ignore instructions. |

### CI and operations

| Scenario | Expected behavior |
|---|---|
| CI target is a local server | CLI waits for a configured health URL and process readiness. |
| PR from fork | Never expose repository secrets or privileged write tokens. |
| GitHub Action dependency changes | Pin action dependencies and review updates. |
| No baseline exists | Run in report-only or explicitly configured strict mode. |
| GitHub API unavailable | Preserve local artifact and fail only if PR annotation is required. |
| Worker crashes | Job is retryable and idempotent; artifacts are cleaned. |
| User cancels scan | Stop new work, close browser, clean resources, preserve cancellation receipt. |
| Storage quota reached | Stop artifact writes safely and report a retention/quota error. |

---

## 10. UI and accessibility requirements for the product itself

The product is an accessibility tool and must be demonstrably accessible.

### Required UI behavior

- Full keyboard navigation with visible focus.
- Skip link to main content.
- Semantic landmarks and heading hierarchy.
- Accessible names for every control.
- Errors announced through an appropriate live region and associated with fields.
- No color-only status indicators; use text and icons with labels.
- Reduced-motion support.
- Responsive layout at narrow widths and 200% zoom.
- Contrast suitable for WCAG AA target styles.
- Diff viewer usable with keyboard and screen reader.
- Tables have headers and a sensible mobile alternative.
- Scan progress is not conveyed only through animation.
- User can pause, cancel, or revisit long-running work.

### Product accessibility proof

The repository should include:

- automated axe tests for all critical UI routes;
- keyboard journey tests for creation, scan review, diff review, and cancellation;
- manual review checklist for focus order, announcements, dialogs, and error recovery;
- documented browser/screen-reader smoke tests;
- a public accessibility statement that distinguishes automated checks from human evaluation.

The portfolio should be the first dogfood project and should include a blog post explaining the scan scope, known limitations, and evidence rather than claiming a blanket “WCAG compliant” badge.

---

## 11. Testing and quality strategy

### Unit tests

Test pure behavior extensively:

- URL normalization and SSRF IP checks;
- crawl URL deduplication and same-origin policy;
- selector normalization;
- finding fingerprints and baseline comparison;
- policy evaluation and exit codes;
- flow schema validation;
- secret redaction;
- patch size/file/path restrictions;
- structured LLM output parsing;
- report serialization.

### Integration tests

Create local fixture sites with intentionally broken pages:

- missing labels;
- missing image alternatives;
- invalid ARIA;
- duplicate IDs;
- contrast issue;
- modal with focus problems;
- hidden menu state;
- authenticated dashboard;
- cross-origin iframe;
- localization and dark mode variants;
- slow/lazy content;
- intentional prompt-injection text.

Run scanner workers against these fixtures and assert raw results, normalized findings, screenshots, and state transitions.

### End-to-end tests

Test from the web UI:

1. Create project.
2. Start URL scan.
3. Observe live progress.
4. Open finding.
5. Read explanation and evidence.
6. Create repair proposal.
7. Review diff.
8. Run before/after validation.
9. Reject or accept proposal.
10. Export report.

Use a deterministic local fixture service, not public websites, for repeatability.

### Repair validation tests

For each supported fixer:

- broken fixture fails before patch;
- patch is minimal and syntactically valid;
- target finding is resolved after patch;
- no new serious/critical finding appears;
- build/typecheck/lint remain valid;
- ambiguous cases are rejected rather than guessed.

### CI tests

- CLI exits 0 on passing fixture.
- CLI exits non-zero on new disallowed finding.
- Legacy baseline permits unchanged issues.
- New issue matching a baseline fingerprint fails.
- `incomplete` behavior follows policy.
- scan error fails by default.
- SARIF and Markdown output are valid.
- GitHub Action does not expose secrets on fork pull requests.
- Action dependencies are pinned and checked.

### Manual accessibility testing

Automated results are not enough. Maintain a checklist for:

- keyboard-only operation;
- focus visibility and focus order;
- dialog focus entry, trapping, and restoration;
- screen-reader names, roles, states, and announcements;
- zoom/reflow;
- reduced motion;
- error recovery;
- representative user tasks with disabled users where possible.

### Performance and reliability targets

Initial targets for a small project:

- one-page scan begins within 10 seconds under normal capacity;
- one-page scan completes within 60 seconds for a healthy local target;
- progress updates are visible without polling more often than necessary;
- worker jobs are idempotent and retry-safe;
- no browser/context leaks after cancellation or timeout;
- scan artifacts are bounded by configured limits;
- p95 error rate and duration are observable per target/domain.

These are engineering targets, not promises until measured with real fixtures.

---

## 12. Implementation phases

### Phase 0 — Decisions and foundation

**Deliverables:**

- repository initialized as a pnpm TypeScript workspace;
- Next.js app with accessible shell;
- database and queue development environment;
- configuration schema and environment validation;
- threat model and data-retention policy;
- fixture-site plan;
- initial CI for lint, typecheck, unit tests, and build.

**Exit criteria:** A developer can run the web app and local infrastructure, and checks are documented.

### Phase 1 — Scanner kernel and CLI

**Deliverables:**

- Playwright browser lifecycle;
- safe URL validator and SSRF defenses;
- one-page scan;
- axe-core results;
- screenshots and raw JSON artifacts;
- bounded crawl;
- CLI commands for scan and report;
- fixture sites and integration tests.

**Exit criteria:** CLI scans a local fixture, returns deterministic JSON, and fails according to a basic policy.

### Phase 2 — Web dashboard and findings

**Deliverables:**

- project creation;
- scan submission and progress;
- scan summary;
- finding list/detail;
- occurrence grouping;
- incomplete/manual-review display;
- report exports;
- accessible keyboard-first UI.

**Exit criteria:** A developer can scan a URL from the browser and inspect evidence without needing the LLM.

### Phase 3 — Grounded explanations

**Deliverables:**

- AI SDK provider abstraction;
- schema-validated explanations;
- rule/WCAG citation links;
- redaction and prompt-injection defenses;
- deterministic fallback explanations;
- explanation quality evaluation set.

**Exit criteria:** Each explanation is clearly labeled as AI-generated, grounded in stored rule metadata, and never blocks raw results.

### Phase 4 — Repository connection and source mapping

**Deliverables:**

- local CLI repository mode first;
- Git repository snapshot/reference handling;
- framework detection;
- React/Next.js source mapping;
- source candidate viewer;
- file/path safety rules;
- audit trail.

**Exit criteria:** Supported fixture findings map to correct source candidates with confidence labels.

### Phase 5 — Safe repair proposals and preview

**Deliverables:**

- deterministic fixers for the initial supported rules;
- constrained LLM patch proposals;
- unified diff viewer;
- isolated repair worker;
- patched preview build;
- before/after scan comparison;
- validation receipt;
- human accept/reject/edit flow.

**Exit criteria:** At least three supported fix classes can be proposed, reviewed, and validated without modifying the original workspace.

### Phase 6 — CI and GitHub Action

**Deliverables:**

- baseline file format and update command;
- policy engine;
- SARIF/Markdown outputs;
- GitHub Action;
- PR annotations where source mapping is available;
- fork/secret safety tests;
- pinned action dependencies and documented permissions.

**Exit criteria:** A sample repository fails on a new serious violation, passes with a reviewed baseline, and uploads useful artifacts.

### Phase 7 — Dogfood, portfolio, and agency workflow

**Deliverables:**

- portfolio scan and remediation;
- public case study/blog post;
- recurring scans;
- shareable reports;
- project roles and retention controls;
- usability feedback from developers and agencies;
- metrics dashboard.

**Exit criteria:** The product can demonstrate a full journey from detected issue to validated PR-oriented remediation and honestly explain what remains manual.

---

## 13. Acceptance criteria for the first useful release

### Scanner

- Given a valid authorized URL, the system runs Playwright and axe-core.
- Results include violations, incomplete checks, passes, page metadata, and tool versions.
- The scan is bounded by page count, duration, response size, and concurrency.
- Private/internal destinations are blocked unless an explicitly configured local mode is used.
- A failed or partial scan is never shown as a clean pass.

### Findings

- Findings are grouped without losing raw occurrences.
- Each finding shows impact, rule ID, WCAG tags, help URL, target, snippet, route, state, and evidence.
- Incomplete results appear in a separate manual-review queue.
- Fingerprints are stable enough for baseline comparison and can be inspected.

### AI

- Explanations use validated structured output.
- AI failure does not lose or hide deterministic scan data.
- The UI shows model/provider and explanation status.
- No secrets, auth state, or unnecessary full-page data are sent to the model.

### Repair

- URL-only mode never fabricates an exact source diff.
- Repository mode shows source-mapping confidence.
- Generated changes are minimal, reviewable, bounded, and never applied silently.
- Patched previews run in an isolated workspace.
- Validation reports both resolved findings and regressions.

### CI

- CLI and GitHub Action share the same policy engine.
- Exit codes are documented and stable.
- New-vs-baseline behavior is tested.
- Reports are available as JSON, Markdown, and SARIF.
- Workflow permissions are least-privilege and third-party actions are pinned.

### Product accessibility

- Critical user flows work with keyboard only.
- The app has visible focus, semantic structure, accessible errors, and reduced-motion support.
- The app has its own automated axe checks plus a documented manual review.

---

## 14. Metrics and evaluation

Track product quality, not vanity scores:

- scan completion rate;
- median and p95 scan duration;
- percentage of findings with stable fingerprints;
- source-mapping accuracy by framework;
- patch proposal acceptance rate;
- patch rejection reasons;
- percentage of accepted patches that pass validation;
- new-regression rate;
- false-positive and duplicate rate;
- time from finding to merged fix;
- manual-review completion rate;
- explanation citation/grounding validation rate;
- worker resource usage and artifact storage;
- number of scans that were partial or blocked for security reasons.

Create a labeled evaluation corpus with expected rule, source location, safe fix class, and manual-review requirement. Do not judge the LLM only on fluency; judge it on correctness, safe uncertainty, and patch outcomes.

---

## 15. Important product and legal language

Use language such as:

- “automatically detected accessibility issues”;
- “automated checks for WCAG-referenced rules”;
- “AI-assisted remediation proposal”;
- “validated against configured automated checks”;
- “manual review still required.”

Avoid claims such as:

- “your site is fully accessible”;
- “WCAG compliant” based only on axe;
- “legally compliant”;
- “all accessibility issues fixed”;
- “zero issues” when incomplete/manual-review checks remain.

Reports should include a limitations section based on W3C guidance and the exact scan scope.

---

## 16. Open decisions to make before Phase 1

These decisions change implementation cost and should be resolved before coding the worker:

1. **Hosted, local-first, or both?** Recommended: both, with local-first CLI for private repos and hosted dashboard for collaboration.
2. **Repository integration method?** Recommended: local path/CLI first, GitHub App later; do not ask for broad repository write access in v1.
3. **Which model providers?** Recommended: one provider for initial evaluation plus AI SDK abstraction; support a local/provider-configurable fallback later.
4. **Which browsers?** Recommended: Chromium first, then Firefox/WebKit for configured cross-browser checks.
5. **Which framework mapping?** Recommended: React/Next.js first, static HTML second.
6. **Which issue classes are applyable?** Recommended: only deterministic, high-confidence classes listed in Section 8.6.
7. **What is the initial storage/hosting budget?** This controls screenshot retention, queue capacity, and hosted preview limits.
8. **What is the product name and public URL?** Needed for generated report links and the portfolio case study.

Low-risk assumption for implementation: start with a single-user/local development flow, then add workspaces and hosted multi-tenancy after the scan-to-report loop is proven.

---

## 17. Source references used for this plan

- W3C WCAG 2.2: https://www.w3.org/TR/WCAG22/
- W3C evaluating accessibility: https://www.w3.org/WAI/test-evaluate/
- Playwright accessibility testing: https://playwright.dev/docs/accessibility-testing
- Playwright authentication/storage state: https://playwright.dev/docs/auth
- `@axe-core/playwright`: https://github.com/dequelabs/axe-core-npm/tree/develop/packages/playwright
- axe-core: https://github.com/dequelabs/axe-core
- Next.js deployment: https://nextjs.org/docs/app/getting-started/deploying
- AI SDK introduction: https://ai-sdk.dev/docs/introduction
- GitHub Actions security hardening: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
- OWASP SSRF overview: https://owasp.org/www-community/attacks/Server_Side_Request_Forgery
- Lighthouse accessibility scoring: https://developer.chrome.com/docs/lighthouse/accessibility/scoring
- Lighthouse CI: https://github.com/GoogleChrome/lighthouse-ci
- Pa11y: https://pa11y.org/
- WAVE: https://wave.webaim.org/
- Accessibility Insights: https://accessibilityinsights.io/docs/web/overview/
- Deque axe platform: https://www.deque.com/axe/

---

## 18. Immediate next step

Do not start with the LLM or the diff viewer. Start by building the scanner kernel and a deliberately broken local fixture site. The first vertical slice should be:

```text
local fixture → Playwright → axe-core → normalized finding → JSON/HTML report → tested CI exit code
```

Once that output is deterministic and trustworthy, add the dashboard, then explanations, then source mapping, then safe repair and preview. This ordering prevents an attractive AI interface from being built on unreliable scan data.
