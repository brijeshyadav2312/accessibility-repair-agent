import { getScanJobOrchestrator } from '../../../../../dist/server-scan-jobs.js';
import { isTerminalScanJobStatus } from '../../../../../dist/scan-job-state.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params: Promise<{ id: string }> };

function encode(event: unknown): string {
  return `event: scan\ndata: ${JSON.stringify(event)}\n\n`;
}

export async function GET(request: Request, context: RouteContext) {
  const { id } = await context.params;
  const orchestrator = getScanJobOrchestrator();
  const initial = await orchestrator.get(id);
  if (!initial) return new Response(JSON.stringify({ error: 'Scan job not found.' }), { status: 404, headers: { 'content-type': 'application/json' } });

  const encoder = new TextEncoder();
  let unsubscribe: () => void = () => undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        if (keepAlive) clearInterval(keepAlive);
        unsubscribe();
        controller.close();
      };
      const send = (event: unknown) => {
        if (!closed) controller.enqueue(encoder.encode(encode(event)));
      };
      send({ type: 'snapshot', job: initial });
      unsubscribe = orchestrator.subscribe(id, (event, job) => {
        send({ type: 'event', event, job });
        if (isTerminalScanJobStatus(job.status)) close();
      }, { replay: true });
      keepAlive = setInterval(() => { if (!closed) controller.enqueue(encoder.encode(': keep-alive\n\n')); }, 15_000);
      request.signal.addEventListener('abort', close, { once: true });
      if (isTerminalScanJobStatus(initial.status)) close();
    },
    cancel() {
      if (keepAlive) clearInterval(keepAlive);
      unsubscribe();
    },
  });
  return new Response(stream, { headers: { 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'content-type': 'text/event-stream; charset=utf-8' } });
}
