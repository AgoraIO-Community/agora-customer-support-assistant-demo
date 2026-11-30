import { isDocumentationFacet } from './support-documentation';

export const AGORA_DOCS_ENDPOINT = 'https://mcp.agora.io';
export const AGORA_DOCS_INDEX = 'docs_portal_en';

let cachedFacets: { values: readonly string[]; expiresAt: number } | undefined;
let pendingFacets: Promise<readonly string[]> | undefined;

export function getDocumentationFacets(): Promise<readonly string[]> {
  if (cachedFacets && cachedFacets.expiresAt > Date.now()) {
    return Promise.resolve(cachedFacets.values);
  }
  pendingFacets ??= loadDocumentationFacets().then(values => {
    cachedFacets = { values, expiresAt: Date.now() + (values.length ? 300_000 : 15_000) };
    return values;
  }).finally(() => { pendingFacets = undefined; });
  return pendingFacets;
}

async function loadDocumentationFacets(): Promise<string[]> {
  try {
    const response = await fetch(AGORA_DOCS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      signal: AbortSignal.timeout(2000),
      cache: 'no-store',
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'algolia_search_for_facet_values',
          arguments: {
            indexName: AGORA_DOCS_INDEX,
            facetName: 'product',
            maxFacetHits: 100,
            sessionId: crypto.randomUUID(),
            userIntent: 'Read the available documentation product facets.',
          },
        },
      }),
    });
    if (!response.ok) return [];
    const raw = await response.text();
    const event = raw.split('\n').find(line => line.startsWith('data: '));
    const envelope = JSON.parse(event?.slice(6) ?? raw);
    const content = envelope.result?.content?.find((item: { type?: string }) => item.type === 'text');
    if (envelope.error || envelope.result?.isError || typeof content?.text !== 'string') return [];
    const { facetHits } = JSON.parse(content.text);
    if (!Array.isArray(facetHits)) return [];
    return [...new Set(facetHits.map((hit: { value?: unknown } | null) => hit?.value).filter(isDocumentationFacet))];
  } catch {
    return [];
  }
}
