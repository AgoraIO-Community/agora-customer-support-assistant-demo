import type { SupportDocument } from './support-documentation';

export type PassageQuery = { terms?: string[]; question?: string; product?: string; platform?: string };

const commonWords = new Set('a an the is are be do does did it its of on at by as in into from to for with and or my our i me we you your can could how what which where when should have has using use guide documentation'.split(' '));
const pageLimit = 3;
const excerptBudget = 1600;

function tokens(text: string) {
  return (text.normalize('NFKC').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []).map(word => word.length > 4 ? word.replace(/(?<!s)s$/, '') : word)
    .filter(word => !commonWords.has(word));
}

function words(text: string) {
  return new Set(tokens(text));
}

function pairs(terms: string[]) {
  return terms.slice(1).map((word, index) => terms[index] + ' ' + word);
}

function overlap(terms: Set<string>, candidate: Set<string>) {
  let count = 0;
  for (const term of terms) if (candidate.has(term)) count++;
  return count;
}

// Match individual navigation labels; a generic word somewhere in a long
// breadcrumb should carry less weight than the actual product label.
function scopeAffinity(source: SupportDocument, scope: Set<string>) {
  if (!scope.size) return 0;
  let best = 0;
  for (const label of [source.product ?? '', ...(source.breadcrumbs ?? [])]) {
    const tokens = words(label);
    const common = overlap(scope, tokens);
    best = Math.max(best, common / (scope.size + tokens.size - common));
  }
  return best;
}

// Keep complete lines and sentences together whenever they fit. Even a long code
// line is scanned to its end, so later text competes for the same excerpt budget.
function passages(content: string) {
  const parts: string[] = [];
  let start = 0;
  while (content.length - start > 600) {
    const window = content.slice(start, start + 600);
    let end = Math.max(window.lastIndexOf('\n'), window.lastIndexOf('. ') + 1);
    if (end < 200) end = window.lastIndexOf(' ');
    if (end < 1) end = window.length;
    parts.push(content.slice(start, start + end).trim());
    start += end;
    while (start < content.length && /\s/.test(content[start])) start++;
  }
  parts.push(content.slice(start).trim());
  return parts.filter(Boolean);
}

export function selectDocumentationPassages(hits: SupportDocument[], context: PassageQuery = {}) {
  const scope = words(context.product ?? '');
  const scopeAndPlatform = words([context.product, context.platform].filter(Boolean).join(' '));
  const phrases = (context.terms ?? []).map(value => value.trim().toLowerCase()).filter(Boolean);
  const task = words(phrases.join(' '));
  const question = words(context.question ?? '');
  const taskPairs = new Set(phrases.flatMap(phrase => pairs(tokens(phrase).filter(word => !scopeAndPlatform.has(word)))));
  for (const term of scopeAndPlatform) {
    task.delete(term);
    question.delete(term);
  }
  const primary = words(phrases[0] ?? '');
  for (const term of scopeAndPlatform) primary.delete(term);
  // A short follow-up can introduce the decisive fact without repeating the
  // original query, for example "What about Spanish?". Keep those caller
  // terms in the passage coverage budget so the cited excerpt contains the
  // specific evidence being answered.
  for (const term of question) primary.add(term);
  type Passage = { terms: Set<string>; source: SupportDocument; text: string; score: number; scopeScore: number; headingOnly: boolean };
  const pages = new Map<string, Passage[]>();
  for (const source of hits) {
    const headingTokens = tokens(source.title + ' ' + source.section);
    const heading = overlap(task, new Set(headingTokens)) + overlap(taskPairs, new Set(pairs(headingTokens)));
    const scopeScore = scopeAffinity(source, scope);
    const pageKey = source.href.split('#', 1)[0];
    const pieces = pages.get(pageKey) ?? [];
    for (const text of passages(source.excerpt)) {
      const passageTokens = tokens(text);
      const terms = new Set(passageTokens);
      const body = overlap(task, terms);
      if (task.size && !body && !heading) continue;
      const proximity = overlap(taskPairs, new Set(pairs(passageTokens)));
      const questionCoverage = overlap(question, terms) / Math.max(1, question.size);
      const literal = phrases.some(phrase => phrase.length > 3 && text.toLowerCase().includes(phrase));
      pieces.push({ source, text, terms, score: body + proximity + heading + questionCoverage + Number(literal), scopeScore,
        headingOnly: text === source.title || text === source.section });
    }
    if (pieces.length) pages.set(pageKey, pieces);
  }

  const compare = (a: Passage, b: Passage) => b.score - a.score || b.scopeScore - a.scopeScore;
  const rankedPages = Array.from(pages.values(), entries => {
    const withBody = entries.filter(entry => !entry.headingOnly);
    return (withBody.length ? withBody : entries).sort(compare);
  });
  // Combine upstream relevance with local passage and scope evidence. Small
  // differences in word overlap should not discard highly ranked search hits.
  const evidenceOrder = new Map([...rankedPages].sort((a, b) => compare(a[0], b[0]))
    .map((entries, index) => [entries, index + 1]));
  const ranked = rankedPages.map((entries, index) => {
    const upstreamRank = index + 1;
    const evidenceRank = evidenceOrder.get(entries)!;
    const score = 1 / (pageLimit + upstreamRank) + 1 / (pageLimit + evidenceRank) + entries[0].scopeScore / pageLimit;
    return { entries, score };
  });
  ranked.sort((a, b) => b.score - a.score);

  return ranked.slice(0, pageLimit).map(({ entries }) => {
    const document = { ...entries[0].source };
    const excerpts: string[] = [];
    const leads = new Map<string, { title: string; href: string }>();
    let remaining = excerptBudget;
    // Prefer additional excerpts that cover a still-missing part of the task.
    const missing = new Set(primary);
    const pending = [...entries];
    while (pending.length) {
      if (excerpts.length && missing.size) {
        pending.sort((a, b) => overlap(missing, b.terms) - overlap(missing, a.terms) || compare(a, b));
      }
      const { text, source, terms } = pending.shift()!;
      if (text.length > remaining || excerpts.some(existing => existing.includes(text))) continue;
      excerpts.push(text);
      for (const term of terms) missing.delete(term);
      remaining -= text.length + 3;
      for (const link of source.leads ?? []) {
        if (text.includes(link.title)) leads.set(link.href, link);
      }
    }
    document.excerpt = excerpts.join('\n…\n');
    delete document.leads;
    if (leads.size) document.leads = [...leads.values()].slice(0, 5);
    return document;
  });
}
