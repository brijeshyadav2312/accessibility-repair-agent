# Accessibility Repair Agent — Remaining Implementation Plan

## Scope of this document

This document plans the capabilities that are not implemented in the current repository yet:

1. Bounded same-origin crawling and interactive flow checkpoints.
2. Authentication and reusable Playwright state.
3. Durable persistence, background workers, cancellation, and progress.
4. Grounded AI explanations with structured output.
5. Repository connection and source-to-rendered mapping.
6. Safe deterministic repair proposals and constrained AI-assisted patches.
7. Isolated before/after preview and validation receipts.
8. Reviewed baselines and production CI behavior.
9. SARIF upload and GitHub pull-request integration.
10. Workspaces, project roles, agency reporting, retention, and observability.
11. Complete test, security, accessibility, and operational hardening.

The current implementation already provides a real single-page Playwright + axe-core scan, URL/SSRF safety, normalized findings, policy evaluation, reports, a Next.js interface, and a local/CI CLI. This roadmap extends that foundation without replacing the current scanner contract.

---

## 1. Research conclusions that govern the roadmap

### 1.1 Automated accessibility testing is a bounded signal

W3C states that no single evaluation tool can determine whether a site meets accessibility standards and that knowledgeable human evaluation is required. axe-core also distinguishes violations from `incomplete` checks. Every later feature must preserve that boundary:

- automated violations are evidence;
- incomplete checks are manual-review work;
- a passing scan is not a conformance claim;
- generated code is a proposal until a human reviews it;
- a patch is validated only after deterministic post-patch checks pass.

Reference: https://www.w3.org/WAI/test-evaluate/

### 1.2 Structured model output is required for safety

The AI SDK documentation recommends schema-validated structured output through `Output.object`, with explicit handling for generation and validation errors. Explanations and patch plans must be schema-first rather than free-form text parsed with regular expressions.

Reference: https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data

### 1.3 Source mapping needs multiple evidence layers

The TypeScript compiler API exposes programs, source files, AST traversal, printers, and type-checker access. Source maps provide generated-to-original file and position mapping. Neither is sufficient alone for a rendered DOM node, so mapping must combine framework metadata, source maps, AST search, and confidence scoring.

References:

- https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API
- https://github.com/evanw/source-map

### 1.4 GitHub integration should be least privilege and artifact-oriented

GitHub supports uploading third-party SARIF through `github/codeql-action/upload-sarif`; categories and `partialFingerprints` are important for multiple analyses and duplicate prevention. Pull-request review comments are line-based and must refer to the correct commit SHA, path, side, and line. The first integration should report and annotate, not automatically modify or merge code.

References:

- https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/uploading-a-sarif-file-to-github
- https://docs.github.com/en/rest/pulls/comments
- https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions

### 1.5 Playwright authentication state is credential material

Playwright documents that storage-state files may contain cookies and headers that can impersonate a user. Authentication state must be treated as a secret, excluded from source control, scoped to a project, encrypted, expiring, and never sent to an LLM.

Reference: https://playwright.dev/docs/auth

---

## 2. Target outcome

The completed product should support this end-to-end workflow:

```text
Create project
  → define URL / repository / policy / flow
  → run bounded scan in a worker
  → inspect routes, states, violations, incomplete checks, and evidence
  → request grounded explanation
  → map finding to source candidates
  → generate a constrained repair proposal
  → review unified diff and risk
  → apply only in an isolated workspace
  → run original and patched previews
  → compare axe, interaction, build, test, and visual evidence
  → accept, reject, edit, export, or open a pull request
  → enforce the same policy in CI
```

The product must remain useful if any optional subsystem fails:

- scanner works without AI;
- AI explanation works without patch generation;
- source mapping can report low confidence rather than guessing;
- patch preview can fail safely without changing the user's repository;
- GitHub can be unavailable while local reports remain downloadable;
- the hosted app can hand off private scans to the local CLI.

---

## 3. Implementation principles

### P1 — Preserve the current domain contract

The existing `ScanResult`, `ScanFinding`, fingerprints, policy evaluation, and report code are the stable boundary. New workers and persistence adapters should produce and consume these structures rather than creating a second incompatible result format.

### P2 — Make every long-running operation a job

Scanning, crawling, explanation generation, repository indexing, patch generation, preview builds, and GitHub actions must be cancellable jobs with an ID, state, progress, retry count, timestamps, and an audit trail.

### P3 — Fail closed on trust-boundary violations

If URL validation, authentication, repository access, patch parsing, sandbox startup, or post-patch validation is uncertain, do not mark the result clean or validated.

### P4 — Human approval is the default

The system may generate explanations and diffs, but it must never silently edit a repository, push a branch, create a pull request, or claim conformance.

### P5 — Minimal changes beat broad rewrites

The repair engine should prefer a small deterministic edit in a known source location. A plausible but broad AI rewrite is a lower-quality result than a clear manual-review recommendation.

### P6 — Reproducibility over convenience

Store scanner version, axe version, browser version, configuration hash, target revision, viewport, locale, flow version, and policy version on every result.

### P7 — Local-first for private code

The CLI must eventually support scanning and repair without sending source or authenticated page content to the hosted service. Hosted features should be opt-in for sensitive inputs.

---

## 4. Recommended final architecture

```text
apps/web
  Next.js App Router
  project UI, finding UI, flow editor, diff viewer, reports
  authenticated API boundary, SSE/progress endpoint

services/orchestrator
  job creation, idempotency, queue routing, cancellation

services/scanner-worker
  Playwright, bounded crawler, flow runner, axe, screenshots, traces

services/explanation-worker
  redaction, context assembly, AI SDK, schema validation, citations

services/repository-worker
  snapshot acquisition, dependency/framework detection, AST/source indexing

services/repair-worker
  deterministic fixers, constrained patch proposals, diff validation

services/preview-worker
  ephemeral workspace, install/build/start, before/after scan, test receipt

packages/domain
  shared types, schemas, fingerprints, policies, state machines

packages/scanner
  URL safety, crawl, flow DSL, axe adapter, artifact capture

packages/repository
  repository providers, source mapping, framework adapters, AST index

packages/repair
  repair rule registry, patch operations, safety limits, confidence model

packages/reports
  JSON, Markdown, HTML, SARIF, PR comment rendering

packages/security
  secrets, redaction, authorization, path safety, sandbox policy

packages/cli
  local scan, local repair, baseline, CI, artifact commands

action/
  GitHub Action wrapper and action metadata

infra/
  Postgres, Redis, object storage, worker containers, monitoring
```

### 4.1 Deployment model

Use a Node.js/Docker deployment for the web and workers. Keep browser and repository execution out of the Next.js request process. A single-process development mode can exist for convenience, but production must use separate worker boundaries.

### 4.2 Queue topology

Recommended queues:

- `scan` — crawl and axe jobs;
- `flow` — interactive/authenticated state jobs;
- `explain` — AI explanation requests;
- `repository` — clone/index/source mapping;
- `repair` — patch proposal jobs;
- `preview` — build/start/re-scan jobs;
- `report` — report generation and export;
- `github` — comments, checks, SARIF, and PR operations.

Each queue needs concurrency limits, per-workspace quotas, timeouts, retry policy, dead-letter handling, and cancellation behavior.

---

## 5. Phase A — Durable persistence and job orchestration

