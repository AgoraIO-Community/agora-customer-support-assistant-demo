import { selectDocumentationPassages, type PassageQuery } from './documentation-passages';
import { localArgumentSchema, toolFields } from './support-tools';
export type SupportDocument = { product?: string; title: string; href: string; section: string; excerpt: string; breadcrumbs?: string[]; leads?: { title: string; href: string }[] };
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
        alternate: { type: ['string', 'null'], description: 'One short alternative official English term for the same task, for the initial index request. Omit product names and conversational filler.' },
        productName: { type: ['string', 'null'], description: 'Public product name and edition in the caller’s language or official English name. Do not use an index facet as the name.' },
        changedDetail: { type: ['string', 'null'], description: 'Only for a different task or material new detail: exact words from the current caller identifying that change. Null for a repeat, paraphrase or follow-up.' },
        lead: { type: ['string', 'null'], description: 'Exact linked guide title supplied in the current search evidence, only when a necessary fact is missing.' },
        request: { type: ['string', 'null'], description: 'The caller’s complete documentation request, resolved from conversation context. Only for search or correct.' },
        evidence: { type: ['string', 'null'], description: 'Quote the words in the latest caller utterance that express the request, follow-up, or answer to your question. Only for search or correct.' },
        platform: { type: ['string', 'null'], description: 'Caller platform, e.g. web, ios, android, or react-native, in lowercase. Preserve it from earlier turns; null when unspecified.' },
        integration: { type: ['boolean', 'null'], description: 'True when adding a capability to an existing app. False for unrelated lookup types. Null outside search or correct.' },
        product: { type: ['string', 'null'], enum: [...products, null], description: 'Service providing the requested capability. Do not select a facet solely because the caller uses that SDK. Null when uncertain.' },
        overview: { type: ['boolean', 'null'], description: 'True for the product documentation entry point without a specific operation or issue. Only for search or correct.' },
        quickstart: { type: ['boolean', 'null'], description: 'True for general first-time setup or building an app from scratch. Use the product, platform and quickstart as query. False for a specific vendor, feature or REST operation.' },
        newIssue: { type: ['boolean', 'null'], description: 'True for a different support problem, false for the same problem, and null outside a search.' },
        code: { type: ['string', 'null'], description: 'Exact numeric error code for an error lookup, otherwise null.' },
        text: { type: ['string', 'null'], description: 'Spoken reply, usually one or two short sentences, null for search or correct. For follow_up the browser supplies the confirmation. Avoid links, URLs, code fences and braces except documented REST path parameters in a sourced answer. Put citations only in references.' },
        exampleMethod: { type: ['string', 'null'], description: 'For a requested SDK code example only, give the concrete public method to look up in source code, using the receiver spelling typical in a sample (for example client.join). This is a search hint, never evidence. Null for other requests.' },
        snippet: { type: ['string', 'null'], description: 'Display-only code copied from the cited excerpt when the caller requests an example. Use code without fences. Null for all other decisions and before search.' },
        references: { type: 'array', items: { type: 'integer' }, description: 'Document numbers for answer. For correct, specify numbers the caller rejected if known, or leave empty to reject the last cited set. Empty for other actions.' },
        quotes: {
          type: 'array',
          items: { type: 'string' },
          description: 'One verbatim supporting quote from each cited excerpt, in the same order as references. Empty except for answer.',
        },
        caseDetails: { type: ['string', 'null'], description: 'Case details marker after a failed lookup or for follow_up, otherwise null.' },
      },
      required: ['action', ...(localTools ? ['arguments'] : []), 'query', 'alternate', 'productName', 'changedDetail', 'lead', 'request', 'evidence', 'platform', 'integration', 'product', 'overview', 'quickstart', 'newIssue', 'code', 'text', 'exampleMethod', 'snippet', 'references', 'quotes', 'caseDetails'],
    },
  },
});

export const DOC_RESULT_PREFIX = 'Application documentation result: ';

