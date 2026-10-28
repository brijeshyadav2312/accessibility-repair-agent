import { NextResponse } from 'next/server';
import { getScanJobOrchestrator } from '../../../dist/server-scan-jobs.js';
import type { BrowserName } from '../../../dist/playwright-scanner.js';
import { validateInteractiveFlow, type FlowDefinition } from '../../../dist/interactive-flows.js';
import type { AuthStateOptions } from '../../../dist/auth-state.js';
import { isConformanceLevel, tagsForLevel } from '../../../dist/wcag-levels.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const browsers = new Set<BrowserName>(['chromium', 'firefox', 'webkit']);
const defaultTags = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

/**
 * Read the request body up to `maxBytes` without trusting the Content-Length
 * header. Returns null if the body exceeds the limit.
 */
async function readBodyWithLimit(request: Request, maxBytes: number): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let result = '';
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return null;
    }
    result += decoder.decode(value, { stream: true });
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function authOptionsFromRequest(body: Record<string, unknown>): AuthStateOptions | undefined {
  const rawAuth = body.authState;
  if (rawAuth !== undefined) {
    if (!isRecord(rawAuth) || Object.hasOwn(rawAuth, 'storageState')) throw new Error('Raw authentication state cannot be sent to the API. Use a local authStatePath instead.');
  }
  if (Object.hasOwn(body, 'storageState')) throw new Error('Raw authentication state cannot be sent to the API.');
  const authStatePath = typeof body.authStatePath === 'string' ? body.authStatePath.trim() : '';
  const role = typeof body.role === 'string' ? body.role.trim() : undefined;
  const authExpiresAt = typeof body.authExpiresAt === 'string' || typeof body.authExpiresAt === 'number' ? body.authExpiresAt : undefined;
  const sessionStorage = body.sessionStorage;
  if (sessionStorage !== undefined) throw new Error('Raw sessionStorage values cannot be sent to the API. Supply sessionStorage through trusted local code or the CLI.');
  if (!authStatePath && !role && authExpiresAt === undefined && sessionStorage === undefined) return undefined;
  if (process.env.ALLOW_LOCAL_AUTH_STATE !== 'true') throw new Error('Local authenticated scans are disabled. Set ALLOW_LOCAL_AUTH_STATE=true for a trusted local run.');
  const allowedLocalRoot = typeof body.authStateRoot === 'string' && body.authStateRoot.trim() ? body.authStateRoot.trim() : process.env.AUTH_STATE_ROOT;
  if (!authStatePath || !allowedLocalRoot) throw new Error('Authenticated scans require authStatePath and an explicit authStateRoot (or AUTH_STATE_ROOT).');
  return {
    storageState: authStatePath,
    allowedLocalRoot,
    ...(role ? { role } : {}),
    ...(authExpiresAt === undefined ? {} : { expiresAt: authExpiresAt }),
  };
}

export async function POST(request: Request) {
  try {
    // Fixed (#40): don't trust client-supplied Content-Length — read and cap the body stream instead.
    const MAX_BYTES = 16_384;
    const rawText = await readBodyWithLimit(request, MAX_BYTES);
    if (rawText === null) {
      return NextResponse.json({ error: 'The scan request is too large.' }, { status: 413 });
    }
    let body: unknown;
    try {
      body = JSON.parse(rawText);
    } catch {
      return NextResponse.json({ error: 'The request body must be valid JSON.' }, { status: 400 });
    }
    if (!isRecord(body) || typeof body.url !== 'string' || !body.url.trim()) {
      return NextResponse.json({ error: 'A URL is required.' }, { status: 400 });
    }
    const url = body.url.trim();
    const browser = typeof body.browser === 'string' && browsers.has(body.browser as BrowserName)
      ? body.browser as BrowserName
      : 'chromium';
    // An explicit conformance level wins over raw tags so the UI and API agree
    // on exactly which WCAG rule set was evaluated.
    const level = isConformanceLevel(body.level) ? body.level : undefined;
    const tags = level
      ? tagsForLevel(level)
      : Array.isArray(body.tags) && body.tags.every((tag) => typeof tag === 'string')
        ? body.tags.slice(0, 20).filter((tag) => tag.length <= 80) as string[]
        : defaultTags;
    const scope = body.scope === 'site' ? 'site' : body.scope === 'flow' ? 'flow' : 'page';
    const authState = authOptionsFromRequest(body);
    const urlPolicy = {
      allowHttp: process.env.ALLOW_HTTP_SCANS === 'true',
      ...(process.env.ALLOW_HTTP_SCANS === 'true' ? { allowLocalhost: true } : {}),
      ...(process.env.ALLOW_HTTP_SCANS === 'true' ? { allowedPorts: [80, 443, 3000, 3001, 3010, 3011, 4000, 5000, 5173, 8000, 8080, 8081] } : {}),
    };
    const input = scope === 'site'
      ? {
          startUrls: [url],
          explicitRoutes: [],
          linkDiscovery: 'all' as const,
          maxPages: 10,
          maxDepth: 2,
          maxDurationMs: 120_000,
          maxResponseBytes: 5 * 1024 * 1024,
          concurrency: 2,
          followLinks: true,
          browser,
          tags,
           timeoutMs: 30_000,
           urlPolicy,
           ...(authState ? authState : {}),
         }
      : scope === 'flow'
        ? (() => {
            if (!isRecord(body.flow)) throw new Error('A flow definition is required for interactive scans.');
            if (Object.hasOwn(body.flow, 'authState')) throw new Error('Put local authentication options at the top level; raw auth state is not accepted in flow JSON.');
            const flow = { ...body.flow, startUrl: url, ...(authState ? { authState } : {}) };
            validateInteractiveFlow(flow);
            return { flow: flow as FlowDefinition, browser, tags, timeoutMs: 120_000, urlPolicy, ...(authState ? authState : {}) };
          })()
      : { url, browser, tags, timeoutMs: 30_000, urlPolicy, ...(authState ? authState : {}) };
    const job = await getScanJobOrchestrator().create({
      ...input,
    }, {
      idempotencyKey: request.headers.get('idempotency-key') ?? undefined,
    });
    return NextResponse.json(job, { status: 202 });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The scan job could not be created.' }, { status: 400 });
  }
}