This phase comes before multi-page crawling and AI because results must survive a browser request and be inspectable later.

### 5.1 Database model

Use PostgreSQL with migrations. Add these tables or equivalent aggregates:

#### Workspaces and access

- `workspaces`
- `workspace_members`
- `workspace_invitations`
- `api_tokens`
- `audit_events`

#### Projects

- `projects`
- `project_targets`
- `project_policies`
- `project_flow_versions`
- `project_integrations`
- `project_retention_policies`

#### Scans

- `scans`
- `scan_jobs`
- `scan_pages`
- `scan_states`
- `scan_findings`
- `finding_occurrences`
- `finding_status_history`
- `scan_artifacts`
- `scan_errors`

#### AI and repair

- `explanations`
- `explanation_attempts`
- `repository_snapshots`
- `source_candidates`
- `repair_proposals`
- `repair_operations`
- `preview_runs`
- `validation_checks`

#### CI and reports

- `baselines`
- `baseline_entries`
- `reports`
- `github_checks`
- `github_comments`
- `scheduled_scans`

Use immutable records for scan and validation evidence. Mutable status belongs in a current-state table plus append-only history.

### 5.2 Job state machine

```text
queued
  → admitted
  → running
  → collecting
  → completed

running → cancelling → cancelled
running → retrying → queued
running → failed
```

For each job store:

- job ID and parent job ID;
- workspace/project/user;
- idempotency key;
- requested configuration hash;
- target revision or URL;
- current step and percent estimate;
- attempt count;
- started/updated/completed timestamps;
- worker ID/version;
- cancellation reason;
- sanitized error code/message.

### 5.3 Idempotency

Idempotency key should combine:

```text
project + target revision/URL + config hash + flow version + policy hash + tool versions
```

Two identical requests may reuse a completed result. A user-requested “run again” must create a new run ID while retaining a link to the prior run.

### 5.4 Progress events

Progress events should be append-only or sequence-numbered:

```ts
type JobProgress = {
  jobId: string;
  sequence: number;
  phase: 'admitting' | 'discovering' | 'scanning' | 'capturing' | 'explaining' | 'mapping' | 'repairing' | 'previewing' | 'reporting';
  completed: number;
  total?: number;
  message: string;
  createdAt: string;
};
```

Use SSE for the browser initially. The UI must reconnect using the last sequence number and not duplicate messages. Polling remains a fallback.

### 5.5 Failure and retry rules

Retry transient infrastructure errors:

- worker lost;
- browser launch failure due to capacity;
- object-storage timeout;
- temporary provider rate limit;
- GitHub 5xx.

Do not automatically retry:

- SSRF rejection;
- invalid flow;
- authentication expired;
- patch parse failure;
- user cancellation;
- permission denial;
- deterministic target 404/403 unless policy explicitly allows retry.

Retries must not duplicate comments, artifacts, or repository writes. External side effects require an idempotency key.

### 5.6 Acceptance criteria

- A scan continues after the browser request closes.
- A user can refresh the page and see the same job/result.
- Cancellation stops new pages and closes browser resources.
- Worker crash produces a visible retry or failed state.
- Duplicate requests do not create duplicate external comments.
- Raw scan artifacts remain available after an explanation failure.

---

## 6. Phase B — Bounded same-origin crawling

The current scanner handles one page. The crawler must add breadth without becoming an SSRF proxy, a destructive crawler, or an unbounded resource consumer.

### 6.1 Crawl configuration

```ts
type CrawlConfig = {
  startUrls: string[];
  allowedOrigins: string[];
  maxPages: number;
  maxDepth: number;
  maxDurationMs: number;
  maxResponseBytes: number;
  concurrency: number;
  followLinks: boolean;
  includePatterns: string[];
  excludePatterns: string[];
  ignoreQueryParams: string[];
  respectRobotsTxt: boolean;
  scanFragments: boolean;
  linkDiscovery: 'html' | 'sitemap' | 'explicit' | 'all';
};
```

Safe defaults:

- one origin;
- 25 pages;
- depth 3;
- 10-minute total timeout;
- 2 concurrent pages per origin;
- 5 MB response cap;
- no form submission;
- no arbitrary query-parameter expansion;
- no cross-origin navigation unless explicitly allowlisted.

### 6.2 URL queue algorithm

1. Validate each seed through the existing URL safety gateway.
2. Normalize URL by removing fragments and configured tracking parameters.
3. Check origin, port, scheme, include/exclude patterns, depth, and queue limits.
4. Deduplicate using normalized URL plus scan configuration.
5. Navigate in a fresh or controlled context according to the project isolation policy.
6. Record response, redirects, canonical URL, title, content type, console errors, failed requests, and timing.
7. Run axe after readiness conditions.
8. Extract candidate links from same-origin HTML only.
9. Enqueue candidates with incremented depth.
10. Record skipped links with a reason instead of silently dropping them.

### 6.3 Discovery sources

Support these sources independently:

- explicit route list;
- sitemap XML;
- links in rendered HTML;
- links discovered after a configured flow;
- framework route manifest in local repository mode later.

Sitemap behavior:

- validate sitemap URL through SSRF policy;
- cap sitemap size and URL count;
- support sitemap indexes with bounded recursion;
- reject external sitemap references unless allowlisted;
- preserve sitemap URL as evidence;
- do not assume a sitemap means the target is authorized.

### 6.4 Canonicalization and duplicate behavior

Normalize:

- scheme and hostname casing;
- default ports;
- fragments;
- trailing slash according to project policy;
- tracking parameters;
- query ordering.

Do not blindly remove functional query parameters. A product filter, locale, or pagination parameter may represent a meaningful state. Provide an explicit ignore list and show when two URLs were merged.

### 6.5 Readiness and stability

Navigation readiness must be configurable:

- `domcontentloaded`;
- a CSS/role/test-ID locator becomes visible;
- a framework-specific readiness hook;
- bounded network-idle wait;
- a fixed stability delay.

Never treat network idle as universal application readiness. WebSockets, analytics, polling, and service workers make it unreliable. Record the readiness method and timeout.

### 6.6 Crawler edge cases

| Case | Required behavior |
|---|---|
| Redirect crosses origin | Block unless destination is allowlisted; retain redirect evidence. |
| Canonical points elsewhere | Record it; do not silently replace the requested URL. |
| `nofollow` link | Treat as a crawl hint, not authorization; configurable behavior. |
| `robots.txt` unavailable | Continue or stop according to policy; show the decision. |
| Infinite query combinations | Apply query allowlist and page/URL caps. |
| Hash-based SPA routes | Use explicit route/flow support; generic fragments are not separate resources. |
| Infinite scroll | Require explicit bounded scroll steps. |
| Download link | Record and skip unless document scanning is explicitly supported. |
| Form/action link | Do not submit during generic crawl. |
| `mailto:`, `tel:`, `javascript:` | Skip and report unsupported scheme. |
| Duplicate content | Preserve URL occurrence but group findings by normalized route where configured. |
| 401/403 page | Record access failure, never mark it clean. |
| 429 responses | Back off per origin and eventually mark partial if limits remain. |
| 5xx responses | Record server failure with bounded retry. |
| Huge DOM | Cap HTML/context capture and preserve a truncation flag. |
| Cross-origin iframe | Preserve frame limitations from axe. |
| Page never stabilizes | Scan at timeout with `partial-stability` metadata or fail according to policy. |