function linkedGuides(content: string, page: URL) {
  const guides = new Map<string, { title: string; href: string }>();
  for (const [, label, target] of content.matchAll(/\[([^\]\n]{3,100})\]\(([^\s)]+)\)/g)) {
    try {
      const url = new URL(target, page);
      url.hash = '';
      if (url.origin !== page.origin || !url.pathname.startsWith('/en/') || url.pathname === page.pathname) continue;
      guides.set(url.href, { title: label.trim(), href: url.href });
    } catch { /* Ignore malformed references in the index. */ }
  }
  return [...guides.values()].slice(0, 5);
}

export function matchDocumentation(raw: string, code = '', quickstart = false, platform = '', productName = '', context: PassageQuery = {}): DocumentationResult {
  try {
    const event = raw.split('\n').find(line => line.startsWith('data: '));
    const envelope = JSON.parse(event?.slice(6) ?? raw);
    if (envelope.error || envelope.result?.isError) return { status: 'unavailable' };
    const content = envelope.result?.content?.find((item: { type?: string }) => item.type === 'text');
    const reply = JSON.parse(content?.text ?? '{}');
    if (!Array.isArray(reply.hits)) return { status: 'unavailable' };
    const candidates: SupportDocument[] = [];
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
      const excerpt = (definition ? 'Error reference entry ' + line.trim() + (exactCode?.test(line) ? '' : ': ' + definition) : hit.content)
        .replace(/https?:\/\/[^\s<>{}]+/gi, '').trim();
      if (!excerpt) continue;
      const section = typeof hit.section === 'string' ? hit.section.slice(0, 140) : '';
      const document: SupportDocument = { title: hit.title.slice(0, 100), href: url.href, section, excerpt };
      if (isDocumentationFacet(hit.product)) document.product = hit.product;
      if (Array.isArray(hit.breadcrumbs)) document.breadcrumbs = hit.breadcrumbs.filter((item: unknown) => typeof item === 'string').slice(0, 8);
      const leads = linkedGuides(hit.content, url);
      if (leads.length) document.leads = leads;
      candidates.push(document);
    }
    const documents = selectDocumentationPassages(candidates, {
      ...(exactCode ? {} : context), product: productName, platform,
    });
    return documents.length ? { status: 'matched', documents } : { status: 'no_match' };
  } catch {
    return { status: 'unavailable' };
  }
}

