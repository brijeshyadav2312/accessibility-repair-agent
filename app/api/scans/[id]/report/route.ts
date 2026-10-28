import { NextResponse } from 'next/server';
import { getScanJobOrchestrator } from '../../../../../dist/server-scan-jobs.js';
import { evaluatePolicy } from '../../../../../dist/policy.js';
import {
  renderHtmlReport,
  renderMarkdownReport,
  renderSarifReport,
} from '../../../../../dist/reports.js';
import type { PolicyEvaluation, ScanResult } from '../../../../../dist/types.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };
type ReportFormat = 'json' | 'markdown' | 'html' | 'sarif';

const FORMATS: Record<
  ReportFormat,
  { extension: string; contentType: string; render: (result: ScanResult, policy: PolicyEvaluation) => string }
> = {
  json: {
    extension: 'json',
    contentType: 'application/json; charset=utf-8',
    render: (result, policy) => JSON.stringify({ result, policy }, null, 2),
  },
  markdown: {
    extension: 'md',
    contentType: 'text/markdown; charset=utf-8',
    render: (result, policy) => renderMarkdownReport(result, policy),
  },
  html: {
    extension: 'html',
    contentType: 'text/html; charset=utf-8',
    render: (result, policy) => renderHtmlReport(result, policy),
  },
  sarif: {
    extension: 'sarif',
    contentType: 'application/sarif+json; charset=utf-8',
    render: (result) => renderSarifReport(result),
  },
};

function parseFormat(value: string | null): ReportFormat {
  if (value === 'md') return 'markdown';
  if (value === 'json' || value === 'markdown' || value === 'html' || value === 'sarif') {
    return value;
  }
  return 'markdown';
}

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const job = await getScanJobOrchestrator().get(id);
  if (!job) {
    return NextResponse.json({ error: 'Scan job not found.' }, { status: 404 });
  }
  if (!job.result) {
    return NextResponse.json(
      { error: 'This scan has not produced a report yet.', status: job.status },
      { status: 409 }
    );
  }

  const format = parseFormat(new URL(request.url).searchParams.get('format'));
  const selected = FORMATS[format];
  const policy = evaluatePolicy(job.result);
  const body = selected.render(job.result, policy);

  return new NextResponse(body, {
    status: 200,
    headers: {
      'content-type': selected.contentType,
      'content-disposition': `attachment; filename="accessibility-report-${id}.${selected.extension}"`,
      'cache-control': 'no-store',
    },
  });
}
