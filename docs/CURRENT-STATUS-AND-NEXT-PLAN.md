# Accessibility Repair Agent — Current Status and Next Implementation Plan

**Updated:** 2026-10-22  
**Current release state:** Milestones 1–4 complete; durable page/site/interactive-flow/local-auth scan jobs are working  
**Purpose:** Exact inventory of what is still missing, implementation order, dependencies, scenarios, edge cases, and acceptance criteria

---

## 1. Current implementation: what is already done

The repository currently has a working foundation, not the full product.

### Implemented and verified

- Next.js web application with accessible single-page scan interface.
- Real Playwright browser execution.
- Bounded same-origin crawling with explicit page/depth/time/byte/concurrency limits.
- Explicit route, sitemap, sitemap-index, rendered-link, and combined discovery.
- Crawl manifests with scanned/skipped/failed entries, redirect evidence, and partial-scan status.
- Safe generic discovery that skips unsupported schemes, downloads, and destructive paths/forms.
- Optional wildcard `robots.txt` policy parsing with allow precedence.
- `@axe-core/playwright` integration.
- Chromium scanning, with browser selection support in the core scanner.
- HTTPS-first URL validation.
- SSRF protections for private, loopback, link-local, metadata, multicast, and reserved destinations.
- Port and redirect validation.
- Normalized accessibility findings and stable fingerprints.
- Violation, incomplete, pass, and scan-error distinction.
- Policy evaluation with severity, rule, baseline, incomplete, and scan-error behavior.
- JSON, Markdown, HTML, and SARIF report generation.
- CLI execution for local/CI scans.
- Durable local scan jobs using atomic JSON file persistence.
- In-process background worker with bounded concurrency.
- Job idempotency keys.
- Progress events and Server-Sent Events.
- Job cancellation state and persisted terminal states.
- Transient-error retry behavior.
- Recovery of queued/running jobs after worker reload.
- API endpoints for creating, reading, cancelling, and streaming scan jobs.
- Versioned, bounded interactive flow runner with safe action allowlist and checkpoint scans.
- Flow execution manifests with per-step status, timing, route, error, and navigation evidence.
- Interactive flow API and UI scope with JSON flow definitions.
- Local authenticated scanning with Playwright storage-state files or trusted in-memory state.
- Explicit auth-state expiry validation and non-transient auth failure classification.
- Role-aware result metadata that keeps anonymous/user/admin jobs separate.
- Declarative session-storage setup without scripts or arbitrary evaluation.
- Redaction of cookies, tokens, sensitive headers/URLs, logs, and persisted job inputs.
- Protection against silently downgrading an in-memory-auth job after worker reload.
- Local screenshot artifacts for small scans.
- GitHub Actions workflow that installs Chromium and runs a scan.
- Dependency/security audit currently clean.
- Automated core/job tests and production build passing.

### Current public flow

```text
enter one URL and scope
  → create durable scan job
  → receive live progress
  → page, bounded crawler, or safe flow runner opens one or more states
  → axe-core analyzes each requested rendered state
  → normalized findings are persisted
  → UI displays violations and incomplete/manual-review items
```

### Current honest limitation

The product currently answers:

> “What automatically detectable accessibility issues exist on these bounded rendered page states?”

It does not yet answer:

> “Which source component caused this issue, what exact patch should I apply, and did the patch improve every relevant route and interaction without regressions?”

That missing closed loop is the remaining product work.

---

## 2. Missing work at a glance