export type DocumentationSearch = ({ action: 'search' } | { action: 'correct' }) & {
  query: string; request: string; evidence: string;
  exampleMethod?: string; productName?: string; alternate?: string; changedDetail?: string; lead?: string; platform?: string; integration?: boolean; product?: string; overview?: boolean; quickstart?: boolean; code?: string; newIssue?: boolean; rejectedReferences?: number[];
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
  | { action: 'ask' | 'redirect' | 'follow_up'; text: string; caseDetails?: string; handoffOffer?: boolean }
  | { action: 'reply'; text: string }
  | { action: 'answer'; text: string; references: number[]; quotes: string[]; snippet?: string };

export function readSupportDecision(text: string, lookupForCaller?: string): SupportDecision | undefined {
  try {
    const value = JSON.parse(text);
    // An early answer may carry usable public search terms but cite references that
    // have never been returned. Reuse only the lookup fields, discarding its claim.
    if (lookupForCaller && value?.action === 'answer' && typeof value.query === 'string' && value.query.trim()) {
      // A proposed SDK method is an index term only. It cannot verify the answer.
      const terms = new Set(documentationWords(value.query).split(' '));
      const methods = String(value.snippet || value.text || '').matchAll(/\b([A-Za-z_$][\w$]*\.([A-Za-z_$][\w$]*))\s*\(/g);
      const method = Array.from(methods).find(match => terms.has(match[2].toLowerCase()));
      if (method) {
        value.alternate = method[1];
        if (!value.exampleMethod && /\b(?:code|snippet|example|sample)\b/i.test(lookupForCaller)) value.exampleMethod = method[1];
      }
      value.action = 'search';
      value.request = lookupForCaller.slice(0, 300);
      value.evidence = lookupForCaller;
    }
    if (value?.action === 'offer_handoff') return { action: 'ask', text: 'Would you like me to hand this issue to a simulated human support queue?', handoffOffer: true };
    const product = isDocumentationFacet(value?.product) ? value.product : undefined;
    const query = typeof value?.query === 'string' ? value.query.trim() : '';
    const search = query || (value?.overview === true && product ? productOverviewQuery(product) : '');
    if ((value?.action === 'search' || value?.action === 'correct') && search && search.length <= 180 && !/[{}\r\n]/.test(search)
      && typeof value.request === 'string' && value.request.trim() && value.request.length <= 300
      && (value.product == null || isDocumentationFacet(value.product))
      && (value.code == null || (typeof value.code === 'string' && /^-?\d{1,8}$/.test(value.code)))) {
      return {
        action: value.action,
        query: search,
        ...(typeof value.exampleMethod === 'string' && /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(value.exampleMethod)
          && value.exampleMethod.length <= 100 ? { exampleMethod: value.exampleMethod } : {}),
        ...(value.action === 'correct' && Array.isArray(value.references) && value.references.every(Number.isSafeInteger)
          ? { rejectedReferences: value.references as number[] } : {}),
        request: value.request.trim(),
        evidence: typeof value.evidence === 'string' ? value.evidence.trim() : '',
        ...(typeof value.alternate === 'string' ? { alternate: value.alternate } : {}),
        ...(typeof value.productName === 'string' ? { productName: value.productName } : {}),
        ...(typeof value.changedDetail === 'string' ? { changedDetail: value.changedDetail } : {}),
        ...(typeof value.lead === 'string' ? { lead: value.lead } : {}),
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
      const snippet = typeof value.snippet === 'string' ? value.snippet.trim() : '';
      if (snippet.length > 1600 || /`{3}|\{(?:DOC|CASE)\|/i.test(snippet)) return;
      return { action: 'answer', text: spoken, references: value.references, quotes, ...(snippet ? { snippet } : {}) };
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
  const snippet = decision.snippet?.trim();
  if (snippet && !sources.some(source => normalize(source.excerpt).includes(normalize(snippet)))) return;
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
    section: source.section, breadcrumbs: source.breadcrumbs, excerpt: source.excerpt, quoteOptions, linkedGuides: source.leads?.map(lead => lead.title),
  };
}

// Display a complete SDK call copied from a matching official guide. A predicted
// identifier alone cannot create a snippet or a citation.
export function findDocumentedCall(search: Pick<DocumentationSearch, 'exampleMethod' | 'overview' | 'product'> & { action?: DocumentationSearch['action'] }, candidates: SupportDocument[]) {
  if (!search.exampleMethod || search.overview || search.action === 'correct') return;
  const guides = candidates.filter(doc => !search.product || doc.product === search.product);
  // Prefer a setup guide to a migration page, which can also show obsolete signatures.
  const ordered = [...guides].sort((a, b) => Number(/quickstart/i.test(b.title)) - Number(/quickstart/i.test(a.title)));
  for (const source of ordered) {
    for (const raw of source.excerpt.split('\n')) {
      const snippet = raw.trim();
      const statement = snippet.match(/^(?:await\s+)?([A-Za-z_$][\w$.]*)\([^;\n]*\);?$/);
      if (statement?.[1] === search.exampleMethod) return { source, snippet };
    }
  }
}

export function documentedCallSummary(title: string, method: string) {
  return 'The ' + title + ' guide shows how to call ' + method + '. The code and documentation link are in the transcript.';
}

export function findProductOverview(search: DocumentationSearch, candidates: SupportDocument[]): SupportDocument | undefined {
  if (!search.overview) return;
  const matching = candidates.filter(source =>
    /\boverview\b/i.test(source.title)
    && (!search.product || new URL(source.href).pathname.split('/').filter(Boolean).at(-1) === search.product));
  return matching[0];
}
