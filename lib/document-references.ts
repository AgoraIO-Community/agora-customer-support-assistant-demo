export type DocumentReference = { title: string; href: string; citedLine?: string; example?: string };

export function officialDocumentUrl(destination: string) {
  try {
    const url = new URL(destination);
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['docs.agora.io', 'api-ref.agora.io'].includes(url.hostname)) return url.href;
  } catch { /* Incomplete or unsupported URL. */ }
}

export function collectDocumentReferences(text: string, references: Map<string, DocumentReference>) {
  function add(title: string, href: string) {
    if (references.size < 3 && !references.has(href)) references.set(href, { title, href });
  }
  return text.replace(/\{DOC\|([^{}|]+)\|([^{}|]+)\}/gi, (_, title: string, destination: string) => {
    const href = officialDocumentUrl(destination.replace(/\s+/g, ''));
    if (href) add(title.trim().slice(0, 100) || 'Agora documentation', href);
    return '';
  }).replace(/\{DOC(?:\|[^{}]*)?$/i, '').replace(/\bhttps?:\/\/[^\s<>{}]+/gi, link => {
    const destination = link.replace(/[.,!?;]+$/, '');
    const href = officialDocumentUrl(destination);
    if (!href || (references.size >= 3 && !references.has(href))) return link;
    add('Agora documentation', href);
    return link.slice(destination.length);
  });
}

export function parseDocumentReferences(text: string) {
  const references = new Map<string, DocumentReference>();
  return { text: collectDocumentReferences(text, references).trim(), references: [...references.values()] };
}
