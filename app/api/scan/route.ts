import { NextResponse } from 'next/server';
import { scanPage } from '../../../dist/playwright-scanner.js';
import type { BrowserName } from '../../../dist/playwright-scanner.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const allowedBrowsers = new Set<BrowserName>(['chromium', 'firefox', 'webkit']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function POST(request: Request) {
  try {
    const contentLength = Number(request.headers.get('content-length') ?? 0);
    if (contentLength > 16_384) {
      return NextResponse.json({ error: 'The scan request is too large.' }, { status: 413 });
    }
    const body: unknown = await request.json();
    if (!isRecord(body) || typeof body.url !== 'string') {
      return NextResponse.json({ error: 'A URL is required.' }, { status: 400 });
    }

    const url = body.url.trim();
    if (url.length > 2048) {
      return NextResponse.json({ error: 'The URL is too long.' }, { status: 400 });
    }
    const browser = typeof body.browser === 'string' && allowedBrowsers.has(body.browser as BrowserName)
      ? body.browser as BrowserName
      : 'chromium';
    const tags = Array.isArray(body.tags) && body.tags.every((tag) => typeof tag === 'string')
      ? body.tags.slice(0, 20).filter((tag) => tag.length <= 80) as string[]
      : ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

    const result = await scanPage({
      url,
      browser,
      tags,
      timeoutMs: 30_000,
      urlPolicy: { allowHttp: process.env.ALLOW_HTTP_SCANS === 'true' },
    });
    return NextResponse.json(result, { status: result.status === 'failed' ? 422 : 200 });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'The scan request could not be completed.' },
      { status: 400 },
    );
  }
}
