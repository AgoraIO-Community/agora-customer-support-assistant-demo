import { AGORA_DOCS_ENDPOINT } from '@/lib/agent-tools';
import { matchDocumentation, type DocumentationResult } from '@/lib/support-documentation';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ error: 'Cross-site lookup is unavailable' }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const query: string = typeof body?.query === 'string' ? body.query.trim() : '';
  const code: string = typeof body?.code === 'string' ? body.code : '';
  const operation: string = typeof body?.operation === 'string' ? body.operation.trim() : '';
  if (!query || query.length > 180 || /https?:\/\/|[\r\n]|\b[a-f0-9]{32,}\b/i.test(query) || (code && !/^-?\d{1,8}$/.test(code)) || (operation && !/^[a-z0-9_-]{1,60}$/i.test(operation))) {
    return Response.json({ error: 'Use public documentation search terms.' }, { status: 400 });
  }
  const terms = new Set(query.toLowerCase().match(/[a-z0-9_-]+/g) ?? []);
  const search = operation && !terms.has(operation.toLowerCase()) ? query + ' ' + operation : query;
  const product = terms.has('rtc') === terms.has('rtm') ? undefined : terms.has('rtc') ? 'rtc' : 'rtm';
  const productFilter = product ? { facet_product: [product] } : {};
  const searchTerms = product && terms.has('quickstart')
    ? search.split(/\s+/).filter(term => !['agora', product, 'sdk', 'integration'].includes(term.toLowerCase())).join(' ')
    : search;
  const queries = [{ query: searchTerms, ...productFilter }];
  const codeTerms = code.replace(/^-/, '') + ' SDK error codes';
  if (code && codeTerms.toLowerCase() !== search.toLowerCase()) queries.push({ query: codeTerms, ...productFilter });
  let result: DocumentationResult;
  try {
    const response = await fetch(AGORA_DOCS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      signal: AbortSignal.timeout(6500),
      cache: 'no-store',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'algolia_search_index_docs_portal_en',
          arguments: {
            sessionId: crypto.randomUUID(),
            userIntent: 'Find official Agora documentation for developer support.',
            queries,
            hitsPerQuery: 5,
            attributesToRetrieve: ['title', 'url', 'section', 'content'],
          },
        },
      }),
    });
    result = response.ok ? matchDocumentation(await response.text(), code) : { status: 'unavailable' };
  } catch {
    result = { status: 'unavailable' };
  }
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
