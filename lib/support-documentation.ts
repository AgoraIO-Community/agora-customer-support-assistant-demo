import { localArgumentSchema, toolFields } from './support-tools';
export type SupportDocument = { product?: string; title: string; href: string; section: string; excerpt: string };
export type DocumentationResult =
  | { status: 'matched'; documents: SupportDocument[] }
  | { status: 'no_match' | 'unavailable' };

export function isDocumentationFacet(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_-]{0,79}$/.test(value);
}

function documentationWords(value: string): string {
  return (value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');
}

export function productOverviewQuery(product: string): string {
  return product.replaceAll('-', ' ') + ' overview';
}


export function quickstartQuery(query: string): string {
  const terms = documentationWords(query).split(' ').filter(word =>
    !['how', 'to', 'do', 'i', 'build', 'create', 'make', 'set', 'up', 'a', 'an', 'the', 'agora', 'quickstart', 'getting', 'started', 'guide'].includes(word));
  return [...terms, 'quickstart'].join(' ');
}

const restPathParameter = /(?<=\/)\{([a-z][a-z0-9_]*)\}(?=\/|[\s.,)`]|$)/gi;

export function speakableDocumentationText(text: string): string {
  return text.replace(restPathParameter, (_, parameter: string) =>
    parameter.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^appid$/i, 'app ID'));
}

export const supportResponseFormat = (products: readonly string[], localTools = false) => ({
  type: 'json_schema',
  json_schema: {
    name: 'agora_support_decision',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', description: 'Search immediately when the caller identifies a feature to add. Discover the official service yourself. Ask only if different caller goals would materially change the search.', enum: ['search', 'correct', 'ask', 'reply', 'answer', 'redirect', 'offer_handoff', 'wait', ...(localTools ? Object.keys(toolFields) : [])] },
        ...(localTools ? { arguments: localArgumentSchema } : {}),
        query: {
          type: ['string', 'null'],
          description: 'Two to five index terms: capability and platform, without conversational filler. In a service facet use a short operation or quickstart. Use the existing product only if it owns that capability. Null for other decisions. Use with correct when the caller rejects the last supplied sources.',
        },
        request: { type: ['string', 'null'], description: 'The caller’s complete documentation request, resolved from conversation context. Only for search or correct.' },
        evidence: { type: ['string', 'null'], description: 'Quote the words in the latest caller utterance that express the request, follow-up, or answer to your question. Only for search or correct.' },
        platform: { type: ['string', 'null'], description: 'Caller platform, e.g. web, ios, android, or react-native, in lowercase. Preserve it from earlier turns; null when unspecified.' },
        integration: { type: ['boolean', 'null'], description: 'True when adding a capability to an existing app. False for unrelated lookup types. Null outside search or correct.' },
        product: { type: ['string', 'null'], enum: [...products, null], description: 'Service providing the requested capability. Do not select a facet solely because the caller uses that SDK. Null when uncertain.' },
        overview: { type: ['boolean', 'null'], description: 'True for the product documentation entry point without a specific operation or issue. Only for search or correct.' },
        quickstart: { type: ['boolean', 'null'], description: 'True for general first-time setup or building an app from scratch. Use the product, platform and quickstart as query. False for a specific vendor, feature or REST operation.' },
        newIssue: { type: ['boolean', 'null'], description: 'True for a different support problem, false for the same problem, and null outside a search.' },
        code: { type: ['string', 'null'], description: 'Exact numeric error code for an error lookup, otherwise null.' },
        text: { type: ['string', 'null'], description: 'Spoken reply (1 to 1000 characters), null for search or correct. For follow_up the browser supplies the confirmation. Avoid links, URLs, code fences and braces except documented REST path parameters in a sourced answer. Put citations only in references.' },
        references: { type: 'array', items: { type: 'integer' }, description: 'Document numbers for answer. For correct, specify numbers the caller rejected if known, or leave empty to reject the last cited set. Empty for other actions.' },
        quotes: {
          type: 'array',
          items: { type: 'string' },
          description: 'One verbatim supporting quote from each cited excerpt, in the same order as references. Empty except for answer.',
        },
        caseDetails: { type: ['string', 'null'], description: 'Case details marker after a failed lookup or for follow_up, otherwise null.' },
      },
      required: ['action', ...(localTools ? ['arguments'] : []), 'query', 'request', 'evidence', 'platform', 'integration', 'product', 'overview', 'quickstart', 'newIssue', 'code', 'text', 'references', 'quotes', 'caseDetails'],
    },
  },
});

export const DOC_RESULT_PREFIX = 'Application documentation result: ';

export function matchDocumentation(raw: string, code = '', quickstart = false, platform = ''): DocumentationResult {
  try {
    const event = raw.split('\n').find(line => line.startsWith('data: '));
    const envelope = JSON.parse(event?.slice(6) ?? raw);
    if (envelope.error || envelope.result?.isError) return { status: 'unavailable' };
    const content = envelope.result?.content?.find((item: { type?: string }) => item.type === 'text');
    const reply = JSON.parse(content?.text ?? '{}');
    if (!Array.isArray(reply.hits)) return { status: 'unavailable' };
    const documents = new Map<string, SupportDocument>();
    const numericCode = /^-?\d{1,8}$/.test(code) ? code.replace(/^-/, '') : '';
    const exactCode = numericCode ? new RegExp('^\\s*(?:\\|\\s*)?`?-?' + numericCode + '`?(?:\\s*\\|\\s*|[ \\t]*[–:][ \\t]*|[ \\t]+)(?=[A-Za-z])') : undefined;
    for (const hit of reply.hits) {
      if (typeof hit?.url !== 'string' || typeof hit.title !== 'string' || typeof hit.content !== 'string') continue;
      if (platform && Array.isArray(hit.platform) && hit.platform.length && !hit.platform.includes(platform)) continue;
      let url: URL;
      try {
        url = new URL(hit.url, 'https://docs.agora.io');
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' || url.username || url.password || url.port
        || !['docs.agora.io', 'api-ref.agora.io'].includes(url.hostname) || !/^\/(?:en\/)?[^/]/.test(url.pathname)
        || url.pathname === '/en/' || url.pathname === '/en') continue;
      if (quickstart && !/quick[ -]?start|get(?:ting)?[ -]started|first[ -](?:app|project)/i.test(hit.title + ' ' + url.pathname)) continue;
      const lines = hit.content.split('\n');
      const codeIndex = exactCode ? lines.findIndex((line: string) => exactCode.test(line)
        || line.trim().replace(/^`|`$/g, '').replace(/^-/, '') === numericCode) : -1;
      const line = codeIndex >= 0 ? lines[codeIndex] : '';
      const definition = exactCode && line
        ? (exactCode.test(line) ? line.replace(exactCode, '') : (lines[codeIndex + 1] ?? ''))
          .replace(/[|`*]+/g, '').trim()
        : '';
      if (exactCode && !/^[A-Za-z]/.test(definition)) continue;
      const excerpt = (definition ? 'Error reference entry ' + line.trim() + (exactCode?.test(line) ? '' : ': ' + definition) : hit.content).slice(0, 790)
        .replace(/https?:\/\/[^\s<>{}]+/gi, '').trim();
      if (!excerpt) continue;
      const section = typeof hit.section === 'string' ? hit.section.slice(0, 140) : '';
      const existing = documents.get(url.href);
      if (existing) {
        // The index splits headings and body paragraphs into separate hits.
        if (existing.excerpt === existing.section || existing.excerpt === existing.title) {
          if (excerpt !== section && excerpt !== hit.title) {
            existing.section = section;
            existing.excerpt = excerpt;
          }
        } else if (excerpt !== section && excerpt !== hit.title && !existing.excerpt.includes(excerpt)) {
          const passage = section && section !== existing.section ? section + '\n' + excerpt : excerpt;
          existing.excerpt = (existing.excerpt + '\n\n' + passage).slice(0, 1600);
        }
      } else if (documents.size < 3) {
        documents.set(url.href, { title: hit.title.slice(0, 100), href: url.href, section, excerpt, ...(isDocumentationFacet(hit.product) ? { product: hit.product } : {}) });
      }
    }
    return documents.size ? { status: 'matched', documents: [...documents.values()] } : { status: 'no_match' };
  } catch {
    return { status: 'unavailable' };
  }
}