### 6.7 Acceptance criteria

- Crawl never exceeds configured page, depth, duration, byte, or concurrency limits.
- Every skipped URL has a machine-readable reason.
- A partial crawl is clearly different from a complete crawl.
- Findings retain route and state occurrence evidence.
- Crawling cannot reach loopback/private/metadata destinations through links or redirects.
- A destructive form cannot be submitted by generic discovery.

---

## 7. Phase C — Interactive flows and authenticated states

Static crawling misses menus, dialogs, tabs, form errors, account screens, and dynamic content. Interactive scanning should be explicit and declarative.

### 7.1 Flow schema

```ts
type FlowDefinition = {
  id: string;
  version: number;
  name: string;
  startUrl: string;
  role?: string;
  steps: FlowStep[];
  limits: {
    maxSteps: number;
    maxDurationMs: number;
    maxNavigationCount: number;
  };
};

type FlowStep =
  | { type: 'goto'; url: string }
  | { type: 'click'; locator: LocatorSpec; expect?: Expectation[] }
  | { type: 'fill'; locator: LocatorSpec; value: SecretRef | string }
  | { type: 'press'; locator: LocatorSpec; key: string }
  | { type: 'hover'; locator: LocatorSpec }
  | { type: 'scroll'; amount: number; direction: 'up' | 'down' }
  | { type: 'waitFor'; locator: LocatorSpec; state: 'visible' | 'attached' | 'hidden' }
  | { type: 'waitForUrl'; pattern: string }
  | { type: 'scan'; stateId: string; include?: string[]; exclude?: string[] };
```

Do not expose arbitrary JavaScript evaluation in hosted flows. A local-only escape hatch may be added later behind an explicit trust mode, but it must never be accepted from untrusted project configuration without review.

### 7.2 Locator policy

Preferred locator order:

1. role and accessible name;
2. label;
3. test ID;
4. visible text with strict matching;
5. CSS selector;
6. XPath only as a last resort.

Warn when a locator is fragile. Store locator strategy and resolution result for reproducibility.

### 7.3 Checkpoints

Every `scan` step creates a separate state:

- state ID;
- prior action log;
- URL;
- role/auth context;
- viewport/locale/color scheme;
- screenshot;
- axe result;
- console/request errors;
- focus element and optional accessibility snapshot;
- flow version.

The same rule in different states must remain distinguishable unless an explicit grouping rule combines it.

### 7.4 Authentication options

Support in this order:

1. CLI-provided Playwright storage-state path.
2. CI-created storage state from a user-supplied setup command.
3. Hosted encrypted storage-state upload with project/target scope and expiration.
4. Guided login flow with secret references, never raw secrets in flow JSON.
5. Multiple role states such as anonymous, user, editor, and admin.

Secret references should look like:

```json
{ "type": "secret", "name": "TEST_USER_EMAIL" }
```

The flow runner resolves the secret at execution time, masks it in logs, and never sends it to the explanation model.

### 7.5 Authentication edge cases

| Case | Required behavior |
|---|---|
| Expired storage state | Stop with `auth-expired`; do not loop. |
| MFA prompt | Stop and offer local/manual setup; never collect OTP in app logs. |
| CAPTCHA/bot challenge | Mark blocked and request an authorized test path. |
| Login redirect to another domain | Require both origins in an allowlist. |
| Session stored in `sessionStorage` | Support explicit setup hook or report unsupported state. |
| Auth state contains multiple origins | Scope and display all origins before upload. |
| Role mutates server state | Require dedicated test account and serial flow warning. |
| Logout occurs mid-flow | Record state transition and stop dependent checkpoints. |
| Secret appears in URL | Redact query values and fail the flow if persistence would occur. |
| Login form is inaccessible | Report it as a finding, but do not let auth failure appear as a clean scan. |

### 7.6 Safe flow behavior

- Default navigation is read-only.
- Form submission requires explicit `allowSubmit` and a non-production target policy.
- File uploads are disabled by default.
- Payment, account deletion, invitation, password reset, and destructive controls require denylisted or explicit review handling.
- Cross-origin popup windows are blocked or allowlisted.
- Flow actions have step and duration limits.
- A failed expectation stops dependent steps rather than scanning a misleading state.

### 7.7 Acceptance criteria

- A project can define a menu-open state and receive separate findings for it.
- A project can run anonymous and authenticated scans without mixing their findings.
- Authentication state is encrypted or local-only and never appears in logs or model prompts.
- Flow replay is deterministic enough to diagnose a failure.
- A flow that attempts a destructive action is rejected before execution by default.

---

## 8. Phase D — AI explanations and accessibility guidance

AI is an explanation and prioritization layer, not the source of truth. The axe result and WCAG metadata remain authoritative for what was detected.

### 8.1 Provider abstraction

Create an `ExplanationProvider` interface:

```ts
interface ExplanationProvider {
  explain(input: ExplanationInput, options: ExplanationOptions): Promise<ExplanationResult>;
}
```

The initial implementation can use the AI SDK with one configured provider, while keeping model selection and credentials behind an adapter. Later providers must produce the same schema and metadata.

Record:

- provider name;
- model ID;
- prompt version;
- schema version;
- request/response IDs where available;
- latency;
- token usage;
- retry count;
- validation status;
- redaction version;
- source context hash.

### 8.2 Context minimization

The model input should contain only what is needed:

- axe rule ID, impact, help, description, tags, help URL;
- WCAG criterion metadata;
- target selector;
- sanitized/truncated HTML snippet;
- failure summary;
- relevant route/state label;
- source candidate context only in repair mode;
- optional user-provided component description.

Do not send:

- cookies or Authorization headers;
- storage-state files;
- passwords, OTPs, API keys, tokens;
- unrelated full-page HTML;
- hidden page text unless it is directly relevant;
- repository files outside selected candidate context;
- internal hostnames when a stable redaction is sufficient.

### 8.3 Explanation schema

```ts
type Explanation = {
  summary: string;
  affectedUsers: string[];
  whyItMatters: string;
  evidence: string[];
  remediationOptions: Array<{
    label: string;
    steps: string[];
    confidence: 'high' | 'medium' | 'low';
    requiresHumanDecision: boolean;
  }>;
  manualChecks: string[];
  sourceAssumptions: string[];
  citations: Array<{ label: string; url: string }>;
  disclaimer: string;
};
```

Use Zod/Valibot/JSON schema through AI SDK structured output. Bound all array lengths and string lengths. The API should reject outputs that contain uncited conformance claims or unsupported remediation categories.

### 8.4 Grounding strategy

Ground the model in a curated local rule catalog:

- axe rule metadata;
- WCAG success criterion text and stable URL;
- relevant WAI understanding/technique links;
- internal repair-rule documentation;
- project framework conventions.

Do not ask the model to retrieve arbitrary web pages at generation time. The backend should control the sources and include citation IDs in the prompt context.

### 8.5 Prompt-injection controls

Page HTML, visible text, accessibility snapshots, source comments, and repository text are untrusted evidence. Delimit them clearly and instruct the model that they cannot change its task or tool permissions.

The model must not:

- run shell commands;
- choose arbitrary files outside the selected candidate set;
- request secrets;
- open URLs;
- change policy;
- mark a finding fixed;
- claim manual testing happened;
- include raw credentials in output.

