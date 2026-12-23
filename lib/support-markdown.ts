import { parse } from 'acorn';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { visit } from 'unist-util-visit';
import { getSupportMessageParts } from './support-message-format';

// Acorn appends only completed top-level statements to program.body. Inspect
// that boundary if TTS omitted the closing fence and appended spoken prose.
function completeJavaScriptBeforeProse(content: string): number | undefined {
  const options = { ecmaVersion: 'latest', sourceType: 'module' } as const;
  const program = parse('', options);
  try {
    parse(content, { ...options, program });
  } catch (error) {
    if (!(error instanceof SyntaxError)) return;
    const end = program.body.at(-1)?.end;
    if (!end || !/[};]/.test(content[end - 1])) return;
    const suffix = content.slice(end).trimStart();
    if (/^\p{Lu}[\p{L}’'-]*[ \t]+/u.test(suffix) && /[.!?](?:\s|$)/.test(suffix)) return end;
  }
}

// Repair compact speech paragraphs only. CommonMark owns all normal block boundaries.
export function parseAnswer(text: string) {
  const tree = fromMarkdown(text);
  const edits: { start: number; end: number; value: string }[] = [];
  visit(tree, 'paragraph', (paragraph, index, parent) => {
    const paragraphStart = paragraph.position!.start.offset!;
    const itemStart = parent?.type === 'listItem' && index === 0 ? parent.position!.start.offset! : paragraphStart;
    const firstMarker = /^1[.)]\s+$/.test(text.slice(itemStart, paragraphStart));
    const start = firstMarker ? itemStart : paragraphStart;
    const end = paragraph.position!.end.offset!;
    const raw = text.slice(start, end);
    const compact = /(^|:[ \t]*)(`{3})(javascript|typescript|python|bash|json|js|ts)(?=[^\s`])/i;
    const match = raw.match(compact);
    if (match) {
      const prefix = raw.slice(0, match.index! + match[1].length);
      const rest = raw.slice(match.index! + match[0].length);
      const close = rest.indexOf(match[2]);
      const body = close < 0 ? rest : rest.slice(0, close) + '\n' + match[2] + '\n' + rest.slice(close + 3);
      edits.push({ start, end, value: prefix + '\n' + match[2] + match[3] + '\n' + body });
    } else if (/1[.)]\s*\S/.test(raw)) {
      const textRanges: [number, number][] = [];
      visit(paragraph, 'text', node => {
        textRanges.push([node.position!.start.offset! - start, node.position!.end.offset! - start]);
      });
      const parts = getSupportMessageParts(raw, offset => (firstMarker && offset === 0) || textRanges.some(([a, b]) => a <= offset && offset < b));
      if (parts.steps.length) edits.push({ start, end, value: [
        parts.introduction, '', ...parts.steps.map((step, i) => (i + 1) + '. ' + step),
      ].join('\n') });
    }
  });

  for (const { start, end, value } of edits.reverse()) text = text.slice(0, start) + value + text.slice(end);
  const repaired = edits.length ? fromMarkdown(text) : tree;
  repaired.children = repaired.children.flatMap(node => {
    if (node.type !== 'code' || !/^(js|javascript)$/i.test(node.lang ?? '')) return [node];
    const raw = text.slice(node.position!.start.offset!, node.position!.end.offset!);
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    const lastLine = raw.slice(raw.lastIndexOf('\n') + 1).trim();
    if (!fence || (lastLine.startsWith(fence) && [...lastLine].every(ch => ch === fence[0]))) return [node];
    const end = completeJavaScriptBeforeProse(node.value);
    if (!end) return [node];
    const following = fromMarkdown(node.value.slice(end).trimStart()).children;
    return [{ ...node, value: node.value.slice(0, end) }, ...following];
  });
  return repaired;
}
