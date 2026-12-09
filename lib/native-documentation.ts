import { searchSupportDocumentation } from './search-support-documentation';
import { documentationCandidates, documentationKey, documentationSourceContext, resolveGroundedSources, type DocumentationResult } from './support-documentation';
import { toolError, type ToolCall, type DocumentState, type ToolResult } from './support-tools';

export async function runDocumentationTool(call: ToolCall, previous?: DocumentState): Promise<ToolResult> {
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
  const mode = args.mode;
  if (!['new', 'refine', 'correct'].includes(String(mode))) return toolError('Select new, refine or correct.');
  if (mode === 'refine' && previous && previous.searches >= 2) return toolError('Refinement exhausted. Explain what the available sources establish.');
  const excluded = new Set(mode === 'new' ? [] : previous?.excluded);
  if (mode === 'correct') for (const href of previous?.cited ?? []) excluded.add(href);
  const search = { ...args, product: args.product || null, platform: args.platform === args.product ? undefined : args.platform, refined: mode === 'refine' };
  const response = await searchSupportDocumentation(search, true);
  if (!response.ok) return toolError('Supply valid public documentation search terms and a valid product facet.');
  const result = await response.json() as DocumentationResult;
  const documents = documentationCandidates(result, excluded);
  const documentation: DocumentState = { documents, overview: args.overview === true, excluded: [...excluded],
    searches: mode === 'refine' ? (previous?.searches ?? 0) + 1 : 1, cited: [] };
  return { status: documents.length ? 'evidence' : result.status === 'unavailable' ? 'unavailable' : 'no_match',
    message: documents.length ? 'Select the source that answers the request and call cite_documentation with its exact quote. Refine once if an essential step is missing.'
      : 'No supporting source. Refine the search or explain what remains unverified.',
    documentation, evidence: documents.map((doc, index) => documentationSourceContext(index + 1, doc)) };
}
