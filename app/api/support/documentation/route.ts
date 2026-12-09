import { searchSupportDocumentation } from '@/lib/search-support-documentation';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ error: 'Cross-site lookup is unavailable' }, { status: 403 });
  }
  return searchSupportDocumentation(await request.json().catch(() => null));
}
