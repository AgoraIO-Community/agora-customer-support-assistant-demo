import { createReceipt } from '@/lib/support-cases';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ error: 'Use the support demo to save a case.' }, { status: 403 });
  }
  const body: unknown = await request.json().catch(() => null);
  const record = createReceipt(body, new Date());
  if (!record) {
    return Response.json({ error: 'The case or follow-up window is invalid. Please review and confirm again.' }, { status: 400 });
  }
  return Response.json({ record }, { headers: { 'Cache-Control': 'no-store' } });
}
