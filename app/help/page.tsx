"use client";

import { useMemo, useState } from "react";
import Icon, { type IconName } from "../components/Icon";

interface QAItem {
  id: string;
  category: "start" | "config" | "report" | "auth" | "privacy";
  categoryLabel: string;
  question: string;
  summary: string;
  answer: React.ReactNode;
}

const QA_ITEMS: QAItem[] = [
  {
    id: "getting-started-run-scan",
    category: "start",
    categoryLabel: "Getting Started",
    question: "How do I run my first accessibility audit?",
    summary: "Enter any reachable URL in the scan rail, select your conformance level, and click Run accessibility scan.",
    answer: (
      <div className="qa-body-content">
        <p>Running an audit takes three simple steps:</p>
        <ol className="qa-steps">
          <li>
            <strong>Specify Target URL:</strong> Enter the full address (e.g. <code>https://example.com</code>). HTTPS is used by default for safety.
          </li>
          <li>
            <strong>Select Conformance Level:</strong> Choose between <strong>WCAG A</strong> (fundamental blockers), <strong>WCAG AA</strong> (standard recommended regulatory target), or <strong>WCAG AAA</strong> (enhanced accessibility).
          </li>
          <li>
            <strong>Choose Audit Scope:</strong> Pick <em>Single page</em> for one URL, <em>Site sample</em> to automatically crawl up to 10 same-origin pages, or <em>Interactive flow</em> to test dynamic scripted UI states.
          </li>
          <li>
            Click <strong className="qa-mint-text">Run accessibility scan</strong>. Live progress streams to the console and your report renders the moment testing concludes.
          </li>
        </ol>
      </div>
    ),
  },
  {
    id: "scope-differences",
    category: "start",
    categoryLabel: "Getting Started",
    question: "What is the difference between Single Page, Site Sample, and Interactive Flow?",
    summary: "Single Page tests one URL; Site Sample crawls linked pages; Interactive Flow clicks and tests scripted states.",
    answer: (
      <div className="qa-body-content">
        <div className="qa-table-wrap">
          <table className="qa-table">
            <thead>
              <tr>
                <th>Scope</th>
                <th>Best Used For</th>
                <th>Coverage Limit</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><strong>Single page</strong></td>
                <td>Landing pages, articles, single forms, or standalone components.</td>
                <td>1 rendered page state.</td>
              </tr>
              <tr>
                <td><strong>Site sample</strong></td>
                <td>Broad websites, blogs, and marketing sites to uncover systemic design flaws.</td>
                <td>Up to 10 same-origin discovered pages (respects robots.txt and avoids destructive actions).</td>
              </tr>
              <tr>
                <td><strong>Interactive flow</strong></td>
                <td>Modals, multi-step checkouts, tabbed interfaces, dropdowns, and dynamic SPAs.</td>
                <td>Scripted step sequence with dedicated checkpoint scans at key UI states.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    ),
  },
  {
    id: "wcag-levels-explained",
    category: "start",
    categoryLabel: "Getting Started",
    question: "Which WCAG level should I select (A vs AA vs AAA)?",
    summary: "WCAG AA is the legal and industry standard for nearly all public and enterprise web applications.",
    answer: (
      <div className="qa-body-content">
        <ul className="qa-bullet-list">
          <li>
            <strong>Level A (Basic):</strong> Eliminates the most severe barriers (e.g., missing form labels, missing alt text, keyboard traps). If a site fails Level A, assistive technology users typically cannot complete core tasks.
          </li>
          <li>
            <strong>Level AA (Recommended Industry Standard):</strong> Adds critical checks for color contrast (4.5:1 for standard text, 3:1 for large text), content reflow at 400% zoom, target sizing, and error suggestions. This is the legal target for ADA, Section 508, and European EN 301 549 compliance.
          </li>
          <li>
            <strong>Level AAA (Enhanced):</strong> Applies the strictest automated criteria, including enhanced 7:1 color contrast. Note: Pure automated tools cannot certify 100% AAA compliance because some criteria require human editorial review.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: "browser-engine-selection",
    category: "config",
    categoryLabel: "Settings & Configuration",
    question: "How do I choose between Chromium, Firefox, and WebKit browser engines?",
    summary: "Expand Advanced options in the scan rail to select the rendering engine that matches your user base.",
    answer: (
      <div className="qa-body-content">
        <p>In the <strong>Advanced options</strong> panel, open the <strong>Browser engine</strong> dropdown:</p>
        <ul className="qa-bullet-list">
          <li>
            <strong>Chromium (Default):</strong> Matches Google Chrome, Microsoft Edge, and modern Opera. Best for standard CI/CD pipelines and fastest scanning speed.
          </li>
          <li>
            <strong>Firefox:</strong> Runs Mozilla Firefox Gecko engine. Great for catching font-rendering and subgrid rendering quirks.
          </li>
          <li>
            <strong>WebKit:</strong> Evaluates your markup with Apple Safari's engine. Crucial for verifying iOS and macOS Safari specific behaviors, form controls, and CSS styling.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: "authenticated-scans-setup",
    category: "auth",
    categoryLabel: "Authenticated & Local Scans",
    question: "How do I audit pages behind a login wall (Authenticated Scans)?",
    summary: "Use a local Playwright storage-state JSON file to audit private user dashboards safely.",
    answer: (
      <div className="qa-body-content">
        <p>To audit authenticated applications without ever passing plaintext passwords through the browser:</p>
        <ol className="qa-steps">
          <li>
            <strong>Generate a storage-state file:</strong> Run Playwright CLI or a script to log in once and save session cookies/tokens:
            <pre className="qa-code-pre">
              <code>npx playwright codegen --save-storage=trusted-auth/user.json https://example.com/login</code>
            </pre>
          </li>
          <li>
            <strong>Set Server Permission:</strong> Ensure the environment variable <code>ALLOW_LOCAL_AUTH_STATE=true</code> is enabled on the server.
          </li>
          <li>
            <strong>Configure Advanced Options in Scan Setup:</strong>
            <ul className="qa-sub-list">
              <li><strong>Storage-state path:</strong> Absolute or relative path (e.g. <code>C:\trusted-auth\user.json</code>).</li>
              <li><strong>Allowed root:</strong> The safe parent directory (e.g. <code>C:\trusted-auth</code>) preventing directory traversal.</li>
              <li><strong>Role identity:</strong> A stable name for this session profile (e.g. <code>admin</code> or <code>member</code>).</li>
            </ul>
          </li>
          <li>
            The browser engine mounts your cookies and storage safely in-memory during the scan and drops them upon completion.
          </li>
        </ol>
      </div>
    ),
  },
  {
    id: "interactive-flow-json",
    category: "config",
    categoryLabel: "Settings & Configuration",
    question: "How do I create and structure an Interactive Flow definition?",
    summary: "Provide a JSON specification with safe actions like goto, click, fill, hover, waitFor, and scan checkpoints.",
    answer: (
      <div className="qa-body-content">
        <p>When selecting the <strong>Interactive flow</strong> scope, provide a version 1 JSON object. Destructive actions and arbitrary scripts are blocked for safety:</p>
        <pre className="qa-code-pre">
          <code>{`{
  "id": "checkout-dialog-audit",
  "version": 1,
  "steps": [
    { "type": "goto", "url": "https://example.com/shop" },
    { "type": "scan", "stateId": "catalog-view" },
    { "type": "click", "selector": "#open-cart-modal" },
    { "type": "waitFor", "selector": "[role='dialog']" },
    { "type": "scan", "stateId": "cart-modal-open" }
  ]
}`}</code>
        </pre>
        <p>Each <code>scan</code> step records an independent checkpoint, pinpointing barriers that only surface after specific user interactions.</p>
      </div>
    ),
  },
  {
    id: "local-http-scans",
    category: "auth",
    categoryLabel: "Authenticated & Local Scans",
    question: "Can I audit localhost, 127.0.0.1, or private development servers?",
    summary: "Yes! Enable ALLOW_HTTP_SCANS=true on the server to permit local HTTP development fixtures.",
    answer: (
      <div className="qa-body-content">
        <p>By default, external scans enforce HTTPS and block private IP address ranges to prevent Server-Side Request Forgery (SSRF). To audit local test servers during development:</p>
        <p>Start the server with the environment flag:</p>
        <pre className="qa-code-pre">
          <code>$env:ALLOW_HTTP_SCANS="true"; node node_modules/next/dist/bin/next start</code>
        </pre>
        <p>This allows scanning <code>http://localhost:3000</code>, <code>http://127.0.0.1:3010</code>, <code>5173</code>, <code>8080</code>, and other standard dev ports.</p>
      </div>
    ),
  },
  {
    id: "understanding-findings-structure",
    category: "report",
    categoryLabel: "Reviewing Audit Reports",
    question: "How are findings structured and what is Rule-Grouping?",
    summary: "Findings are grouped by rule rather than repeating hundreds of duplicate cards, keeping reports clear and actionable.",
    answer: (
      <div className="qa-body-content">
        <p>Legacy audit tools spit out hundreds of disconnected errors for the same repeated issue (e.g., 50 missing image alt attributes across a product grid). Accessibility Repair Agent groups these intelligently:</p>
        <ul className="qa-bullet-list">
          <li><strong>One Rule Card:</strong> Each failing WCAG / axe-core rule (e.g., <code>color-contrast</code> or <code>button-name</code>) gets a single dedicated card.</li>
          <li><strong>Consolidated Element Count:</strong> The header shows total affected elements across all scanned routes.</li>
          <li><strong>Evidence Disclosure:</strong> Expand <em>Affected elements</em> to inspect specific CSS selectors, state IDs, routes, and verbatim HTML code snippets for each occurrence.</li>
          <li><strong>How to Fix Guidance:</strong> Every card provides step-by-step developer remediation guidance and links to official W3C / Deque documentation.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "severity-impact-levels",
    category: "report",
    categoryLabel: "Reviewing Audit Reports",
    question: "How should our engineering team prioritize Critical, Serious, Moderate, and Minor impacts?",
    summary: "Prioritize Critical and Serious first, as they represent complete barriers for assistive technology users.",
    answer: (
      <div className="qa-body-content">
        <div className="qa-severity-grid">
          <div className="qa-sev-card qa-sev-critical">
            <strong>Critical</strong>
            <p>Total showstopper. Screen reader or keyboard-only users cannot perceive or interact with the feature (e.g. unlabeled icon-only checkout buttons, inaccessible modal traps).</p>
          </div>
          <div className="qa-sev-card qa-sev-serious">
            <strong>Serious</strong>
            <p>Severe barrier with arduous workarounds (e.g. illegible color contrast on body text, form inputs missing visible label associations).</p>
          </div>
          <div className="qa-sev-card qa-sev-moderate">
            <strong>Moderate</strong>
            <p>Usability barrier causing friction or confusion (e.g. skipped heading levels like h1 to h4, generic link texts like "click here").</p>
          </div>
          <div className="qa-sev-card qa-sev-minor">
            <strong>Minor</strong>
            <p>Refinement or best-practice issue with low user friction (e.g. duplicate landmarks or minor attribute redundancy).</p>
          </div>
        </div>
      </div>
    ),
  },
  {
    id: "manual-review-meaning",
    category: "report",
    categoryLabel: "Reviewing Audit Reports",
    question: "What is 'Manual Review' and why is it separated from Automated Findings?",
    summary: "Automated rules catch 30-50% of WCAG. Manual checks flag ambiguous elements requiring human judgment.",
    answer: (
      <div className="qa-body-content">
        <p>No automated tool can verify 100% of WCAG criteria. For example:</p>
        <ul className="qa-bullet-list">
          <li>An image may have <code>alt="image 1"</code>. An automated script verifies an alt attribute exists, but only a human can determine if the text accurately conveys the image's purpose.</li>
          <li>Complex CSS background gradients or background images where text contrast varies across the canvas.</li>
          <li>Natural tab order, logical visual layout, and video audio description appropriateness.</li>
        </ul>
        <p>The <strong>Manual Review</strong> section isolates these items so you know exactly which elements need a quick human check, preserving an honest compliance boundary.</p>
      </div>
    ),
  },
  {
    id: "filter-toolbar-guide",
    category: "report",
    categoryLabel: "Reviewing Audit Reports",
    question: "How do I filter findings and use the active filter chips?",
    summary: "Filter by Impact, Route, or Search text without layout shifts, and remove individual filters via chips.",
    answer: (
      <div className="qa-body-content">
        <p>The findings toolbar allows multi-dimensional filtering:</p>
        <ul className="qa-bullet-list">
          <li><strong>Impact Filter:</strong> Isolate only <em>Critical</em> or <em>Serious</em> findings to prioritize sprint tasks.</li>
          <li><strong>Route Filter:</strong> For multi-page site crawls, filter findings to a single URL route.</li>
          <li><strong>Instant Search:</strong> Search by rule name (e.g. <code>contrast</code>), selector, or HTML tag.</li>
          <li><strong>Active Chips Bar:</strong> Active filters display as removable pills below the toolbar. Click the <code>✕</code> on any chip to remove that constraint individually, or click <strong>Clear all</strong> to reset.</li>
        </ul>
      </div>
    ),
  },
  {
    id: "export-formats-guide",
    category: "report",
    categoryLabel: "Reviewing Audit Reports",
    question: "What export formats are available and what are their use cases?",
    summary: "Download Markdown (.md), standalone HTML (.html), structured JSON (.json), or SARIF (.sarif).",
    answer: (
      <div className="qa-body-content">
        <ul className="qa-bullet-list">
          <li>
            <strong>Markdown (.md):</strong> Formatted with GitHub-flavored markdown tables and code blocks. Ready to paste directly into GitHub Issues, PR summaries, Jira tickets, or Linear issues.
          </li>
          <li>
            <strong>Standalone HTML (.html):</strong> Self-contained offline report with full styling. Ideal for emailing stakeholders, clients, or auditing auditors without needing app access.
          </li>
          <li>
            <strong>JSON (.json):</strong> Complete programmatic schema with raw metadata, element node selectors, rule tags, and bounding occurrences for custom data pipelines.
          </li>
          <li>
            <strong>SARIF (.sarif):</strong> Static Analysis Results Interchange Format. Upload directly into GitHub Code Scanning alerts, GitLab CI, or Azure DevOps security dashboards.
          </li>
        </ul>
      </div>
    ),
  },
  {
    id: "privacy-local-guarantee",
    category: "privacy",
    categoryLabel: "Security & Privacy",
    question: "Is any page content or authentication credentials sent to external servers?",
    summary: "No. Everything runs strictly on your local machine with zero external telemetry or cloud uploads.",
    answer: (
      <div className="qa-body-content">
        <p>
          Accessibility Repair Agent enforces a <strong>strict local-only runtime boundary</strong>. All browser automation executes via local Playwright binaries on this machine. Evaluated DOM trees, storage tokens, form inputs, and rule results are processed in-memory and never sent to external AI or telemetry cloud servers.
        </p>
      </div>
    ),
  },
];

export default function HelpPage() {
  const [activeCategory, setActiveCategory] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set(["getting-started-run-scan", "understanding-findings-structure"]));

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(QA_ITEMS.map((item) => item.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return QA_ITEMS.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.question.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [activeCategory, searchQuery]);

  return (
    <div className="app-shell">
      {/* Topbar */}
      <header className="topbar">
        <div className="topbar-brand">
          <a href="/" className="topbar-brand-link">
            <img
              src="/logo.webp"
              alt="Accessible Audit Shield logo"
              className="brand-logo"
              width={40}
              height={40}
            />
            <div className="topbar-title">
              <h1>Accessibility Repair Agent</h1>
              <p>Documentation & Help Center</p>
            </div>
          </a>
        </div>

        <div className="topbar-actions">
          <a href="/" className="topbar-link topbar-link--primary" aria-label="Launch Scanner">
            <Icon name="scan" size={15} />
            <span className="topbar-link-text">Launch Scanner</span>
          </a>
        </div>
      </header>

      {/* Main Container */}
      <main className="help-container">
        {/* Hero Section */}
        <section className="help-hero">
          <span className="help-hero-badge">
            <Icon name="help" size={14} />
            <span>Knowledge Base & Q&A</span>
          </span>
          <h2 className="help-hero-title">How can we help you audit and repair web accessibility?</h2>
          <p className="help-hero-sub">
            Clear guides, setting customizations, and professional answers for running WCAG audits and resolving barriers.
          </p>

          {/* Search Bar */}
          <div className="help-search-box">
            <Icon name="search" size={18} className="help-search-icon" />
            <input
              id="help-search-input"
              type="search"
              aria-label="Search guides and documentation"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guides (e.g. authentication, WCAG AA, export SARIF, filters)..."
              className="help-search-input"
            />
            {searchQuery ? (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearchQuery("")}
                title="Clear search"
                aria-label="Clear search"
              >
                <Icon name="close" size={14} />
              </button>
            ) : null}
          </div>
        </section>

        {/* When searching, show search summary banner and hide workflow cards so results appear at the very top */}
        {searchQuery.trim() ? (
          <div className="search-active-banner" role="status" aria-live="polite">
            <div className="search-active-info">
              <Icon name="search" size={15} />
              <span>
                Found <strong>{filteredItems.length}</strong> guide{filteredItems.length === 1 ? "" : "s"} matching &ldquo;{searchQuery.trim()}&rdquo;
              </span>
            </div>
            <button
              type="button"
              className="clear-search-pill"
              onClick={() => setSearchQuery("")}
              aria-label="Clear search filter"
            >
              <Icon name="close" size={12} />
              <span>Clear search</span>
            </button>
          </div>
        ) : (
          /* 3-Step Workflow Cards shown on default view */
          <section className="help-workflow-section" aria-labelledby="workflow-title">
            <h3 id="workflow-title" className="sr-only">How it works</h3>
            <div className="help-workflow-grid">
              <div className="workflow-card">
                <span className="workflow-step-num" aria-hidden="true">01</span>
                <div className="workflow-card-head">
                  <Icon name="sliders" size={18} />
                  <h4>Configure Target</h4>
                </div>
                <p>
                  Enter your target URL, choose your conformance baseline (WCAG A, AA, or AAA), and select Single Page, Site Sample, or Flow.
                </p>
              </div>

              <div className="workflow-card">
                <span className="workflow-step-num" aria-hidden="true">02</span>
                <div className="workflow-card-head">
                  <Icon name="play" size={18} />
                  <h4>Automated Engine</h4>
                </div>
                <p>
                  Playwright launches Chromium, Firefox, or WebKit in a local sandbox. Axe-core analyzes the rendered DOM with zero telemetry.
                </p>
              </div>

              <div className="workflow-card">
                <span className="workflow-step-num" aria-hidden="true">03</span>
                <div className="workflow-card-head">
                  <Icon name="wrench" size={18} />
                  <h4>Inspect & Remediate</h4>
                </div>
                <p>
                  Review rule-grouped finding cards with verbatim HTML snippets, filter by impact or route, and export to Markdown, HTML, JSON, or SARIF.
                </p>
              </div>
            </div>
          </section>
        )}

        {/* Q&A Section */}
        <section className="qa-section" aria-labelledby="qa-section-title">
          <div className="qa-section-header">
            <div>
              <h3 id="qa-section-title" className="qa-section-title">Frequently Asked Questions & Guides</h3>
              <p className="qa-section-sub">
                Showing {filteredItems.length} topic{filteredItems.length === 1 ? "" : "s"}
                {activeCategory !== "all" ? ` in ${activeCategory}` : ""}
              </p>
            </div>

            <div className="qa-header-actions">
              <button type="button" className="qa-text-btn" onClick={expandAll}>
                Expand all
              </button>
              <span className="qa-divider">·</span>
              <button type="button" className="qa-text-btn" onClick={collapseAll}>
                Collapse all
              </button>
            </div>
          </div>

          {/* Category Filter Pills */}
          <div className="qa-category-pills" role="tablist" aria-label="Filter questions by category">
            {[
              { id: "all", label: "All Questions" },
              { id: "start", label: "🚀 Getting Started" },
              { id: "config", label: "⚙️ Settings & Configuration" },
              { id: "report", label: "📊 Reviewing Reports" },
              { id: "auth", label: "🔐 Authenticated & Local Scans" },
              { id: "privacy", label: "🛡️ Privacy & Security" },
            ].map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={activeCategory === cat.id}
                className={`qa-category-pill ${activeCategory === cat.id ? "is-active" : ""}`}
                onClick={() => setActiveCategory(cat.id)}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Accordion List */}
          <div className="qa-accordion-list">
            {filteredItems.length === 0 ? (
              <div className="empty-panel" role="status">
                <span className="empty-panel-icon" aria-hidden="true">
                  <Icon name="search" size={20} />
                </span>
                <div>
                  <strong>No questions matched your search</strong>
                  <p>Try searching with a different term or resetting the category filter.</p>
                  <button
                    type="button"
                    className="button button--secondary button--sm empty-reset-btn"
                    onClick={() => {
                      setSearchQuery("");
                      setActiveCategory("all");
                    }}
                  >
                    Clear search and show all
                  </button>
                </div>
              </div>
            ) : (
              filteredItems.map((item) => {
                const isSearching = searchQuery.trim().length > 0;
                const isOpen = isSearching || expandedIds.has(item.id);
                return (
                  <article key={item.id} className={`qa-card ${isOpen ? "is-open" : ""}`}>
                    <button
                      type="button"
                      className="qa-card-trigger"
                      aria-expanded={isOpen}
                      onClick={() => toggleExpand(item.id)}
                    >
                      <div className="qa-trigger-left">
                        <span className="qa-category-badge">{item.categoryLabel}</span>
                        <h4 className="qa-question-text">{item.question}</h4>
                        <p className="qa-summary-text">{item.summary}</p>
                      </div>
                      <span className={`qa-chevron ${isOpen ? "qa-chevron--open" : ""}`} aria-hidden="true">
                        <Icon name="chevron-down" size={16} />
                      </span>
                    </button>

                    {isOpen ? <div className="qa-answer-body">{item.answer}</div> : null}
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* Footer CTA */}
        <section className="help-footer-cta">
          <div className="help-cta-content">
            <img
              src="/logo.webp"
              alt="Accessible Audit Shield logo"
              className="cta-logo"
              width={56}
              height={56}
            />
            <h3>Ready to test your application?</h3>
            <p>
              Run deterministic accessibility audits locally with Playwright and axe-core. Uncover actionable barriers in seconds.
            </p>
            <a href="/" className="cta-button help-cta-btn">
              <Icon name="play" size={16} />
              <span>Go to Scanner</span>
            </a>
          </div>
        </section>
      </main>
    </div>
  );
}
