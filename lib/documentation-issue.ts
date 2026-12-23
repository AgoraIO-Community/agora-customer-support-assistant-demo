import { documentationCandidates, documentationKey, hasCallerEvidence, type DocumentationResult } from './support-documentation';
import type { DocumentState } from './support-tools';

export type LookupRequest = {
  exampleMethod?: string; query: string; alternate?: string; productName?: string; product?: string; platform?: string; code?: string;
  overview?: boolean; quickstart?: boolean; integration?: boolean;
  changedDetail?: string; lead?: string; rejected?: string[]; mode: 'new' | 'continue' | 'correct' | 'refine';
};

export async function lookupDocumentationIssue(
  input: LookupRequest, previous: DocumentState | undefined, callerTurn: string, callerText: string,
  lookup: (search: LookupRequest) => Promise<DocumentationResult>,
): Promise<DocumentState> {
  const change = input.changedDetail?.trim();
  const changed = previous && callerTurn !== previous.callerTurn && change &&
    (input.mode === 'new' || input.mode === 'correct') && hasCallerEvidence(callerText, change) &&
    !hasCallerEvidence(previous.callerText ?? '', change);
  const issue = changed ? undefined : previous;
  const excluded = new Set(issue?.excluded);
  if (input.mode === 'correct') {
    const cited = previous?.cited ?? [];
    const rejected = input.rejected?.filter(href => cited.includes(href));
    for (const href of rejected?.length ? rejected : cited) excluded.add(href);
  }
  const documents = (issue?.documents ?? []).filter(doc => !excluded.has(documentationKey(doc.href)));
  const lead = issue?.searches === 1 && input.mode === 'refine'
    ? documents.flatMap(doc => doc.leads ?? []).find(link => link.title === input.lead)
    : undefined;
  // Evidence may be reused while the same caller turn is being completed.
  // A new caller turn is a new factual request, including a short follow-up
  // such as "What about Spanish?", and must perform a fresh lookup.
  if (issue && !lead && callerTurn === issue.callerTurn) {
    return { ...issue, documents, excluded: [...excluded], cited: input.mode === 'correct' ? [] : issue.cited };
  }
  const search = lead && issue?.request
    ? { ...issue.request, query: lead.title, alternate: undefined, quickstart: false, overview: false, code: undefined }
    : input;
  const result = await lookup(search);
  const matches = documentationCandidates(result, excluded);
  const candidates = lead ? matches.filter(doc => documentationKey(doc.href) === lead.href) : matches;
  // Keep the original excerpts available when following a reference yields nothing useful.
  const merged = new Map([...documents, ...candidates].map(doc => [documentationKey(doc.href), doc]));
  return {
    request: issue?.request ?? input, callerText: issue?.callerText ?? callerText, callerTurn,
    documents: [...merged.values()], excluded: [...excluded], cited: [],
    overview: search.overview === true, searches: (issue?.searches ?? 0) + 1, outcome: result.status,
  };
}