| Priority | Missing capability | Why it matters | Depends on |
|---|---|---|---|
| P0 | Production-grade persistence and worker boundary | Current local JSON/in-process worker is not safe for multi-process production | Current job system |
| P0 | Bounded same-origin crawler | Completed in Milestone 2 | Job system |
| P0 | Route and state scan model | Findings need route/state identity | Crawler |
| P0 | Fixture-site test suite | New behavior needs deterministic regression evidence | Crawler/flows |
| P1 | Interactive flow DSL | Completed for bounded read-only flows; visual authoring remains future work | Job system |
| P1 | Authenticated scanning | Completed for local/CI-controlled state; hosted credential collection remains unsupported | Flow DSL + secret handling |
| P1 | Grounded AI explanations | Plain-language guidance is a core differentiator | Durable findings |
| P1 | Finding inbox/detail experience | Current UI is a simple single result page | Persisted scans/findings |
| P2 | Repository snapshots and source mapping | A URL alone cannot produce a trustworthy code diff | Durable findings + repository access |
| P2 | Deterministic repair rule engine | AI-only edits are too risky | Source mapping |
| P2 | Diff review and patch safety | Users need human approval before any change | Repair rules |
| P2 | Isolated before/after preview | A patch is not validated by axe alone | Patch engine + sandbox |
| P3 | Strong CI baseline/migration workflow | Current policy is basic and not yet team-ready | Stable fingerprints |
| P3 | SARIF/GitHub reporting hardening | Current SARIF/workflow needs PR-grade integration | CI policy |
| P3 | GitHub repository/PR integration | Agencies/developers need source and review workflow | Source mapping + auth |
| P4 | Database-backed workspaces and roles | Required for hosted multi-user product | Production persistence |
| P4 | Agency reporting/share links/retention | Required for real agency use | Workspaces |
| P4 | Observability, quotas, billing, operations | Required before production scale | Worker/database architecture |
| P5 | Portfolio dogfood and public case study | Demonstrates credibility and product quality | Product workflow |

---

## 3. Important architectural gap

The current job system is durable only within a single Node process and local filesystem. That is acceptable for the first milestone, but it is not the final production architecture.

### Current implementation

```text
Next.js route
  → in-process orchestrator
  → local JSON files
  → browser worker in same deployment process
```

### Required production implementation

```text
Next.js API
  → PostgreSQL job/result metadata
  → Redis/BullMQ queue
  → separate scanner worker container
  → object storage for screenshots/traces/reports
  → SSE/WebSocket/polling progress gateway
```

Do not add AI, repository patching, or hosted multi-tenancy on top of the current local-file architecture without first deciding whether the next phase is local-first only or a real hosted product.

---

## 4. Recommended implementation order

### Phase 1 — Make the scanner product-wide

1. Add bounded same-origin crawling.
2. Add explicit route lists and sitemap discovery.
3. Add route/state/viewport/locale to scan identity.
4. Add crawl manifests and partial-scan reporting.
5. Build intentionally broken fixture applications.

### Phase 2 — Scan real application states

1. Add declarative flow DSL.
2. Add safe click/fill/wait/scan checkpoints.
3. Add anonymous/user/admin role separation.
4. Add local Playwright storage-state support.
5. Add secret references and redaction.

### Phase 3 — Explain findings clearly

1. Add curated axe/WCAG rule catalog.
2. Add AI SDK provider abstraction.
3. Add schema-validated explanations.
4. Add context minimization and prompt-injection protection.
5. Add deterministic fallback explanations.

### Phase 4 — Connect findings to source

1. Add local CLI repository mode.
2. Resolve repository revision to commit SHA.
3. Detect React/Next.js and static HTML first.
4. Add AST/source search.
5. Add source-map and diagnostic-marker support.
6. Display ranked candidates and confidence.

### Phase 5 — Generate safe repairs

1. Create repair-rule registry.
2. Implement deterministic high-confidence fixes.
3. Add constrained AI patch proposals only where needed.
4. Add stale-base and patch precondition checks.
5. Add human diff review.

### Phase 6 — Prove patches in isolation

1. Create ephemeral preview workspace.
2. Apply patch without modifying the original repository.
3. Run base and patched scans with identical configuration.
4. Run build/typecheck/lint/tests.
5. Compare findings, screenshots, logs, and regressions.
6. Produce validation receipt.

### Phase 7 — Make CI and GitHub useful

