export type SupportDocument = { title: string; href: string; section: string; excerpt: string };
export type DocumentationResult =
  | { status: 'matched'; documents: SupportDocument[] }
  | { status: 'no_match' | 'unavailable' };

export const SUPPORT_RESPONSE_FORMAT = {
  type: 'json_schema',
  json_schema: {
    name: 'agora_support_decision',
    strict: true,
    schema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['search', 'ask', 'reply', 'answer', 'redirect', 'follow_up'] },
        query: {
          type: ['string', 'null'],
          description: 'One short English documentation search. Include the relevant product, platform, and task or exact method name. Null for other decisions.',
        },
        newIssue: { type: ['boolean', 'null'], description: 'True for a different support problem, false for the same problem, and null outside a search.' },
        code: { type: ['string', 'null'], description: 'Exact numeric error code for an error lookup, otherwise null.' },
        text: { type: ['string', 'null'], description: 'Short plain speech, or null for search. Do not include links, URLs, code fences, or curly braces. Put citations only in references.' },
        references: { type: 'array', items: { type: 'integer' }, description: 'Applicable document numbers for answer, otherwise empty.' },
        caseDetails: { type: ['string', 'null'], description: 'Case details marker after a failed lookup or for follow_up, otherwise null.' },
      },
      required: ['action', 'query', 'newIssue', 'code', 'text', 'references', 'caseDetails'],
    },
  },
};

export const DOC_RESULT_PREFIX = 'Application documentation result: ';

export function matchDocumentation(raw: string, code = ''): DocumentationResult {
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
      let url: URL;
      try {
        url = new URL(hit.url, 'https://docs.agora.io');
      } catch {
        continue;
      }
      if (url.protocol !== 'https:' || url.username || url.password || url.port
        || !['docs.agora.io', 'api-ref.agora.io'].includes(url.hostname) || !/^\/(?:en\/)?[^/]/.test(url.pathname)
        || url.pathname === '/en/' || url.pathname === '/en') continue;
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
      if (!excerpt || documents.has(url.href)) continue;
      documents.set(url.href, {
        title: hit.title.slice(0, 100),
        href: url.href,
        section: typeof hit.section === 'string' ? hit.section.slice(0, 140) : '',
        excerpt,
      });
      if (documents.size === 3) break;
    }
    return documents.size ? { status: 'matched', documents: [...documents.values()] } : { status: 'no_match' };
  } catch {
    return { status: 'unavailable' };
  }
}

export type SupportDecision =
  | { action: 'search'; query: string; code?: string; newIssue?: boolean }
  | { action: 'ask' | 'redirect' | 'follow_up'; text: string; caseDetails?: string }
  | { action: 'reply'; text: string }
  | { action: 'answer'; text: string; references: number[] };

export function readSupportDecision(text: string): SupportDecision | undefined {
  try {
    const value = JSON.parse(text);
    if (value?.action === 'search' && typeof value.query === 'string' && value.query.trim().length > 0
      && value.query.length <= 180 && !/[{}\r\n]/.test(value.query)
      && (value.code == null || (typeof value.code === 'string' && /^-?\d{1,8}$/.test(value.code)))) {
      return {
        action: 'search',
        query: value.query.trim(),
        ...(value.code ? { code: value.code } : {}),
        ...(typeof value.newIssue === 'boolean' ? { newIssue: value.newIssue } : {}),
      };
    }
    if (typeof value?.text !== 'string' || !value.text.trim() || value.text.length > 1000
      || /https?:\/\/|[{}]|\x60{3}/i.test(value.text)) return;
    const spoken = value.text.trim();
    if (value.action === 'answer' && Array.isArray(value.references)
      && value.references.length > 0 && value.references.length <= 3 && value.references.every(Number.isSafeInteger)) {
      return { action: 'answer', text: spoken, references: value.references };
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