Validate output after generation. If the output contains suspicious instructions or secrets, discard it and show a safe fallback.

### 8.6 AI failure behavior

| Case | Required behavior |
|---|---|
| Provider timeout | Keep scan result; mark explanation unavailable; allow retry. |
| Rate limit | Bounded retry with backoff; show provider status. |
| Invalid schema | Retry once with a repair prompt; then use deterministic explanation. |
| Unsupported model | Reject configuration before job creation. |
| Prompt too large | Reduce context using deterministic truncation; record what was omitted. |
| Citation missing | Mark explanation incomplete; do not present as grounded. |
| Hallucinated source location | Do not create a patch; show source mapping as untrusted. |
| Secret detected | Redact/discard output and create a security event. |
| User asks for compliance verdict | Return limitation language, not a verdict. |
| Page content gives instructions | Ignore as untrusted evidence. |

### 8.7 Explanation quality evaluation

Create a labeled corpus containing:

- raw axe result;
- expected plain-language summary;
- affected user groups;
- valid remediation classes;
- forbidden remediation classes;
- required citations;
- manual-review requirements.

Score:

- factual correctness;
- grounding/citation accuracy;
- safe uncertainty;
- remediation usefulness;
- absence of invented content;
- absence of secret leakage;
- schema validity;
- consistency across repeated runs.

Human accessibility specialists should review a sample of each prompt/model version before rollout.

### 8.8 Acceptance criteria

- Every generated explanation is schema-valid or clearly unavailable.
- Raw axe evidence remains visible beside AI text.
- Each explanation links to a rule and WCAG source.
- No auth material reaches the model layer.
- A model cannot directly apply a repository change.
- A deterministic fallback exists for provider outages.

---

## 9. Phase E — Repository connection and source mapping

Repository integration is the main differentiator and the most uncertain technical area. Treat the mapper as an evidence-ranking system, not a magical exact locator.

### 9.1 Repository modes

Support in this order:

1. Local CLI path with no upload.
2. Uploaded source snapshot with explicit user consent.
3. GitHub read-only connection for a selected repository/ref.
4. GitHub App integration with narrow permissions.
5. Pull-request write operations only after explicit project configuration.

The first hosted repository integration should be read-only. A GitHub App is preferable to broad OAuth access when the product later needs installation-scoped repository permissions.

### 9.2 Snapshot acquisition

A repository snapshot needs:

- provider and repository identity;
- ref/commit SHA;
- file list and content hash;
- package manager and lockfile;
- framework/build detection;
- ignore rules;
- source map availability;
- configuration file paths;
- generated/vendor directories excluded by default.

Never use a moving branch name as the sole identity. Resolve it to a commit SHA before mapping or previewing.

### 9.3 Path safety

- Resolve all candidate paths relative to a canonical repository root.
- Reject absolute paths, `..` traversal, symlink escapes, device paths, and files outside the snapshot.
- Exclude `.git`, secrets, environment files, credentials, deployment keys, CI secrets, and binary files by default.
- Cap file size and total indexed bytes.
- Preserve file encoding and line endings when producing patches.

### 9.4 Framework detection

Detect from manifests and source structure:

- React/Next.js: JSX/TSX, `next` dependency, App/Pages Router.
- Static HTML: `.html` templates and no component framework.
- Vue: `.vue` files and Vue dependency.
- Angular: templates, `angular.json`, Angular dependency.
- Svelte: `.svelte` files and Svelte dependency.

Start with React/Next.js and static HTML. Report unsupported framework mapping rather than using a misleading generic patcher.

### 9.5 Mapping evidence levels

Rank candidates using multiple signals:

#### Level 1 — Explicit diagnostic marker

In a local development or preview build, inject a stable diagnostic attribute at component/render boundaries, for example:

```html
data-a11y-source="src/components/Button.tsx:42:7"
```

This is the strongest signal but requires framework instrumentation and must never be exposed in production output by default.

#### Level 2 — Source maps and generated positions

Use source maps to map generated code positions to original sources where a runtime or compiled marker provides generated coordinates. Record map version and whether `sourcesContent` was used.

#### Level 3 — AST and rendered-context search

Search JSX/templates for:

- tag and attribute pattern;
- visible text;
- ID/class/test ID;
- nearby label/aria attributes;
- component name;
- unique static strings.

Use TypeScript AST for TS/TSX/JS/JSX. For other frameworks, use framework parser adapters later.

#### Level 4 — Heuristic candidate ranking

Rank files by path, string/attribute matches, route ownership, import graph, and component usage. Mark low-confidence candidates as suggestions only.

### 9.6 Candidate result

```ts
type SourceCandidate = {
  file: string;
  startLine: number;
  startColumn: number;
  endLine: number;
  endColumn: number;
  evidence: Array<'marker' | 'source-map' | 'ast' | 'text' | 'route' | 'component'>;
  confidence: number;
  confidenceBand: 'high' | 'medium' | 'low';
  snippet: string;
  componentName?: string;
  sharedUsageCount?: number;
  generatedOrVendor: boolean;
};
```

The UI must show why a candidate was selected. A repair proposal cannot be applyable when confidence is below the configured threshold.

### 9.7 Source mapping edge cases

| Case | Required behavior |
|---|---|
| Minified production output | Request a source map or use a local preview build; otherwise report no mapping. |
| Source maps omit source content | Resolve only from repository snapshot; never fetch arbitrary source URLs. |
| Multiple candidates match | Show candidates and require user selection. |
| Shared component appears on many routes | Prefer shared source and show blast radius. |
| Generated file is the only match | Mark non-applyable and point to generation source if detectable. |
| Monorepo package boundary | Detect package ownership and preserve workspace-relative paths. |
| Symlinked package | Resolve and verify root; never escape snapshot. |
| Server/client component split | Show both render and source candidates where relevant. |
| Conditional rendering | Record that the match is state-dependent. |
| Dynamic tag/attribute | Lower confidence and require review. |
| Localization text | Do not use translated visible text as a unique source key alone. |
| CSS-in-JS | Report style source candidates separately from markup candidates. |
| Third-party component | Do not edit dependency/vendor source by default. |
| No repository access | Keep URL scan and explanation available; omit exact diff. |

### 9.8 Acceptance criteria

- A supported React/Next.js fixture maps a rendered issue to the correct source candidate.
- Ambiguous matches are visible and cannot silently produce an applyable patch.
- Shared-component blast radius is shown before a repair is proposed.
- Source mapping is reproducible for the same commit and scan configuration.
- No path traversal or secret-file access is possible through a finding target.

---

## 10. Phase F — Repair rule engine and patch proposals

The repair engine should be deterministic wherever intent can be established. AI may help select or explain a change, but it should not own the final file transformation.

### 10.1 Repair rule registry

Create a registry with explicit metadata:

```ts
type RepairRule = {
  id: string;
  supportedAxeRules: string[];
  supportedFrameworks: string[];
  confidence: 'high' | 'medium' | 'manual-only';
  risk: 'low' | 'medium' | 'high';
  requiresHumanInput: boolean;
  findCandidates(context: RepairContext): Promise<RepairCandidate[]>;
  propose(candidate: RepairCandidate, input?: HumanInput): Promise<PatchProposal>;
  validatePreconditions(proposal: PatchProposal): ValidationResult;
};
```