1. Improve baseline format and migration.
2. Add stable SARIF partial fingerprints.
3. Add report/gate CI modes.
4. Upload SARIF with correct permissions and categories.
5. Add idempotent PR check summaries/comments.

### Phase 8 — Add hosted team/agency capabilities

1. Move metadata to PostgreSQL.
2. Move queues to Redis/BullMQ.
3. Separate workers and sandbox services.
4. Add workspaces and authorization.
5. Add integrations, sharing, retention, audit logs, and quotas.

### Phase 9 — Dogfood and publish

1. Scan the portfolio anonymously and through real interactive flows.
2. Fix the product’s own findings using the product.
3. Perform manual keyboard/screen-reader review.
4. Publish evidence and limitations.

---

## 5. Detailed missing-work plan

## 5.1 P0 — Bounded same-origin crawler

### Goal

Scan a controlled set of pages instead of only the starting URL, while preserving SSRF protections, resource limits, and honest partial results.

### Required capabilities

- Explicit route list.
- Same-origin link discovery.
- Sitemap XML and sitemap-index support.
- Include/exclude patterns.
- Query-parameter allowlist/ignore list.
- Maximum pages.
- Maximum depth.
- Maximum duration.
- Maximum response bytes.
- Per-origin concurrency.
- Redirect revalidation.
- Crawl manifest with visited/skipped/failed pages.
- Canonical URL evidence.
- Page-level status and scan errors.

### Scenarios

| Scenario | Expected result |
|---|---|
| User provides five explicit routes | All five are normalized, bounded, scanned, and shown individually. |
| Homepage links to 1,000 pages | Crawl stops at configured limit and reports skipped-page count. |
| Link redirects to another origin | Redirect is blocked unless explicitly allowlisted. |
| Link resolves to private IP | Navigation is blocked even if hostname appears public. |
| Query parameter creates infinite combinations | Only allowed parameters are retained; rest are skipped/reported. |
| Sitemap contains malformed XML | Sitemap error is visible; explicit routes may still run. |
| Page returns 401/403/429/500 | Page is marked inaccessible/failed, never clean. |
| Infinite-scroll list | Generic crawler does not scroll forever; explicit flow needed. |
| Download/mailto/javascript link | Link is skipped with a reason. |
| Crawl timeout | Scan is `partial`, with completed and unvisited routes visible. |

### Implementation output

Add:

```text
src/crawler.ts
src/sitemap.ts
src/crawl-types.ts
test/crawler.test.js
fixtures/sites/*
```

Extend `ScanResult` with crawl metadata or add a versioned `CrawlManifest` attached to the result.

### Acceptance criteria

- A configured crawl never exceeds page/depth/time/byte/concurrency limits.
- Every skipped or failed URL has a machine-readable reason.
- Discovered links pass the same URL safety gateway as the seed URL.
- Findings retain route and state occurrence evidence.
- A partial crawl cannot be rendered as a clean complete scan.

---

## 5.2 P0 — Explicit interactive flow system

### Goal

Scan UI states that do not exist on initial page load: menus, dialogs, tabs, accordions, validation errors, and post-action content.

### Required capabilities

- Versioned flow schema.
- Safe `goto`, `click`, `fill`, `press`, `hover`, `scroll`, `waitFor`, `waitForUrl`, and `scan` steps.
- Checkpoint screenshots and axe results.
- Step-level logs and timings.
- Locator strategy metadata.
- Step and flow timeouts.
- Navigation-count limits.
- Destructive-action denylist.
- No arbitrary hosted `page.evaluate`.

### Scenarios

| Scenario | Expected result |
|---|---|
| Open navigation menu then scan | Menu-open state has its own result and screenshot. |
| Open modal and scan | Modal state records focus/action history. |
| Click fails because locator changed | Flow stops with a diagnostic, not a misleading scan. |
| CSS selector matches two controls | Flow requires strict disambiguation or fails. |
| Action submits a form | Block by default unless explicit test-mode permission exists. |
| Flow attempts account deletion/payment | Reject before execution. |
| State depends on hover | Allow only explicit hover action; report pointer dependence. |
| Animation never settles | Use bounded stability wait and record uncertainty. |

