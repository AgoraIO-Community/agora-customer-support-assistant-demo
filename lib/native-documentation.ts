import { lookupDocumentationIssue, type LookupRequest } from './documentation-issue';
import { searchSupportDocumentation } from './search-support-documentation';
import { documentationKey, documentationSourceContext, documentedCallSummary, findDocumentedCall, resolveGroundedSources, type DocumentationResult } from './support-documentation';
import { toolError, type ToolCall, type DocumentState, type ToolResult } from './support-tools';

export async function runDocumentationTool(call: ToolCall, previous?: DocumentState, callerTurn = '', callerText = ''): Promise<ToolResult> {
  const args = call.arguments;
  if (call.name === 'cite_documentation') {
    const reference = Number(args.reference);
    const answer = String(args.answer ?? '').trim();
    const quote = String(args.quote ?? '').trim();
    if (!previous || !answer || !Number.isSafeInteger(reference)) return toolError('Search before citing a reference.');
    const documents = new Map(previous.documents.map((doc, index) => [index + 1, doc]));
    const answerDecision = { action: 'answer' as const, text: answer, references: [reference] };
    const exact = (quotes: string[]) => resolveGroundedSources({ ...answerDecision, quotes }, documents, previous.overview);
    // The caller may cite several verbatim sentences from different lines in one excerpt.
    const sources = exact([quote]) ?? exact(quote.split(/(?<=[.!?])\s+/));
    if (!sources) {
      const doc = documents.get(reference);
      return { ...toolError('Citation not verified. Copy a single phrase from quoteOptions and retry before speaking.'),
        evidence: doc ? [documentationSourceContext(reference, doc)] : [] };
    }
    return { status: 'cited', message: answer, sources, documentation: { ...previous, cited: sources.map(s => documentationKey(s.href)) } };
  }
  const mode = args.mode ?? (previous ? 'continue' : 'new');
  if (!['new', 'continue', 'refine', 'correct'].includes(String(mode)) || typeof args.query !== 'string' || !args.query.trim()) return toolError('Supply public search terms and a search mode.');
  const method = typeof args.exampleMethod === 'string' && args.exampleMethod.length <= 100
    && /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+$/.test(args.exampleMethod) ? args.exampleMethod : undefined;
  const input: LookupRequest = {
    exampleMethod: method, query: method ?? args.query, mode: mode as LookupRequest['mode'],
    productName: String(args.productName || ''), alternate: method ? args.query : String(args.alternate || ''),
    product: String(args.product || ''), platform: String(args.platform || ''),
    changedDetail: String(args.changedDetail || ''), lead: String(args.lead || ''),
    code: String(args.code || ''), integration: args.integration === true, overview: args.overview === true, quickstart: args.quickstart === true,
  };
  const documentation = await lookupDocumentationIssue(input, previous, callerTurn, callerText, async search => {
    const response = await searchSupportDocumentation({ ...search, request: callerText, product: search.product || null, platform: search.platform === search.product ? undefined : search.platform });
    return response.ok ? await response.json() as DocumentationResult : { status: 'unavailable' };
  });
  const { documents } = documentation;
  const sample = method && mode !== 'correct' && findDocumentedCall(input, documents);
  if (sample && method) {
    return { status: 'cited', message: documentedCallSummary(sample.source.title, method),
      sources: [sample.source], snippet: sample.snippet,
      documentation: { ...documentation, cited: [documentationKey(sample.source.href)] } };
  }
  const canFollow = documentation.searches === 1 && documents.some(doc => doc.leads?.length);
  return { status: documents.length ? 'evidence' : documentation.outcome === 'unavailable' ? 'unavailable' : 'no_match',
    message: documents.length
      ? 'Cite only excerpts supporting the requested product, edition and task. Explain conflicting or missing evidence.' +
        (canFollow ? ' Follow one named linked guide only if necessary.' : ' Stop searching.')
      : 'No supporting source. Stop searching and tell the caller what could not be verified.',
    documentation, evidence: documents.map((doc, index) => documentationSourceContext(index + 1, doc)) };
}
