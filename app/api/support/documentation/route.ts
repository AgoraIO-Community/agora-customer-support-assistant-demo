import { AGORA_DOCS_ENDPOINT, AGORA_DOCS_INDEX, getDocumentationFacets } from '@/lib/agent-tools';
import {
  isDocumentationFacet, matchDocumentation,
  productOverviewQuery, type DocumentationResult,
} from '@/lib/support-documentation';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') {
    return Response.json({ error: 'Cross-site lookup is unavailable' }, { status: 403 });
  }
  const body = await request.json().catch(() => null);
  const requestedProduct = isDocumentationFacet(body?.product) ? body.product : undefined;
  const rawQuery: string = typeof body?.query === 'string' ? body.query.trim() : '';
  const query = rawQuery || (requestedProduct && body?.overview === true ? productOverviewQuery(requestedProduct) : '');
  const code: string = typeof body?.code === 'string' ? body.code : '';
  const operation: string = typeof body?.operation === 'string' ? body.operation.trim() : '';
  if (body?.product != null && !requestedProduct) {
    return Response.json({ error: 'Use a known documentation product.' }, { status: 400 });
  }
  if (!query || query.length > 180 || /https?:\/\/|[\r\n]|\b[a-f0-9]{32,}\b/i.test(query) || (code && !/^-?\d{1,8}$/.test(code)) || (operation && !/^[a-z0-9_-]{1,60}$/i.test(operation))) {
    return Response.json({ error: 'Use public documentation search terms.' }, { status: 400 });
  }
  const terms = new Set(query.toLowerCase().match(/[a-z0-9_-]+/g) ?? []);
  const search = operation && !terms.has(operation.toLowerCase()) ? query + ' ' + operation : query;
  const product = requestedProduct && (await getDocumentationFacets()).includes(requestedProduct)
    ? requestedProduct : undefined;
  const productFilter = product ? { facet_product: [product] } : {};
  const queries = [{ query: search, ...productFilter }];
  const codeTerms = code.replace(/^-/, '') + ' SDK error codes';
  if (code && codeTerms.toLowerCase() !== search.toLowerCase()) queries.push({ query: codeTerms, ...productFilter });
  const signal = AbortSignal.timeout(6500);
  const sessionId = crypto.randomUUID();
  async function searchDocs(variations: typeof queries): Promise<DocumentationResult> {
    const response = await fetch(AGORA_DOCS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      signal,
      cache: 'no-store',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'algolia_search_index_' + AGORA_DOCS_INDEX,
          arguments: {
            sessionId,
            userIntent: 'Find official Agora documentation for developer support.',
            queries: variations,
            hitsPerQuery: 5,
            attributesToRetrieve: ['title', 'url', 'section', 'content'],
          },
        },
      }),
    });
    return response.ok ? matchDocumentation(await response.text(), code) : { status: 'unavailable' };
  }
  let result: DocumentationResult;
  try {
    result = await searchDocs(queries);
    if (product && result.status === 'no_match' && !signal.aborted) {
      try {
        const fallback = [{ query: search }];
        if (code && queries.length > 1) fallback.push({ query: codeTerms });
        const broaderResult = await searchDocs(fallback);
        if (broaderResult.status === 'matched') result = broaderResult;
      } catch {
        // Preserve the completed scoped result if the fallback times out.
      }
    }
  } catch {
    result = { status: 'unavailable' };
  }
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