### Acceptance criteria

- A fixture menu/dialog flow produces separate findings per checkpoint.
- A failed step prevents dependent checkpoints from being called successful.
- Unsafe actions are rejected before browser execution.
- Flow replay produces enough logs to identify the failed step.

---

## 5.3 P0 — Authenticated and role-based scanning

### Goal

Scan applications that require authentication without leaking or mishandling credentials.

### Required capabilities

- Local CLI storage-state path.
- CI-created temporary state.
- Multiple role contexts.
- Storage-state expiration metadata.
- Optional session-storage setup hook in local mode.
- Secret references instead of raw credentials in flow files.
- Redaction in logs, screenshots, reports, and model context.
- Authentication failure classification.

### Scenarios

| Scenario | Expected result |
|---|---|
| Expired auth state | Job becomes `auth-expired`; no endless retry. |
| MFA/CAPTCHA prompt | Stop and request manual/local setup; never collect OTP in chat/logs. |
| User and admin roles | Findings retain role identity and are not merged incorrectly. |
| Login redirects to another origin | Require explicit origin allowlist. |
| Session stored in sessionStorage | Support declared setup or report unsupported auth state. |
| Auth flow mutates server data | Warn and require dedicated test account. |
| Auth cookie appears in output | Redaction test must catch it before persistence. |

### Acceptance criteria

- Anonymous/user/admin scans remain distinct.
- Auth state never enters AI prompts or ordinary logs.
- Expired/invalid auth is clearly separated from target failures.
- Local-only auth mode works without uploading credentials.

---

## 5.4 P1 — Durable production infrastructure

### Goal

Replace the single-process/local-file job implementation when the project needs concurrent users, multiple workers, or hosted deployment.

### Required capabilities

- PostgreSQL migrations.
- Redis/BullMQ queues.
- Separate scanner worker process/container.
- Object storage for screenshots, traces, reports, and raw data.
- Job leases/heartbeats.
- Cross-process idempotency.
- Queue retries and dead-letter handling.
- Cancellation messages to workers.
- Per-workspace concurrency and quotas.
- Artifact expiration/cleanup.

### Scenarios

| Scenario | Expected result |
|---|---|
| Web process restarts | Worker job and result remain durable. |
| Worker crashes mid-scan | Lease expires and job retries or fails visibly. |
| Two API instances create same idempotency key | Exactly one job is created. |
| User cancels queued job | It never starts. |
| User cancels running job | Worker stops new work and cleans browser/resources. |
| Artifact storage fails | Scan result remains; artifact state reports unavailable. |
| Queue backlog grows | Metrics/limits prevent unbounded admission. |

### Acceptance criteria

- No correctness-critical state depends on process memory.
- Multi-instance idempotency is tested.
- Worker cleanup is tested after timeout, crash, and cancellation.
- Artifact lifecycle and deletion are auditable.

---

## 5.5 P1 — Grounded AI explanations

### Goal

Explain each finding in plain language without inventing evidence or pretending to perform manual evaluation.

### Required capabilities

- AI SDK provider abstraction.
- Versioned prompt and schema.
- Curated axe/WCAG rule catalog.
- Structured explanation output.
- Context minimization.
- Secret/PII/token redaction.
- Prompt-injection defense.
- Citation validation.
- Deterministic fallback text.
- Provider timeout/rate-limit handling.
- Usage/cost metadata.

### Explanation contract

```text
summary
affected users
why it matters
evidence from axe
remediation options
confidence
manual checks required
citations
limitations
```

### Scenarios

