import { parseAnswer } from './support-markdown';
import { MessageType, TurnStatus } from 'agora-agent-client-toolkit';
import type { SupportTranscriptItem } from './conversation';
import { DOC_RESULT_PREFIX } from './support-documentation';
import { BUSINESS_RESULT } from './support-client';
import type { DocumentReference } from './document-references';

interface CitationReply {
  key: string;
  caller: string;
  text: string;
  ended: boolean;
}

interface ReplyCitation {
  caller: string;
  spoken: string;
  references: (DocumentReference & { excerpt?: string })[];
  snippet?: string;
}

const speechKey = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

// Reconcile on both events. A receipt can arrive after the final subtitle.
// Capture already-finished replies so a paraphrase cannot pick up an older acknowledgment.
export function createTranscriptCitations(loopback = false) {
  let replies: CitationReply[] = [];
  const receipts = new Map<string, ReplyCitation & { finished: Set<string> }>();
  function match(current: CitationReply[]) {
    replies = current;
    const matches = new Map<string, DocumentReference[]>();
    for (const citation of receipts.values()) {
      const candidates = replies.filter(reply => reply.caller === citation.caller);
      const exact = candidates.find(reply => speechKey(reply.text) === speechKey(citation.spoken));
      const fresh = candidates.filter(reply => !citation.finished.has(reply.key));
      const target = exact ?? (!loopback && fresh.length === 1 ? fresh[0] : undefined);
      // Until the answer is identifiable, show verified links on their original question.
      const key = target?.key ?? citation.caller;
      matches.set(key, [...(matches.get(key) ?? []), ...citation.references]);
    }
    return matches;
  }
  return {
    record(operation: string, citation: ReplyCitation) {
      if (!citation.caller || receipts.has(operation)) return;
      const finished = new Set(replies.filter(reply => reply.caller === citation.caller && reply.ended).map(reply => reply.key));
      const references = citation.references.map(({ title, href, excerpt }) => {
        const verified = citation.snippet && (citation.references.length === 1
          || excerpt?.replace(/\s+/g, ' ').includes(citation.snippet.replace(/\s+/g, ' ')));
        return verified ? { title, href, example: citation.snippet } : { title, href };
      });
      receipts.set(operation, { ...citation, references, finished });
    },
    discard(operation: string) { receipts.delete(operation); },
    render(transcript: SupportTranscriptItem[], agentUID: string) {
      let caller = '';
      let precedingCaller = '';
      const priorCallers = new Map<string, string>();
      const replies: CitationReply[] = [];
      const visible = transcript.filter(item => {
        if (typeof item.text !== 'string' || item.text.startsWith(DOC_RESULT_PREFIX) || item.text.startsWith(BUSINESS_RESULT)) return false;
        const key = item.uid + ':' + item.stream_id + ':' + item.turn_id;
        if (item.uid !== agentUID) {
          if (item.metadata?.object === MessageType.USER_TRANSCRIPTION && item.metadata.final === true && key !== caller) {
            precedingCaller = caller;
            caller = key;
          }
          return true;
        }
        if (loopback && item.text.trimStart().startsWith('{')) return false;
        if (item.text.trim() && item.metadata?.object === MessageType.AGENT_TRANSCRIPTION) {
          priorCallers.set(key, precedingCaller);
          replies.push({ key, caller, text: item.text, ended: item.metadata.turn_status === TurnStatus.END });
        }
        return true;
      });
      const matches = match(replies);
      return visible.map(item => {
        const key = item.uid + ':' + item.stream_id + ':' + item.turn_id;
        const citation = matches.get(key);
        if (!citation) {
          const prior = priorCallers.get(key);
          if (!prior) return item;
          const previous = [...receipts.values()].filter(r => r.caller === prior && r.snippet && item.text.includes(r.snippet));
          if (!previous.length) return item;
          const codeLines = new Set(parseAnswer(item.text).children.flatMap(node => node.type === 'code'
            ? node.value.split('\n').map(line => line.trim()) : []));
          const references = previous.flatMap(r => r.snippet && codeLines.has(r.snippet)
            ? r.references.filter(ref => ref.example === r.snippet).map(({ title, href }) => ({ title, href, citedLine: r.snippet })) : []);
          return references.length ? { ...item, references } : item;
        }
        return { ...item, references: citation };
      });
    },
  };
}
