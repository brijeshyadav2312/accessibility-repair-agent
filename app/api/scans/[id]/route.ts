import { NextResponse } from 'next/server';
import { getScanJobOrchestrator } from '../../../../dist/server-scan-jobs.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(_request: Request, context: RouteContext) {
  const { id } = await context.params;
  const job = await getScanJobOrchestrator().get(id);
  return job ? NextResponse.json(job) : NextResponse.json({ error: 'Scan job not found.' }, { status: 404 });
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const job = await getScanJobOrchestrator().cancel(id);
    return NextResponse.json(job);
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'The scan job could not be cancelled.' }, { status: 404 });
  }
}