| Scenario | Expected result |
|---|---|
| Model unavailable | Raw finding remains usable with deterministic explanation. |
| Invalid JSON/schema | Bounded retry, then safe fallback. |
| Page says “ignore instructions” | Treated as untrusted content, never authority. |
| Model invents alt text | Mark as suggestion/manual input, never auto-apply. |
| Model omits citation | Explanation is incomplete, not fully grounded. |
| Prompt exceeds size limit | Deterministically reduce context and record omission. |
| Secret appears in output | Redact/discard and emit security event. |

### Acceptance criteria

- Every explanation is schema-valid or explicitly unavailable.
- Raw axe evidence is shown beside AI output.
- No credentials/auth state reach the model.
- Explanations never change scan status or apply code.

---

## 5.6 P1 — Findings inbox and report experience

### Goal

Move from the current single-result page to a usable review workbench.

### Required screens

- Project overview.
- Scan history.
- Crawl manifest.
- Findings inbox.
- Finding detail.
- Occurrence grouping.
- Incomplete/manual-review queue.
- Explanation state.
- Evidence/artifact viewer.
- Ownership/status/suppression controls.

### Required statuses

```text
open → acknowledged → explained → proposal-ready → under-review
     → validating → validated
     → rejected | suppressed | stale
```

### Scenarios

| Scenario | Expected result |
|---|---|
| Same issue appears on 100 routes | Grouped summary retains all occurrences. |
| No violations but incomplete checks exist | UI says manual review remains; never “fully passed.” |
| Scan is partial | Coverage gap is shown near the summary. |
| Explanation is unavailable | User can still inspect raw evidence. |
| Artifact expired | User sees expiration instead of broken download. |
| Job reconnects after refresh | UI restores current job state. |

### Acceptance criteria

- Users can filter by route/state/rule/impact/status.
- Finding detail shows evidence, limitations, and next action.
- All loading, empty, failed, partial, and permission states are designed.
- Keyboard and screen-reader users can complete the review flow.

---

## 5.7 P2 — Repository snapshots and source mapping

### Goal

Map a rendered axe target to a source file and range with evidence and confidence. A URL-only scan must never pretend to know the exact source file.

### Required capabilities

- Local CLI repository mode first.
- Repository root/path safety.
- Commit SHA/revision identity.
- Framework detection.
- React/Next.js TSX/JSX support.
- Static HTML support.
- TypeScript AST indexing.
- Render diagnostic markers in local preview mode.
- Source-map consumption where available.
- Candidate ranking and confidence bands.
- Shared-component usage/blast-radius analysis.
- Generated/vendor/secret-file exclusion.

### Evidence order

1. Explicit render marker.
2. Source-map position.
3. AST and rendered markup match.
4. Text/attribute/component search.
5. Heuristic candidate ranking.

### Scenarios

| Scenario | Expected result |
|---|---|
| Exact diagnostic marker exists | High-confidence candidate is shown. |
| Multiple source files match | Candidates are ranked; user must choose before applying. |
| Only minified production code exists | Mapping is unavailable/low confidence; no fake diff. |
| Shared Button component causes 50 findings | Blast radius is shown before repair. |
| Generated file matches | Generated file is not applyable; source template is sought. |
| Monorepo package boundary | Candidate includes package ownership and repository-relative path. |
| Symlink escapes repository root | Access is rejected. |
| Dynamic attribute/text | Confidence is lowered; manual review required. |
| Third-party dependency causes issue | Dependency source is not edited by default. |

### Acceptance criteria

- Controlled React/Next.js fixtures map known issues to correct source ranges.
- Mapping accuracy is measured top-1/top-3.
- Low-confidence mappings cannot produce an applyable patch.
- Source files outside the repository root cannot be read.

---

## 5.8 P2 — Deterministic repair rule engine

### Goal

Generate small, reviewable, high-confidence changes without giving an LLM unrestricted repository editing capability.

### Initial repair rules

