export function parseDocumentReferences(transcript: string) {
  const references = new Map<string, { title: string; href: string }>();
  const text = transcript.replace(/\{DOC\|([^{}|]+)\|([^{}|]+)\}/gi, (_marker, rawTitle: string, destination: string) => {
    try {
      const url = new URL(destination.replace(/\s+/g, ''));
      if (
        url.protocol === 'https:' && !url.username && !url.password && !url.port
        && ['docs.agora.io', 'api-ref.agora.io'].includes(url.hostname)
        && references.size < 3
      ) {
        references.set(url.href, { title: rawTitle.trim().slice(0, 100) || 'Agora documentation', href: url.href });
      }
    } catch {
      // Ignore a malformed reference while preserving the surrounding answer.
    }
    return '';
  }).replace(/\{DOC(?:\|[^{}]*)?$/i, '').trim();
  return { text: text.replace(/\bhttps?:\/\/[^\s<>{}]+/gi, link => {
    const destination = link.replace(/[.,!?;]+$/, '');
    try {
      const url = new URL(destination);
      if (url.protocol === 'https:' && !url.username && !url.password && !url.port
        && ['docs.agora.io', 'api-ref.agora.io'].includes(url.hostname) && references.size < 3) {
        if (!references.has(url.href)) references.set(url.href, { title: 'Agora documentation', href: url.href });
        return link.slice(destination.length);
      }
    } catch {
      // Keep unrecognized text as plain text.
    }
    return link;
  }).trim(), references: [...references.values()] };
}
