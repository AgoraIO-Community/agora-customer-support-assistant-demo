import { AGORA_DOCS_ENDPOINT, AGORA_DOCS_INDEX } from '@/lib/agent-tools';
import {
  isDocumentationFacet, matchDocumentation,
  productOverviewQuery, quickstartQuery, type DocumentationResult,
} from '@/lib/support-documentation';

type SearchInput = Partial<Record<'query' | 'code' | 'product' | 'operation' | 'quickstart' | 'overview' | 'integration' | 'refined' | 'platform', unknown>>;

export async function searchSupportDocumentation(body: SearchInput | null, expandScope = false) {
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
  const quickstart = body?.quickstart === true && !code && !operation;
  const terms = new Set(query.toLowerCase().match(/[a-z0-9_-]+/g) ?? []);
  const search = operation && !terms.has(operation.toLowerCase()) ? query + ' ' + operation : query;
  const productFilter = requestedProduct ? { facet_product: [requestedProduct] } : {};
  // Discover the capability across products before narrowing a refinement.
  const discoverIntegration = body?.integration === true && body?.refined !== true && !code && !operation;
  const featureTerms = body?.integration === true && !code && !operation
    ? search.replace(/\b(?:agora|app|application|sdk|integration|steps|guide)\b/gi, ' ').replace(/\s+/g, ' ').trim()
    : search;
  const queries = quickstart
    ? [{ query: quickstartQuery(search) }]
    : [{ query: featureTerms || search, ...(discoverIntegration ? {} : productFilter) }];
  if (body?.integration === true && body.refined === true && requestedProduct && !code && !operation
    && !quickstart && search.toLowerCase() !== 'quickstart') {
    // Include service setup alongside the specific operation in the same MCP call.
    queries.push({ query: 'quickstart', ...productFilter });
  }
  if (expandScope && requestedProduct) {
    if (quickstart) queries.push({ query: 'quickstart', ...productFilter });
    if (!queries.some(q => q.query === search && !('facet_product' in q))) queries.push({ query: search });
  }
  const codeTerms = code.replace(/^-/, '') + ' SDK error codes';
  if (code && codeTerms.toLowerCase() !== search.toLowerCase()) queries.push({ query: codeTerms, ...productFilter });
  if (requestedProduct && body?.overview === true && !code && !quickstart) queries.push({ query: '', ...productFilter });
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
            hitsPerPage: 16,
            attributesToRetrieve: ['title', 'url', 'section', 'content', 'product', 'platform'],
          },
        },
      }),
    });
    return response.ok ? matchDocumentation(await response.text(), code, quickstart, isDocumentationFacet(body?.platform) ? body.platform : undefined) : { status: 'unavailable' };
  }
  let result: DocumentationResult;
  try {
    result = await searchDocs(queries);
  } catch {
    result = { status: 'unavailable' };
  }
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
