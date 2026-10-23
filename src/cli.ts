#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluatePolicy } from './policy.js';
import { scanPage, type BrowserName } from './playwright-scanner.js';
import { crawlSite } from './crawler.js';
import type { AuthStateOptions } from './auth-state.js';
import type { PolicyDefinition } from './types.js';
import { renderHtmlReport, renderMarkdownReport, renderSarifReport } from './reports.js';

type Arguments = {
  url: string | undefined;
  out: string | undefined;
  policy: string | undefined;
  browser: BrowserName;
  tags: string[];
  format: 'json' | 'markdown' | 'html' | 'sarif';
  scope: 'page' | 'site';
  maxPages: number;
  maxDepth: number;
  allowHttp: boolean;
  authState: string | undefined;
  authRoot: string | undefined;
  role: string | undefined;
  authExpiresAt: string | undefined;
  sessionStorage: string | undefined;
  help: boolean;
};

function parseArguments(argv: readonly string[]): Arguments {
  const result: Arguments = { url: undefined, out: undefined, policy: undefined, browser: 'chromium', tags: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], format: 'json', scope: 'page', maxPages: 25, maxDepth: 3, allowHttp: false, authState: undefined, authRoot: undefined, role: undefined, authExpiresAt: undefined, sessionStorage: undefined, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === '--help' || argument === '-h') result.help = true;
    else if (argument === '--allow-http') result.allowHttp = true;
    else if (argument === '--url') result.url = argv[++index];
    else if (argument === '--out') result.out = argv[++index];
    else if (argument === '--policy') result.policy = argv[++index];
    else if (argument === '--browser' && argv[index + 1] && ['chromium', 'firefox', 'webkit'].includes(argv[index + 1]!)) result.browser = argv[++index] as BrowserName;
    else if (argument === '--tags' && argv[index + 1]) result.tags = argv[++index]!.split(',').map((tag) => tag.trim()).filter(Boolean);
    else if (argument === '--format' && argv[index + 1] && ['json', 'markdown', 'html', 'sarif'].includes(argv[index + 1]!)) result.format = argv[++index] as Arguments['format'];
    else if (argument === '--scope' && argv[index + 1] && ['page', 'site'].includes(argv[index + 1]!)) result.scope = argv[++index] as Arguments['scope'];
    else if (argument === '--max-pages' && argv[index + 1]) result.maxPages = Number(argv[++index]);
    else if (argument === '--max-depth' && argv[index + 1]) result.maxDepth = Number(argv[++index]);
    else if (argument === '--auth-state' && argv[index + 1]) result.authState = argv[++index];
    else if (argument === '--auth-root' && argv[index + 1]) result.authRoot = argv[++index];
    else if (argument === '--role' && argv[index + 1]) result.role = argv[++index];
    else if (argument === '--auth-expires-at' && argv[index + 1]) result.authExpiresAt = argv[++index];
    else if (argument === '--session-storage' && argv[index + 1]) result.sessionStorage = argv[++index];
    else throw new Error(`Unknown or incomplete argument: ${argument}`);
  }
  return result;
}

function printHelp(): void {
  process.stdout.write(`Accessibility Repair Agent CLI\n\nUsage:\n  accessibility-repair --url https://example.com [options]\n\nOptions:\n  --url <url>             URL to scan (required)\n  --scope <name>          page (default) or bounded site\n  --max-pages <n>         Site crawl page limit (default 25)\n  --max-depth <n>         Site crawl depth limit (default 3)\n  --out <file>            Write the report to a file\n  --policy <file>         Read a JSON policy and evaluate the result\n  --browser <name>        chromium (default), firefox, or webkit\n  --tags <csv>            axe tags, comma-separated\n  --format <name>         json (default), markdown, html, or sarif\n  --allow-http            Allow HTTP for trusted local fixtures\n  --auth-state <file>     Local Playwright storage-state JSON file\n  --auth-root <dir>       Absolute root containing the auth-state file\n  --role <id>             Stable role identity (for example user or admin)\n  --auth-expires-at <t>   Optional auth-state expiry timestamp\n  --session-storage <f>   JSON file with declarative sessionStorage entries\n  --help                  Show this help\n`);
}

