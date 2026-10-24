import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * DEPRECATED — superseded by the durable job system at POST /api/scans.
 *
 * The middleware layer returns 410 Gone before this handler is reached.
 * This handler is a last-resort guard for cases where middleware is bypassed
 * (e.g. direct route invocation in integration tests).
 */
export async function POST(_request: Request) {
  return NextResponse.json(
    {
      error:
        'This endpoint is disabled. Use POST /api/scans to create a durable scan job.',
    },
    { status: 410 },
  );
}