export type DocumentationSearch = ({ action: 'search' } | { action: 'correct' }) & {
  query: string; request: string; evidence: string;
  platform?: string; integration?: boolean; product?: string; overview?: boolean; quickstart?: boolean; code?: string; newIssue?: boolean; rejectedReferences?: number[];
};

export function hasCallerEvidence(text: string, evidence: string): boolean {
  const quote = documentationWords(evidence);
  return Boolean(quote) && ` ${documentationWords(text)} `.includes(` ${quote} `);
}

export function searchUsesClarification(text: string, query: string): boolean {
  const answer = documentationWords(text);
  return Boolean(answer) && answer.split(' ').length <= 4 && hasCallerEvidence(query, answer);
}

export type SupportDecision =
  | DocumentationSearch
  | { action: 'ask' | 'redirect' | 'follow_up'; text: string; caseDetails?: string }
  | { action: 'reply'; text: string }
  | { action: 'answer'; text: string; references: number[]; quotes: string[] };

export function readSupportDecision(text: string): SupportDecision | undefined {
  try {
    const value = JSON.parse(text);
    if (value?.action === 'offer_handoff') return { action: 'ask', text: 'Would you like me to hand this issue to a simulated human support queue?' };
    const product = isDocumentationFacet(value?.product) ? value.product : undefined;
    const query = typeof value?.query === 'string' ? value.query.trim() : '';
    const search = query || (value?.overview === true && product ? productOverviewQuery(product) : '');
    if ((value?.action === 'search' || value?.action === 'correct') && search && search.length <= 180 && !/[{}\r\n]/.test(search)
      && typeof value.request === 'string' && value.request.trim() && value.request.length <= 300
      && typeof value.evidence === 'string' && value.evidence.trim() && value.evidence.length <= 300
      && (value.product == null || isDocumentationFacet(value.product))
      && (value.code == null || (typeof value.code === 'string' && /^-?\d{1,8}$/.test(value.code)))) {
      return {
        action: value.action,
        query: search,
        ...(value.action === 'correct' && Array.isArray(value.references) && value.references.every(Number.isSafeInteger)
          ? { rejectedReferences: value.references as number[] } : {}),
        request: value.request.trim(),
        evidence: value.evidence.trim(),
        ...(isDocumentationFacet(value.platform) ? { platform: value.platform } : {}),
        ...(typeof value.integration === 'boolean' ? { integration: value.integration } : {}),
        ...(product ? { product } : {}),
        ...(typeof value.overview === 'boolean' ? { overview: value.overview } : {}),
        ...(typeof value.quickstart === 'boolean' ? { quickstart: value.quickstart } : {}),
        ...(value.code ? { code: value.code } : {}),
        ...(typeof value.newIssue === 'boolean' ? { newIssue: value.newIssue } : {}),
      };
    }
    // The browser owns the follow-up confirmation and does not speak Agent text here.
    if (value?.action === 'follow_up' && value.text === null) {
      return { action: 'follow_up', text: '', caseDetails: typeof value.caseDetails === 'string' ? value.caseDetails : undefined };
    }
    if (typeof value?.text !== 'string' || !value.text.trim() || value.text.length > 1000) return;
    const sourced = value.action === 'answer';
    // A sourced answer can repeat an inline SDK invocation from the excerpt.
    // Read the method name; keep URLs, fences and application markers invalid.
    const rawText = value.text.trim();
    if (/https?:\/\/|\x60{3}|\{(?:DOC|CASE)\|/i.test(rawText)) return;
    const spoken = sourced
      ? rawText.replace(/\x60([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+)\([^\x60\r\n]*\);?\x60/g, '$1')
      : rawText;
    const validatedText = sourced ? speakableDocumentationText(spoken) : spoken;
    if (/[{}]/.test(validatedText)) return;
    if (sourced && Array.isArray(value.references)
      && value.references.length > 0 && value.references.length <= 3 && value.references.every(Number.isSafeInteger)) {
      const quotes = Array.isArray(value.quotes) && value.quotes.every((quote: unknown) => typeof quote === 'string')
        ? value.quotes as string[] : [];
      return { action: 'answer', text: spoken, references: value.references, quotes };
    }
    if (value.action === 'reply') return { action: 'reply', text: spoken };
    if (value.action === 'ask') {
      return { action: 'ask', text: spoken, caseDetails: typeof value.caseDetails === 'string' ? value.caseDetails : undefined };
    }
    if (value.action === 'redirect') return { action: 'redirect', text: spoken };
    if (value.action === 'follow_up') {
      return { action: 'follow_up', text: spoken, caseDetails: typeof value.caseDetails === 'string' ? value.caseDetails : undefined };
    }
  } catch {
    // Incomplete or invalid generated decisions cannot start an application action.
  }
}

export function documentationKey(href: string): string {
  const url = new URL(href);
  url.hash = '';
  return url.href;
}

export function resolveGroundedSources(
  decision: Extract<SupportDecision, { action: 'answer' }>,
  documents: ReadonlyMap<number, SupportDocument>,
  overview = false,
): SupportDocument[] | undefined {
  const { references, quotes } = decision;
  if (!references.length || !quotes.length || new Set(references).size !== references.length) return;
  if (references.length > 1 && quotes.length !== references.length) return;
  const normalize = (text: string) => text.trim().replace(/\s+/g, ' ');
  const sources: SupportDocument[] = [];
  for (const [index, reference] of references.entries()) {
    const source = documents.get(reference);
    if (!source) return;
    const excerpt = normalize(source.excerpt);
    const title = normalize(source.title);
    const sourceQuotes = references.length === 1 ? quotes : [quotes[index]];
    for (const rawQuote of sourceQuotes) {
      const quote = normalize(rawQuote).replace(/^["“](.+)["”]$/, '$1').trim();
      if (quote.length < 12 || !(excerpt.includes(quote) || (overview && quote === title))) return;
    }
    sources.push(source);
  }
  return sources;
}

export function refineDocumentationSearch(previous: DocumentationSearch, next: DocumentationSearch): DocumentationSearch | undefined {
  // Integration discovery runs across facets. A setup refinement may scope
  // the same words to the service identified in the actual search results.
  const query = previous.integration && next.quickstart ? 'quickstart' : next.query;
  const product = next.product;
  if (documentationWords(query) === documentationWords(previous.query) && product === previous.product
    && !(previous.integration && product)) return;
  return { ...previous, query, product };
}

export function correctDocumentationSearch(
  previous: DocumentationSearch, next: DocumentationSearch,
  citedSources: ReadonlyMap<number, SupportDocument>, excluded: ReadonlySet<string>,
) {
  const rejected = next.rejectedReferences ?? [];
  const specificSources = rejected.flatMap(reference => {
    const source = citedSources.get(reference);
    return source ? [source] : [];
  });
  const sourcesToExclude = specificSources.length ? specificSources : citedSources.values();
  const excludedLinks = new Set(excluded);
  for (const source of sourcesToExclude) excludedLinks.add(documentationKey(source.href));
  const search = refineDocumentationSearch(previous, next) ?? previous;
  return { search: { ...search, evidence: next.evidence }, excludedLinks };
}

export function documentationCandidates(result: DocumentationResult, excluded: ReadonlySet<string>) {
  return result.status === 'matched'
    ? result.documents.filter(document => !excluded.has(documentationKey(document.href)))
    : [];
}

export function documentationSourceContext(reference: number, source: SupportDocument) {
  // Offer short, verbatim prose independently of adjacent code blocks. The
  // browser still checks the selected quote against the full source excerpt.
  const quoteOptions = source.excerpt.split(/\n+|(?<=[.!?])\s+(?=[A-Z])/)
    .map(line => line.trim())
    .filter(line => line.length >= 12 && line.length <= 250 && !/[{}]/.test(line))
    .slice(0, 8);
  return {
    reference, product: source.product, title: source.title, path: new URL(source.href).pathname,
    section: source.section, excerpt: source.excerpt, quoteOptions,
  };
}

export function findProductOverview(search: DocumentationSearch, candidates: SupportDocument[]): SupportDocument | undefined {
  if (!search.overview || !search.product) return;
  const matching = candidates.filter(source =>
    /\boverview\b/i.test(source.title)
    && new URL(source.href).pathname.split('/').filter(Boolean).at(-1) === search.product);
  return matching.length === 1 ? matching[0] : undefined;
}
