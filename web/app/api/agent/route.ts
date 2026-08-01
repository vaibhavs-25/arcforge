import { NextRequest } from 'next/server';
import { runAgent } from '@/lib/agent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// The agent runs a multi-step loop (LLM + tool calls); give it room on Vercel.
export const maxDuration = 60;

// POST /api/agent — run the demo agent and stream each step as Server-Sent Events.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const prompt =
    String(body.prompt ?? '').trim() ||
    "You're handling payments for my store today. Two orders just came in on Stripe — one for $50, and a big one for $9,999. Process them both.";

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: Record<string, unknown>) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
      try {
        await runAgent(prompt, emit);
      } catch (err: any) {
        emit({ type: 'error', message: err?.message ?? 'agent failed' });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