async function loadPolicy(path: string | undefined): Promise<PolicyDefinition> {
  if (!path) return {};
  const content = await readFile(path, 'utf8');
  const parsed: unknown = JSON.parse(content);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('Policy must be a JSON object.');
  return parsed as PolicyDefinition;
}

function summary(result: Awaited<ReturnType<typeof scanPage>>, evaluation: ReturnType<typeof evaluatePolicy>): string {
  return [
    `Scan ${result.status}: ${result.target}`,
    `Pages: ${result.pages.length} | Violations: ${result.violations.length} | Incomplete: ${result.incomplete.length}`,
    `Policy: ${evaluation.status} (exit ${evaluation.exitCode})`,
    ...evaluation.failures.map((failure) => `FAIL ${failure.message}`),
    ...evaluation.warnings.map((warning) => `WARN ${warning.message}`),
  ].join('\n');
}

export async function runCli(argv: readonly string[] = process.argv.slice(2)): Promise<number> {
  const args = parseArguments(argv);
  if (args.help) {
    printHelp();
    return 0;
  }
  if (!args.url) throw new Error('--url is required.');
  if (!Number.isInteger(args.maxPages) || args.maxPages < 1 || args.maxPages > 1000) throw new Error('--max-pages must be an integer between 1 and 1000.');
  if (!Number.isInteger(args.maxDepth) || args.maxDepth < 0 || args.maxDepth > 20) throw new Error('--max-depth must be an integer between 0 and 20.');
  const urlPolicy = {
    allowHttp: args.allowHttp,
    allowLocalhost: args.allowHttp,
    allowedPorts: args.allowHttp ? [80, 443, 3000, 3001, 3010, 3011, 4000, 5000, 5173, 8000, 8080, 8081] : [443],
  };
  if (args.authState && !args.authRoot) throw new Error('--auth-root is required with --auth-state.');
  let sessionStorage: AuthStateOptions['sessionStorage'] | undefined;
  if (args.sessionStorage) {
    const parsed: unknown = JSON.parse(await readFile(args.sessionStorage, 'utf8'));
    if (!Array.isArray(parsed)) throw new Error('--session-storage must contain a JSON array.');
    sessionStorage = parsed as AuthStateOptions['sessionStorage'];
  }
  const authState: AuthStateOptions | undefined = args.authState
    ? { storageState: args.authState, allowedLocalRoot: args.authRoot!, ...(args.role ? { role: args.role } : {}), ...(args.authExpiresAt ? { expiresAt: args.authExpiresAt } : {}), ...(sessionStorage ? { sessionStorage } : {}) }
    : args.role || args.authExpiresAt || sessionStorage
      ? { ...(args.role ? { role: args.role } : {}), ...(args.authExpiresAt ? { expiresAt: args.authExpiresAt } : {}), ...(sessionStorage ? { sessionStorage } : {}) }
      : undefined;
  const result = args.scope === 'site'
    ? await crawlSite({ startUrls: [args.url], linkDiscovery: 'all', maxPages: args.maxPages, maxDepth: args.maxDepth, browser: args.browser, tags: args.tags, urlPolicy, ...(authState ? { authState } : {}) })
    : await scanPage({ url: args.url, browser: args.browser, tags: args.tags, urlPolicy, ...(authState ? { authState } : {}) });
  const policy = await loadPolicy(args.policy);
  const evaluation = evaluatePolicy(result, policy);
  process.stdout.write(`${summary(result, evaluation)}\n`);
  if (args.out) {
    const content = args.format === 'markdown'
      ? renderMarkdownReport(result, evaluation)
      : args.format === 'html'
        ? renderHtmlReport(result, evaluation)
        : args.format === 'sarif'
          ? renderSarifReport(result)
          : `${JSON.stringify({ result, policy: evaluation }, null, 2)}\n`;
    await writeFile(args.out, content, 'utf8');
  }
  return evaluation.exitCode;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  runCli().then((code) => { process.exitCode = code; }).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 2;
  });
}