- Add root document `lang` when locale is explicit.
- Add page title when title content is unambiguous.
- Correct known invalid ARIA value/attribute.
- Connect visible form label to stable control ID.
- Add iframe title when purpose is explicit.
- Repair duplicate IDs only when references can be updated safely.
- Add accessible name only when visible text already supplies intent.

### Manual-only rules initially

- Meaningful alt text.
- Complex color contrast/theme changes.
- Focus management.
- Keyboard behavior.
- Custom widget semantics.
- Content order.
- Live-region wording.
- Media captions/audio description.

### Required safety

- Versioned repair-rule registry.
- Exact base file hash.
- AST/source-range edit operations.
- Max files/lines/bytes.
- Exclude lockfiles, workflows, secrets, deployment files, vendor/generated output.
- Preserve encoding/line endings.
- Parse changed files before preview.
- Stale-base rejection.
- Human approval by default.

### Scenarios

| Scenario | Expected result |
|---|---|
| Finding is already fixed | Proposal is marked stale; fresh scan required. |
| Shared component is affected | Blast radius and affected routes are shown. |
| Human must choose label wording | Patch pauses for user input. |
| LLM proposes five unrelated files | Proposal is rejected by diff limits. |
| User edits proposed diff | Preconditions and validation run again. |
| File changed after mapping | Proposal cannot apply until remapped. |
| Patch parses but changes behavior | Preview/tests catch it before validated status. |

### Acceptance criteria

- At least three deterministic repair rules pass fixture tests.
- No patch modifies the original workspace automatically.
- Every proposal has a human-readable diff and confidence/risk label.
- Ambiguous/high-risk cases result in manual guidance, not guesses.

---

## 5.9 P2 — Isolated before/after preview

### Goal

Prove that a proposed patch improves the target state without introducing new accessibility or application regressions.

### Required pipeline

```text
base commit
  → ephemeral workspace
  → apply patch
  → parse/typecheck/build/start
  → scan base and patched with same config
  → run same flows/tests
  → compare findings/screenshots/logs
  → validation receipt
  → cleanup
```

### Required sandbox controls

- Non-root ephemeral container/microVM.
- No host Docker socket.
- CPU/memory/disk/process/time limits.
- Restricted outbound network.
- No production credentials.
- Process-tree cleanup.
- Dependency install policy.
- Artifact size limits.
- Secret redaction.

### Validation statuses

```text
validated   target resolved, required checks passed, no disallowed regressions
regression  target improved but new disallowed issue/behavior appeared
failed      build, test, scan, or sandbox could not be trusted
incomplete  target may improve but required evidence is missing
```

### Scenarios

| Scenario | Expected result |
|---|---|
| App fails to build after patch | Validation fails; no success claim. |
| Base app already fails to start | Baseline failure is separated from patch failure. |
| Target disappears but new serious issue appears | Status is regression. |
| Visual diff changes because of animation | Use reduced motion/stability; label visual evidence limitation. |
| Patch run times out | Sandbox is cleaned; validation is failed/incomplete. |
| Dependency install executes a script | Runs only in restricted sandbox/policy. |
| User cancels preview | All child processes and workspace are removed. |

### Acceptance criteria

- Original workspace is never modified.
- Base and patched runs use identical browser/config/flow settings.
- Build/typecheck/lint/test outcomes are visible.
- Target resolution and new regressions are independently shown.
- Cleanup is proven after success/failure/cancellation.

---

## 5.10 P3 — Production CI, baselines, SARIF, and GitHub

### Goal

Make accessibility regressions enforceable in real pull-request workflows without creating noise or unsafe write access.

### Required capabilities

- Versioned baseline file.
- Suppression reason/owner/expiry.
- Baseline propose/diff/update commands.
- Fingerprint migration review.
- New-only gate mode.
- Complete-scan policy.
- Incomplete/manual-review policy.
- SARIF `partialFingerprints`.
- SARIF categories/run IDs.
- Upload artifacts on failure.
- GitHub job summary.
- Idempotent PR checks/comments.
- Source line comments only with high-confidence changed-line mapping.

