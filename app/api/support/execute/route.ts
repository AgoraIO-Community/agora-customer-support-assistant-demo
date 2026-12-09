import { openSupport } from '@/lib/support-dispatch';
import { validCall, executeSupportTool, type ToolCall } from '@/lib/support-tools';

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const request = openSupport(body?.request) as { local?: boolean; exp: number; channel: string; uid: string; operation: string; call: ToolCall } | undefined;
  if (!request || !(request.exp > Date.now()) || request.channel !== body.channel || request.uid !== body.uid) {
    return Response.json({ error: 'Invalid or expired tool request.' }, { status: 403 });
  }
  try {
    const call = request.local ? body.call : request.call;
    const operation = request.local ? body.operation : request.operation;
    if (!validCall(call) || typeof operation !== 'string') return Response.json({ error: 'Invalid tool call.' }, { status: 400 });
    const result = executeSupportTool(call, body.context, operation);
    return Response.json({ operation, call, result });
  } catch {
    return Response.json({ error: 'Invalid customer context.' }, { status: 400 });
  }
}
