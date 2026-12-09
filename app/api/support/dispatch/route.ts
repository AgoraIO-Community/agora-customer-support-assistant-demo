import { randomUUID } from 'node:crypto';
import { openSupport, sendToolRequest, signSupport, supportSession } from '@/lib/support-dispatch';
import { readResult, receiptCache, waitForReceipt } from '@/lib/support-receipt';
import { validCall } from '@/lib/support-tools';

export async function POST(req: Request) {
  const auth = req.headers.get('authorization') ?? '';
  if (auth.startsWith('SupportReceipt ')) {
    const request = auth.slice('SupportReceipt '.length);
    const signed = openSupport(request) as { call?: unknown; deadline?: number } | undefined;
    if (!validCall(signed?.call) || !(Number(signed?.deadline) > Date.now())) {
      return Response.json({ error: 'Receipt deadline passed.' }, { status: 410 });
    }
    const ack = await req.json().catch(() => null);
    if (typeof ack?.sealed !== 'string' || typeof ack.failed !== 'boolean') return Response.json({error:'Invalid receipt.'},{status:400});
    try { readResult(request, ack.sealed); } catch { return Response.json({error:'Invalid receipt.'},{status:400}); }
    await receiptCache(request, { sealed: ack.sealed, failed: ack.failed });
    return Response.json({ acknowledged: true });
  }
  const session = supportSession(auth.replace(/^Bearer /, ''));
  if (!session) return Response.json({ error: 'Expired support session.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const operation = body?.operation;
  if (!validCall(body) || typeof operation !== 'string' || !/^[\w:.-]{1,160}$/.test(operation)) {
    return Response.json({ error: 'Invalid named tool call.' }, { status: 400 });
  }
  const call = { name: body.name, arguments: body.arguments };
  const deadline = Math.min(session.exp, Date.now() + 12000);
  const request = signSupport({ ...session, call, operation, deadline, nonce: randomUUID() });
  try {
    await sendToolRequest(session.uid, { object: 'support.tool', channel: session.channel, request, operation, deadline });
  } catch {
    return Response.json({ status: 'delivery_unconfirmed', operation, message: 'Delivery unconfirmed. Check the ticket before retrying.' });
  }
  try {
    return Response.json({ ...await waitForReceipt(request, deadline, call), operation });
  } catch {
    return Response.json({ status: 'save_unconfirmed', operation, message: 'Could not verify the browser receipt. Check the saved ticket before retrying.' });
  }
}