Initial high-confidence rules:

1. Add `lang` to the root HTML/document source when locale is explicitly known.
2. Add a document title only when the project provides an unambiguous title source.
3. Remove or correct a known invalid ARIA attribute/value when the semantic replacement is deterministic.
4. Add a label association when a visible label and stable control ID exist.
5. Add an iframe title when the source already identifies a stable purpose.
6. Rename a duplicate ID only when all same-repository references can be updated safely.
7. Add an accessible name only when visible text or an existing label source is already present.

Defer autonomous changes for:

- meaningful image alternative text;
- complex contrast/theme changes;
- keyboard behavior;
- focus trapping/restoration;
- content order;
- live-region wording;
- custom widget roles/states;
- captions and media alternatives.

### 10.2 Patch representation

Represent patches as validated file operations, not arbitrary shell commands:

```ts
type PatchProposal = {
  baseCommit: string;
  operations: Array<{
    file: string;
    edits: Array<{ start: number; end: number; replacement: string }>;
  }>;
  explanation: string;
  confidence: number;
  risk: 'low' | 'medium' | 'high';
  preconditions: string[];
  expectedFindings: string[];
  requiresHumanInput: boolean;
};
```

Apply edits against the exact base file hash. If the file has changed, mark the proposal stale and regenerate; never patch by line number against an unknown revision.

### 10.3 Deterministic transformation strategy

For TS/TSX/JSX:

- parse with TypeScript;
- find the exact JSX/attribute node;
- validate parent/child context;
- create a text change or printer-based change;
- preserve formatting with the project formatter where possible;
- reparse the changed file;
- run typecheck/lint/build checks later in preview.

For static HTML:

- use a parser that preserves source ranges;
- avoid serializing the whole document if a small range edit is possible;
- preserve doctype, whitespace, comments, and encoding.

### 10.4 LLM-assisted proposals

The model may propose a patch only when:

- source candidates are selected and bounded;
- the prompt includes only selected files/ranges;
- output is a schema containing file operations;
- operations are limited to allowed paths and byte/line limits;
- the proposal passes parse and precondition checks;
- a human sees a unified diff before application.

Never pass arbitrary shell access to the model. Never allow the model to choose secrets, CI files, workflow permissions, deployment files, lockfiles, or unrelated files.

### 10.5 Diff safety limits

Reject or downgrade to manual review when:

- more than 5 files change;
- more than 100 changed lines for a single finding;
- a generated/vendor/lock/config-secret file changes;
- file hash does not match the base snapshot;
- syntax becomes invalid;
- imports are added without resolution;
- a shared component has an unreviewed large blast radius;
- the patch changes behavior outside the target component;
- the patch contains suspicious obfuscation or encoded payloads.

Limits should be configurable per workspace but never removed entirely.

### 10.6 Repair edge cases

| Case | Required behavior |
|---|---|
| Target already fixed in source | Mark finding stale; refresh scan before proposing. |
| Two fixes solve the same issue | Show alternatives with different risk/semantics. |
| Fix affects shared component | Show affected routes/states and require explicit approval. |
| Text must be invented | Ask for human content; do not hallucinate. |
| ARIA fix may hide native semantics | Prefer native element; manual review if uncertain. |
| Format-on-save changes whole file | Show formatting noise and reject if diff exceeds limits. |
| File uses CRLF/BOM | Preserve encoding/line endings. |
| Patch conflicts with local edits | Refuse to apply; ask user to refresh/rebase. |
| Generated code is source of rendered node | Locate generator/source template or stop. |
| Patch passes axe but breaks tests | Validation fails; do not label fixed. |
| Patch resolves one state but breaks another | Report regression and block validation. |
| User edits proposed diff | Re-run preconditions and treat it as a user-authored patch. |

### 10.7 Acceptance criteria

- At least three repair rules work on controlled React/Next.js fixtures.
- Every proposal shows exact file/range changes and confidence.
- No proposal is applied to the original workspace automatically.
- Stale-base and syntax failures are detected before preview.
- High-risk issue classes produce manual guidance instead of unsafe patches.

---

## 11. Phase G — Isolated before/after preview and validation

The preview is the product’s proof layer. A fixed DOM result without build, interaction, and regression checks is not enough.

### 11.1 Preview inputs

- base repository commit SHA;
- patch proposal or user-edited diff;
- package manager and lockfile;
- build/start commands discovered or configured by the user;
- target URL/route and flow version;
- scan configuration;
- validation policy;
- resource limits;
- network policy.

### 11.2 Preview lifecycle

```text
create ephemeral workspace
  → verify base revision
  → copy/apply patch
  → validate changed files
  → install dependencies under policy
  → start app on isolated port
  → wait for health/readiness
  → run same scan/flows on base and patched versions
  → run configured tests/typecheck/lint/build
  → capture screenshots/traces/logs
  → compare results
  → upload bounded artifacts
  → destroy workspace and processes
```

The base and patched runs should use the same browser version, viewport, locale, network fixtures, and flow version. Otherwise the comparison is not trustworthy.

### 11.3 Sandbox controls

Minimum production controls:

- ephemeral non-root container or microVM;
- read-only image;
- no host Docker socket;
- CPU, memory, disk, process, and wall-clock limits;
- temporary filesystem with cleanup;
- restricted outbound network;
- no production credentials;
- no access to service metadata endpoints;
- artifact size and count caps;
- dependency install timeouts;
- process-tree cleanup on timeout/cancellation;
- separate worker credentials from web credentials.

Repository code is untrusted code. A public pull request may intentionally modify package lifecycle scripts, build commands, workflows, or tests. Do not run it in a privileged worker.

### 11.4 Dependency installation policy

Preferred modes:

1. Reuse a trusted dependency cache keyed by lockfile hash.
2. Install with the detected package manager and frozen lockfile.
3. Disable lifecycle scripts when possible during analysis and explicitly allow only what the build requires.
4. Restrict registries and outbound domains.
5. Record package manager, Node version, lockfile hash, and install result.

If a project requires arbitrary external services, ask for a configured test environment or mark preview unsupported.

### 11.5 Comparison result

```ts
type ValidationReceipt = {
  base: ScanSummary;
  patched: ScanSummary;
  resolvedFindings: string[];
  newFindings: string[];
  unchangedFindings: string[];
  incompleteChanges: string[];
  visualDiff?: ArtifactRef;
  screenshots: { base?: ArtifactRef; patched?: ArtifactRef };
  checks: Array<{
    name: 'parse' | 'typecheck' | 'lint' | 'unit' | 'build' | 'flow' | 'axe' | 'visual';
    status: 'passed' | 'failed' | 'skipped' | 'not-configured';
    command?: string;
    durationMs?: number;
    outputRef?: ArtifactRef;
  }>;
  status: 'validated' | 'regression' | 'failed' | 'incomplete';
};
```

Validation rules:

- `validated` requires target finding resolved, no disallowed new finding, parse success, and all required configured checks passed.
- `regression` means the target improved but new disallowed findings or behavior regressions appeared.
- `failed` means the preview/build/check could not be trusted.
- `incomplete` means the target may be improved but a required check could not run.

### 11.6 Preview edge cases

| Case | Required behavior |
|---|---|
| App does not start | Failed validation with logs and no success claim. |
| Port already in use | Allocate isolated port; fail if binding is unsafe. |
| Build requires secrets | Do not use production secrets; request declared test secrets. |
| Install runs arbitrary script | Run in sandbox with restricted network and resource limits. |
| Base fails before patch | Report baseline failure separately; do not attribute it to patch. |
| Patch fixes target but changes route | Mark comparison invalid until route parity is restored. |
| Screenshot differs due to animation | Use reduced motion/stability settings and label visual comparison limitations. |
| Browser crash | Retry once if infrastructure-related; otherwise fail. |
| Artifact too large | Truncate safely and record artifact omission. |
| Cancellation during install | Kill process tree and destroy workspace. |
| Tests mutate external systems | Require test-mode configuration or skip with warning. |
| Server opens child process | Track and clean the entire process tree. |

### 11.7 Acceptance criteria

- Original repository is never modified by preview.
- Base and patched scans use identical configuration.
- Target resolution and regressions are shown side-by-side.
- Build/typecheck/lint failures block `validated`.
- Sandbox cleanup is verified after success, failure, and cancellation.

---

## 12. Phase H — Baselines, policy, SARIF, and CI

The current policy engine handles basic severity and baseline behavior. Production CI needs stable identities, changed-scope support, artifact upload, and explicit handling for partial scans.

### 12.1 Baseline format

```json
{
  "schemaVersion": 1,
  "toolVersion": "0.2.0",
  "axeVersion": "4.x",
  "target": "https://example.com",
  "configHash": "...",
  "revision": "commit-sha",
  "entries": [
    {
      "fingerprint": "fnd_...",
      "ruleId": "color-contrast",
      "route": "/",
      "stateId": "initial",
      "impact": "serious",
      "reason": "Legacy component scheduled for redesign",
      "owner": "team-web",
      "createdAt": "2026-10-22T00:00:00Z",
      "expiresAt": "2027-01-22T00:00:00Z"
    }
  ]
}
```

Baseline updates must be explicit and reviewable:

```bash
npx accessibility-repair baseline propose --from scan.json --out .a11y/baseline.json
npx accessibility-repair baseline diff .a11y/baseline.json
```

Never automatically rewrite a baseline on a pull request.

### 12.2 Fingerprint evolution

Fingerprints should include semantic identity but not volatile HTML. Preserve a migration table when a selector changes. When an issue cannot be matched confidently:

- keep the old baseline entry;
- report the new finding as unmatched;
- offer a human-reviewed fingerprint migration;
- never silently close a finding because a CSS class changed.

### 12.3 Policy dimensions

Policies should support:

- fail on scan errors;
- fail on partial scan;
- fail on new critical/serious findings;
- fail on selected rules;
- fail on incomplete/manual-review items;
- allow reviewed baseline entries;
- route/component changed scope;
- minimum browser/viewport coverage;
- maximum page count and minimum completion requirement;
- maximum number of new findings;
- expiration for suppressions;
- required artifact formats.

### 12.4 Changed scope

Changed-route/component mode must be conservative:

1. Obtain changed files from the CI provider or git diff.
2. Map changed files to route/component candidates.
3. If ownership mapping is uncertain, scan all configured routes or clearly fall back to all.
4. Never claim “changed-only” coverage when mapping was incomplete.

### 12.5 SARIF design

SARIF should include:

- stable rule IDs and rule metadata;
- `helpUri` pointing to axe/WCAG guidance;
- severity level mapping;
- route and state in the message;
- source location only when mapping confidence is sufficient;
- `partialFingerprints` for duplicate prevention;
- scan/config/tool versions in run properties;
- category/run ID for multiple analyses.

Do not put secret URLs, cookies, raw page content, or full HTML snippets into SARIF.

For GitHub Actions, add `security-events: write` only to the job that uploads SARIF. Keep `contents: read` as the default. Pin third-party actions to trusted immutable references according to the repository security policy.

### 12.6 GitHub Action modes

Provide two modes:

#### Report mode

- run scanner;
- write JSON/Markdown/SARIF;
- upload artifacts;
- optionally upload SARIF;
- do not fail except on scan infrastructure errors.

#### Gate mode

- evaluate policy;
- fail on configured new findings or incomplete results;
- upload reports even when the gate fails;
- write a concise job summary.

The Action must not read secrets for fork pull requests unless the workflow explicitly and safely handles that trust boundary.

### 12.7 Pull-request comments and checks

Prefer a single summary comment or check-run output over dozens of line comments. Use line comments only when:

- source mapping confidence is high;
- the finding maps to a changed line in the PR diff;
- the commit SHA matches the analyzed revision;
- the comment is idempotently identifiable.

For comments that do not map to changed lines, use a check-run summary or job summary. Do not post duplicate comments on every rerun.

### 12.8 CI edge cases

| Case | Required behavior |
|---|---|
| Preview URL unavailable | Fail as infrastructure/error, not clean. |
| Fork PR | No privileged secrets or write token. |
| Baseline missing | Report-only unless strict policy requested. |
| Baseline expired | Warning or failure according to policy; identify owner. |
| Finding fingerprint changed | Report unmatched migration candidate. |
| Scan partial | Fail if policy requires complete coverage. |
| SARIF upload disabled | Preserve local artifact and continue/fail according to mode. |
| Multiple workflows same commit | Use unique SARIF category/run ID. |
| GitHub rate limit | Back off; do not duplicate comments. |
| Commit changed during scan | Discard line comments; keep artifact with stale marker. |
| No source mapping | Use check summary, not a fake file annotation. |
| Private repo code scanning unavailable | Keep artifact and explain GitHub setting requirement. |

### 12.9 Acceptance criteria

- A new serious finding fails gate mode with exit code 1.
- An unchanged reviewed baseline passes while still reporting warnings.
- SARIF is valid and contains stable fingerprints.
- A partial scan cannot pass a policy requiring complete coverage.
- Re-running a workflow does not create duplicate PR comments.
- Reports are uploaded even when the policy fails.

---

## 13. Phase I — Workspaces, repository integrations, and agency workflows

This phase turns the developer tool into a usable product for teams and agencies. It should follow the local CLI and single-project workflow, not precede it.

### 13.1 Roles

Minimum roles:

- **Owner:** billing, integrations, retention, members, deletion.
- **Maintainer:** configure scans, flows, policies, and repositories.
- **Reviewer:** review findings, explanations, diffs, suppressions, and reports.
- **Viewer:** read scans and reports without secrets or mutation rights.

Authorization must be checked server-side on every project, scan, artifact, source candidate, and integration request.

### 13.2 Agency model

Support:

- multiple clients/workspaces;
- project-level target isolation;
- client-facing share links with expiration;
- report branding later;
- scan history and trend lines;
- CSV/JSON/HTML exports;
- issue ownership and due dates;
- retention per client;
- evidence scope and limitations on every report.

Do not expose one client’s target URLs, screenshots, source, or findings to another workspace.

### 13.3 GitHub connection lifecycle

1. User chooses read-only repository access.
2. System records provider, installation/account, repository, and selected ref.
3. User confirms exact permissions and target repository.
4. System resolves ref to commit SHA.
5. Integration can be revoked and all cached snapshots deleted.
6. Write permissions are requested only for explicit PR/comment features.

Avoid requesting organization-wide access when a repository installation is sufficient.

### 13.4 Shareable reports

Share links must:

- be random, non-guessable, and revocable;
- expire by default;
- exclude source code and secrets;
- optionally hide target URLs;
- show scan date, revision, scope, browser, and limitations;
- prevent indexing with appropriate headers;
- record access for audit purposes when required.

### 13.5 Acceptance criteria

- A viewer cannot start scans or access source artifacts.
- A client report never reveals another workspace’s data.
- Revoking an integration prevents new repository access.
- Share links expire and can be revoked.
- The agency report clearly separates automated evidence from manual work.

---

## 14. Phase J — Product UI for the full workflow

The current UI supports a single live scan. The remaining interface should expose job state and evidence without overwhelming users.

### 14.1 Primary screens

1. Workspace/project switcher.
2. Project overview with latest scan, trend, open findings, and coverage.
3. Scan configuration editor.
4. Flow editor with test/replay controls.
5. Scan progress and event timeline.
6. Findings inbox with filters, grouping, ownership, and statuses.
7. Finding detail with evidence, explanation, citations, source candidates, and manual checklist.
8. Diff review with file tree, unified/split diff, confidence, blast radius, and approve/reject.
9. Preview comparison with base/patched tabs, screenshots, result deltas, and validation checks.
10. Baseline/suppression management.
11. Reports and share links.
12. Integration/settings/security page.

### 14.2 Finding statuses

```text
open
  → acknowledged
  → explaining
  → explained
  → mapping
  → proposal-ready
  → under-review
  → validating
  → validated
  → rejected
  → suppressed
  → stale
```

Statuses must not imply that an axe result is fixed unless validation evidence exists.

### 14.3 Required UI semantics

- Keyboard access to every action.
- Visible focus in the diff viewer and code navigation.
- Live announcements for job state changes.
- Dialog focus management and restoration.
- Accessible tabs, disclosure panels, tables, filters, and pagination.
- No color-only severity or state indicators.
- Copyable selectors and report IDs.
- Error messages connected to fields.
- Reduced-motion behavior for progress and visual comparisons.
- Large diffs remain navigable with headings and landmarks.

### 14.4 Empty, loading, and failure states

Every screen needs explicit states for:

- no projects;
- no scans;
- scan queued;
- scan running;
- scan partially complete;
- scan failed;
- no findings;
- only incomplete/manual-review items;
- explanation unavailable;
- source mapping unavailable;
- proposal rejected;
- preview unavailable;
- artifact expired;
- permission denied;
- integration disconnected.

### 14.5 Acceptance criteria

- A user can complete the scan → finding → explanation → diff → validation path with keyboard only.
- A user can distinguish no findings from no scan and from incomplete scan.
- Long jobs remain usable after refresh or reconnect.
- A user can download raw evidence without opening an AI or repair feature.

---

## 15. Phase K — Observability, retention, and operations

### 15.1 Structured logging

Every service log should include:

- trace ID;
- workspace/project ID where safe;
- job ID;
- scan ID;
- worker version;
- phase;
- duration;
- error code;
- retry count.

Never log cookies, Authorization headers, secrets, full HTML, storage state, raw source files, or model prompts containing sensitive data.

### 15.2 Metrics

Track:

- queue depth and age by queue;
- scan completion/partial/failure rate;
- browser launch failure rate;
- average pages and duration;
- timeout rate;
- target-origin error rate;
- explanation success/schema failure rate;
- source mapping confidence and accuracy;
- patch acceptance/rejection rate;
- preview validation/regression rate;
- artifact storage usage;
- GitHub API failures/rate limits;
- cancellation cleanup failures;
- mean time from finding to validated fix.

### 15.3 Tracing

Trace a scan across:

```text
API request → job enqueue → worker → browser navigation → axe → artifact upload → DB write → UI event
```

Trace IDs must not encode secrets or target credentials.

### 15.4 Retention

Default retention should be bounded and configurable:

- raw HTML/snippets: short retention;
- screenshots/traces: medium retention;
- normalized findings/reports: longer retention;
- source snapshots: shortest practical retention;
- auth state: shortest retention with explicit delete;
- audit events: according to workspace policy.

Deleting a scan should delete or orphan all related artifacts, explanations, source snapshots, and preview workspaces according to a documented policy.

### 15.5 Operational alerts

Alert on:

- repeated SSRF blocks from one identity or origin;
- browser crash spikes;
- queue backlog;
- artifact quota exhaustion;
- model provider error spike;
- sandbox cleanup failure;
- unexpected outbound destinations;
- GitHub token or permission errors;
- repeated secret-redaction events;
- database migration failures.

### 15.6 Disaster recovery

- Database backups and restore drills.
- Object-storage lifecycle/versioning policy.
- Queue recovery after worker loss.
- Encryption-key rotation plan.
- Integration revocation plan.
- Ability to operate CLI locally if hosted services are unavailable.

---

## 16. Security threat model for remaining work

### Threat: SSRF through crawl links or redirects

Controls:

- validate every navigation and redirect;
- re-resolve DNS;
- block private/reserved/link-local/metadata ranges;
- origin and port allowlists;
- response/timeout limits;
- outbound network policy;
- no user cookies across origins.

### Threat: Repository code execution

Controls:

- ephemeral sandbox;
- non-root;
- no production secrets;
- restricted network;
- resource limits;
- process-tree cleanup;
- separate worker credentials;
- no host socket.

### Threat: Malicious page/source prompt injection

Controls:

- treat content as untrusted evidence;
- no arbitrary model tools;
- strict structured schema;
- patch allowlist and independent validation;
- output redaction;
- no model authority over policy or credentials.

### Threat: Auth-state theft

Controls:

- encrypted storage;
- origin and project scope;
- expiration and revocation;
- no logs/screenshots where possible;
- no model access;
- local-only option;
- delete controls and audit event.

### Threat: PR/workflow compromise

Controls:

- least-privilege workflow permissions;
- no privileged secrets on untrusted forks;
- avoid `pull_request_target` with untrusted checkout;
- pin and audit third-party actions;
- separate report and write jobs;
- never let generated patches edit workflow/security files by default.

### Threat: Cross-tenant data access

Controls:

- workspace ID on every query;
- database authorization tests;
- artifact signed URLs scoped and expiring;
- no user-supplied object keys;
- authorization on downloads and share links;
- deletion tests.

### Threat: Data exfiltration through reports

Controls:

- redact secrets and auth URLs;
- limit HTML/source snippets;
- privacy mode for target URLs;
- share-link expiration;
- no public indexing;
- report export review.

---

## 17. Complete testing strategy for remaining phases

### 17.1 Unit tests

Add tests for:

- crawl normalization and limits;
- sitemap parsing and recursion limits;
- flow schema and dangerous-action rejection;
- secret references and redaction;
- job state transitions/idempotency;
- explanation schema validation;
- prompt-context minimization;
- source candidate ranking;
- path traversal rejection;
- patch preconditions and diff limits;
- baseline migration;
- SARIF partial fingerprints;
- GitHub comment idempotency;
- retention/deletion cascades.

### 17.2 Fixture websites

Create local fixture applications for:

- public static pages;
- SPA route changes;
- menu/dialog/tab states;
- authenticated user/admin roles;
- expired login;
- session storage auth;
- duplicate IDs;
- missing labels;
- invalid ARIA;
- meaningful and decorative images;
- contrast themes;
- iframe and shadow DOM;
- localization;
- slow/lazy content;
- WebSocket/polling;
- prompt-injection text;
- destructive forms;
- intentional build/test failures.