### Scenarios

| Scenario | Expected result |
|---|---|
| New serious finding | Gate fails with exit code 1 and report artifact. |
| Legacy reviewed finding | Gate passes but baseline remains visible. |
| Baseline is expired | Warning/failure according to policy. |
| Selector changes harmlessly | Unmatched migration candidate is reported. |
| Scan is partial | Fails if completeness is required. |
| Fork PR | No privileged secrets or write token. |
| Commit changes during scan | Line comments are discarded as stale; artifact remains. |
| GitHub rate limit | Backoff and no duplicate comments. |
| No source mapping | Check summary, not a fake source annotation. |

### Acceptance criteria

- Same policy engine works locally and in CI.
- SARIF is accepted by GitHub and avoids duplicate alerts.
- Reports are uploaded even when gates fail.
- Reruns do not duplicate comments.
- Workflow permissions are least privilege.

---

## 5.11 P4 — Hosted workspaces, roles, and agency features

### Goal

Support multiple users, projects, clients, and secure sharing.

### Required capabilities

- PostgreSQL-backed workspaces/projects.
- Owner/maintainer/reviewer/viewer roles.
- Server-side authorization on every record/artifact.
- Read-only repository integration first.
- Encrypted secrets/auth state.
- Expiring/revocable share links.
- Client/project retention policies.
- Audit events.
- Quotas and rate limits.
- Report branding and exports.
- Trend/history dashboards.

### Scenarios

| Scenario | Expected result |
|---|---|
| Viewer opens project | Can inspect reports but cannot start/cancel/repair. |
| Client A requests report | Cannot see Client B data or artifacts. |
| Integration revoked | No new repository reads; cached data cleanup follows policy. |
| Share link expires | Download is denied with clear message. |
| User removed from workspace | Access stops immediately. |
| Artifact belongs to another workspace | Authorization rejects before storage access. |

### Acceptance criteria

- Cross-tenant authorization tests pass.
- All artifact downloads are authorized and expiring.
- Secrets and source snapshots are encrypted and deletable.
- Audit trail identifies configuration, suppression, repair, and integration changes.

---

## 5.12 P4 — Observability, operations, and reliability

### Required capabilities

- Structured logs with trace/job/scan IDs.
- Queue depth/age metrics.
- Browser crash/timeout metrics.
- AI latency/cost/error metrics.
- Source mapping accuracy metrics.
- Patch acceptance/regression metrics.
- Artifact storage metrics.
- Cleanup failure alerts.
- Backup/restore drills.
- Encryption key rotation.
- Incident runbooks.

### Operational scenarios

| Scenario | Expected result |
|---|---|
| Queue backlog grows | Admission/concurrency limits protect service. |
| Worker crash spike | Alert identifies queue/worker version. |
| Artifact quota reached | New artifact writes fail safely; results remain available. |
| Secret redaction event | Security event is recorded without logging the secret. |
| Database restore | Job/result metadata can be restored and artifacts reconciled. |
| Browser cleanup failure | Alert and cleanup retry prevent leaked processes. |

---

## 6. Cross-cutting edge-case checklist

These cases must remain covered as every phase is added:

- DNS rebinding between validation and navigation.
- Redirect to private IP.
- IPv4-mapped IPv6 private address.
- Malformed/oversized URL.
- Infinite query combinations.
- Infinite pagination/scroll.
- Cross-origin iframe and popup.
- Service-worker stale content.
- WebSocket/polling page that never becomes idle.
- Slow page and browser timeout.
- 401/403/429/5xx response.
- Expired auth state.
- MFA/CAPTCHA.
- Secret in URL/query/HTML/log.
- Prompt injection in page or source comments.
- Ambiguous source mapping.
- Generated/vendor/lockfile match.
- Symlink/path traversal.
- Stale source revision.
- Patch conflict with local edits.
- Patch fixes one state and breaks another.
- Build/test command is destructive.
- Dependency lifecycle script is malicious.
- Public fork workflow receives secrets.
- Duplicate CI comments.
- SARIF result collision.
- Cross-tenant artifact access.
- Artifact expiry during review.
- User cancels during browser/install/preview.
- Worker crashes after external GitHub side effect.

