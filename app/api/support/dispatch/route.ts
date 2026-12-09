import { sendToolRequest, signSupport, supportSession } from '@/lib/support-dispatch';
import { validCall } from '@/lib/support-tools';

export async function POST(req: Request) {
  const session = supportSession(req.headers.get('authorization')?.replace(/^Bearer /, ''));
  if (!session) return Response.json({ error: 'Expired support session.' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const operation = body?.operation;
  if (!validCall(body) || typeof operation !== 'string' || !/^[\w:.-]{1,160}$/.test(operation)) {
    return Response.json({ error: 'Invalid named tool call.' }, { status: 400 });
  }
  const call = { name: body.name, arguments: body.arguments };
  const request = signSupport({ ...session, call, operation });
  try {
    await sendToolRequest(session.uid, { object: 'support.tool', channel: session.channel, request, operation });
    return Response.json({ status: 'pending', operation, instruction: 'Wait for the application tool result. Do not report completion or call again.' });
  } catch {
    return Response.json({ status: 'delivery_unconfirmed', operation, message: 'Delivery unconfirmed. Check the ticket before retrying.' });
  }
}