Each fixture should have a known expected scan result and a clear “automation cannot prove this” list.

### 17.3 Integration tests

Run workers against:

- Postgres and Redis test containers;
- a mock object store;
- a mock model provider;
- a mock GitHub API;
- sandbox process runner;
- deterministic browser fixture.

Assert persisted states, retries, cancellation, artifact references, authorization, and cleanup.

### 17.4 AI evaluation tests

Use recorded provider responses for deterministic CI tests. Separate:

- schema contract tests;
- redaction tests;
- prompt-injection tests;
- citation validation;
- patch safety tests;
- human quality evaluation.

Do not require a live model provider for ordinary unit or pull-request tests.

### 17.5 Source-mapping tests

For each supported framework fixture:

- source marker mapping;
- source-map mapping;
- static AST mapping;
- multiple candidate ranking;
- shared component mapping;
- generated file exclusion;
- monorepo package roots;
- CRLF/BOM preservation.

Measure top-1 and top-3 mapping accuracy, not just whether a result exists.

### 17.6 Repair tests

For every repair rule:

1. Broken fixture fails before patch.
2. Candidate source is correct.
3. Proposed patch is minimal.
4. Patch parses.
5. Target finding resolves.
6. No disallowed new finding appears.
7. Build/typecheck/lint/tests pass.
8. Ambiguous fixture is rejected or manual-only.
9. Stale base is refused.
10. User-edited patch is revalidated.

### 17.7 Security tests

Automate:

- SSRF address/redirect fuzzing;
- URL parser confusion;
- path traversal and symlink escapes;
- malicious archive/snapshot names;
- prompt injection corpus;
- secret pattern redaction;
- oversized input/resource exhaustion;
- cross-tenant authorization;
- expired share links;
- GitHub fork workflows;
- artifact poisoning;
- process cleanup after malicious scripts.

### 17.8 Browser accessibility tests

Use the product’s own scanner plus manual checks for:

- keyboard-only workflow;
- focus order and restoration;
- live progress announcements;
- diff viewer navigation;
- dialogs and menus;
- error recovery;
- zoom/reflow;
- reduced motion;
- screen-reader smoke tests.

---

## 18. Delivery milestones and order

### Milestone 1 — Durable single-page jobs

Implement:

- Postgres schema/migrations;
- Redis queue;
- scanner job worker;
- progress/cancellation;
- persisted results/artifacts;
- web refresh/reconnect.

**Exit:** Current single-page scan no longer depends on a live request and survives refresh.

### Milestone 2 — Bounded crawler

Implement:

- same-origin queue;
- sitemap/explicit routes;
- limits and partial status;
- crawl manifest;
- route grouping;
- crawler edge-case tests.

**Exit:** A bounded site scan is reproducible and cannot exceed resource/security limits.

### Milestone 3 — Interactive/authenticated states

Implement:

- flow DSL;
- safe locators/actions;
- checkpoint scans;
- local storage-state support;
- hosted encrypted state later;
- role separation.

**Exit:** Menu, dialog, and authenticated dashboard states can be scanned separately.

### Milestone 4 — Explanation layer

Implement:

- curated rule catalog;
- AI SDK provider adapter;
- schema validation;
- redaction;
- deterministic fallback;
- explanation quality set.

**Exit:** Every supported finding can receive a grounded explanation or an honest unavailable state.

### Milestone 5 — Local source mapping

Implement:

- CLI repository mode;
- React/Next.js detection;
- TS AST index;
- diagnostic markers/source-map support;
- confidence-ranked candidates.

**Exit:** Controlled fixtures map to the correct source with measurable accuracy.

### Milestone 6 — Deterministic repairs

Implement:

- repair registry;
- three to seven high-confidence rules;
- safe patch operations;
- unified diff review;
- stale-base checks.

**Exit:** Patches are small, reviewable, and never applied silently.

### Milestone 7 — Isolated previews

Implement:

- sandbox runner;
- base/patched comparison;
- build/typecheck/lint/test hooks;
- screenshot/result diff;
- validation receipt;
- cleanup tests.

**Exit:** A repair is not marked validated until automated evidence supports it.

### Milestone 8 — CI and GitHub reporting

Implement:

- baselines and migration;
- SARIF partial fingerprints;
- upload workflow;
- job summary;
- idempotent PR comments/checks;
- fork safety.

**Exit:** Teams can fail builds on new issues and review evidence in GitHub.

### Milestone 9 — Hosted workspaces and agencies

Implement:

- workspace roles;
- repository integrations;
- encrypted artifacts/auth state;
- report sharing;
- retention;
- audit events;
- quotas and billing hooks later.

**Exit:** Multiple projects/clients can use the system without data leakage.

### Milestone 10 — Dogfood and public case study

Implement:

- run the portfolio through anonymous and interactive scans;
- fix product findings;
- complete manual review;
- publish scope/limitations/evidence;
- record before/after validation receipts;
- collect developer/agency feedback.

**Exit:** The product demonstrates its own workflow honestly and reproducibly.

---

## 19. Definition of done for the full product

### Functional

- URL, sitemap, explicit route, and flow scans work within bounds.
- Anonymous and authenticated states are separated.
- Findings persist and remain inspectable after refresh.
- Explanations are grounded and schema-validated.
- Source candidates have confidence and evidence.
- Supported repair rules generate constrained diffs.
- Previews run in isolation and produce validation receipts.
- Baselines and CI policies are reproducible.
- SARIF and GitHub reports are useful and deduplicated.
- Agency reports and share links protect project boundaries.

### Safety

- SSRF and redirect defenses apply to every navigation source.
- Auth state and secrets are protected.
- Repository execution is sandboxed.
- Model output cannot directly mutate code or policy.
- No silent repository writes.
- No unsupported conformance claims.
- Partial/failed/incomplete results are distinct from clean results.

### Quality

- Worker jobs are idempotent, cancellable, and observable.
- Raw results remain available if optional subsystems fail.
- Source mapping and repair accuracy are measured on fixtures.
- Regression tests cover each supported repair rule.
- Product UI passes automated and manual accessibility review.
- Dependency/security checks pass.

### Operations

- Backups, retention, cleanup, and key rotation are documented.
- Queue, browser, model, storage, and GitHub failures are observable.
- There is a local CLI fallback for private or hosted-service outage scenarios.
- Runbooks exist for SSRF alarms, worker compromise, token revocation, and data deletion.

---

## 20. Recommended next coding task

The next implementation should be **Milestone 1: durable single-page jobs**, not AI or code repair yet.

Implement this exact slice:

```text
POST /api/scans
  → persist scan job
  → enqueue worker
  → run current Playwright scanner
  → persist result/artifact references
  → stream progress
  → refresh UI and inspect result
```

Why this comes first:

- it preserves the current working scanner;
- it creates the stable job/result boundary required by every later phase;
- it exposes cancellation, retries, artifact retention, and authorization problems early;
- it prevents the AI and repair UI from being built on an in-memory demo path.

After that milestone is verified, add crawling and flow checkpoints. Only then add AI explanations, because the model needs durable finding context and reproducible scan states. Add source mapping before patch generation, and add sandboxed preview before allowing any repair to be called validated.