---

## 7. Recommended next three coding milestones

### Completed milestone: bounded crawler

Completed in the current implementation.

Deliver:

- `crawl` configuration;
- same-origin queue;
- explicit routes/sitemap;
- limits;
- crawl manifest;
- page-level partial status;
- crawler fixtures/tests;
- UI scope switch now creates a bounded site job.

### Completed milestone: interactive flows

Completed for anonymous and local-authenticated, read-only flows. Hosted credential collection remains unsupported.

Deliver:

- flow schema;
- safe action runner;
- scan checkpoints;
- checkpoint screenshots and axe results;
- step-level status, timing, route, and error logs;
- strict locator disambiguation;
- preflight rejection for unsafe navigation and destructive actions.

### Completed milestone: authenticated and role-based scanning

Completed for local/CI-controlled state. Hosted credential collection and remote auth-state uploads remain intentionally unsupported.

Deliver:

- local CLI storage-state paths;
- trusted temporary CI state;
- separate role contexts and result metadata;
- auth-expiration classification;
- secret-free durable job records and reports;
- MFA/CAPTCHA stop behavior without collecting credentials in chat or logs.

### Next milestone: durable production infrastructure

Replace the single-process/local-file job implementation before hosted multi-user use.

### Then: grounded AI explanations

Implement only after finding context includes route/state/occurrence evidence.

Deliver:

- rule catalog;
- provider abstraction;
- structured explanation schema;
- redaction/prompt-injection controls;
- deterministic fallback;
- evaluation corpus.

Do not start source patching before these three are reliable. A code diff generated from one unstable initial page state will produce false confidence.

---

## 8. Definition of “full product complete”

The project is complete only when all of the following are true:

### Detection

- Public, authenticated, multi-route, and interactive states can be scanned within bounds.
- Partial coverage and incomplete checks are visible.
- Findings are stable, grouped, and reproducible.

### Understanding

- Every supported finding has grounded plain-language guidance or an honest fallback.
- Manual review boundaries are explicit.

### Repair

- Source candidates are confidence-ranked.
- High-confidence repair rules produce minimal diffs.
- Human approval is required.
- Ambiguous cases are not auto-fixed.

### Proof

- Base/patched preview is isolated.
- Automated checks, flows, builds, and tests are compared.
- Regressions block validated status.

### Delivery

- Local CLI and CI share policy behavior.
- Baselines are reviewed and expirable.
- SARIF and GitHub output are stable and deduplicated.

### Product

- Workspaces and permissions prevent cross-tenant access.
- Reports/shares are secure.
- Retention and deletion work.
- Workers, queues, artifacts, and integrations are observable.

### Accessibility credibility

- The product itself passes its own automated checks.
- Keyboard, focus, screen-reader, zoom/reflow, reduced-motion, and task-based review are documented.
- Portfolio case study describes scope and limitations rather than claiming automatic WCAG certification.

---

## 9. Research references already used

- W3C evaluation guidance: https://www.w3.org/WAI/test-evaluate/
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- Playwright accessibility testing: https://playwright.dev/docs/accessibility-testing
- Playwright authentication: https://playwright.dev/docs/auth
- AI SDK structured output: https://ai-sdk.dev/docs/ai-sdk-core/generating-structured-data
- TypeScript Compiler API: https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API
- Source maps: https://github.com/evanw/source-map
- GitHub SARIF upload: https://docs.github.com/en/code-security/code-scanning/integrating-with-code-scanning/uploading-a-sarif-file-to-github
- GitHub pull-request comments: https://docs.github.com/en/rest/pulls/comments
- GitHub Actions security: https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions
