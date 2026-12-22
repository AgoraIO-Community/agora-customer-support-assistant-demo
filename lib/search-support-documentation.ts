import { AGORA_DOCS_ENDPOINT, AGORA_DOCS_INDEX, getDocumentationFacets } from '@/lib/agent-tools';
import {
  isDocumentationFacet, matchDocumentation,
  productOverviewQuery, quickstartQuery, type DocumentationResult,
} from '@/lib/support-documentation';

type SearchInput = Partial<Record<'query' | 'request' | 'alternate' | 'productName' | 'code' | 'product' | 'operation' | 'quickstart' | 'overview' | 'platform', unknown>>;

export async function searchSupportDocumentation(body: SearchInput | null) {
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
  const alternate = typeof body?.alternate === 'string' ? body.alternate.trim() : '';
  const productName = typeof body?.productName === 'string' ? body.productName.trim() : '';
  if (productName.length > 100 || alternate.length > 100 || /https?:\/\/|[\r\n]|\b[a-f0-9]{32,}\b/i.test(productName + ' ' + alternate)) {
    return Response.json({ error: 'Use a public product name.' }, { status: 400 });
  }
  const quickstart = body?.quickstart === true && !code && !operation;
  const task = quickstart ? quickstartQuery(query) : query;
  const languageName = query.match(/\b(?:spanish|english|french|german|japanese|chinese|arabic)\b/i)?.[0];
  const languageQuestion = !code && !operation
    && /\b(?:speech|transcription|translation|stt)\b/i.test(query)
    && /\b(?:languages?|spanish|english|french|german|japanese|chinese|arabic)\b/i.test(query);
  const operationTerms = operation && !task.toLowerCase().includes(operation.toLowerCase()) ? task + ' ' + operation : task;
  const scopedTerms = productName && !operationTerms.toLowerCase().includes(productName.toLowerCase())
    ? productName + ' ' + operationTerms : operationTerms;
  // One invalid facet rejects the whole MCP batch, including its unfiltered query.
  const facet = requestedProduct && (await getDocumentationFacets()).includes(requestedProduct) ? requestedProduct : undefined;
  const queries: { query: string; facet_product?: string[] }[] = [{ query: scopedTerms }];
  if (facet) queries.push({ query: operationTerms, facet_product: [facet] });
  if (alternate && !operation && !code && alternate.toLowerCase() !== task.toLowerCase()) queries.push({ query: alternate });
  if (productName && !facet && scopedTerms !== task) queries.push({ query: task });
  if (code) queries.push({ query: code.replace(/^-/, '') + ' SDK error codes' });
  // Language capability questions often rank API operations above the
  // authoritative language table. Keep the page-title phrase in the same
  // search so the answer can cite the official supported-languages reference.
  if (!code && !operation && /\blanguages?\b/i.test(query)
    && /\b(?:speech|transcription|translation|stt)\b/i.test(query)
    && !queries.some(item => item.query.toLowerCase() === 'supported languages')) {
    queries.push({ query: 'supported languages' });
  }
  if (facet && body?.overview === true) queries.push({ query: '', facet_product: [facet] });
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
            attributesToRetrieve: ['title', 'url', 'section', 'content', 'product', 'platform', 'breadcrumbs'],
          },
        },
      }),
    });
    if (!response.ok) return { status: 'unavailable' };
    // The natural question is used only to select excerpts from the returned hits.
    return matchDocumentation(await response.text(), code, quickstart,
      isDocumentationFacet(body?.platform) ? body.platform : undefined, productName, {
        terms: code ? [] : [query, alternate, operation, ...variations.map(variation => variation.query)],
        question: typeof body?.request === 'string' ? body.request.slice(0, 300) : '',
      });
  }
  let result: DocumentationResult;
  try {
    result = languageQuestion
      ? await searchDocs([{ query: languageName ? 'supported languages ' + languageName : 'supported languages' }])
      : await searchDocs(queries);
  } catch {
    result = { status: 'unavailable' };
  }
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
