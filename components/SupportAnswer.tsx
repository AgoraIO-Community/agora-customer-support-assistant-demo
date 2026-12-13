import { memo } from 'react';
import { Fragment, jsx, jsxs } from 'react/jsx-runtime';
import { parseAnswer } from '@/lib/support-markdown';
import { toHast } from 'mdast-util-to-hast';
import { toJsxRuntime } from 'hast-util-to-jsx-runtime';
import { visit, SKIP } from 'unist-util-visit';
import { collectDocumentReferences, officialDocumentUrl, type DocumentReference } from '@/lib/document-references';
import { normalizeProseSpacing } from '@/lib/support-message-format';

export const SupportAnswer = memo(function SupportAnswer({ text, references = [] }: {
  text: string; references?: DocumentReference[];
}) {
  const tree = parseAnswer(text);
  const links = new Map<string, DocumentReference>();
  visit(tree, node => {
    if (node.type === 'link' || node.type === 'linkReference') return SKIP;
    if (node.type === 'text') node.value = normalizeProseSpacing(collectDocumentReferences(node.value, links));
  });
  const content = toJsxRuntime(toHast(tree), { Fragment, jsx, jsxs, components: {
    a({ href, children }) {
      const url = typeof href === 'string' && officialDocumentUrl(href);
      return url ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : <>{children}</>;
    },
    img: ({ alt }) => <>{alt}</>,
  } });
  return <>
    <div className="support-answer">{content}</div>
    <DocumentLinks references={[...references, ...links.values()]} />
  </>;
});

export function DocumentLinks({ references }: { references: DocumentReference[] }) {
  const links = new Map<string, DocumentReference>();
  for (const reference of references) {
    const href = officialDocumentUrl(reference.href);
    if (href && !links.has(href) && links.size < 3) links.set(href, { ...reference, href });
  }
  return links.size > 0 ? <ul className="support-document-links" aria-label="Documentation">
      {[...links.values()].map(({ href, title, citedLine, example }) => <li key={href}>
        {example && <figure className="support-official-example">
          <figcaption>Official example</figcaption>
          <pre><code>{example}</code></pre>
        </figure>}
        {citedLine && <>Source for <code>{citedLine}</code>{' · '}</>}
        <a href={href} target="_blank" rel="noopener noreferrer">{title}</a>
      </li>)}
    </ul> : null;
}
